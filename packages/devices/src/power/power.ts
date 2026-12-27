import { EventEmitter } from 'node:events';
import type { MediaRemote } from '@apple-protocols/airplay/mrp';
import type { CompanionLinkState } from '@apple-protocols/companion-link';
import { UnavailableError } from '../errors';
import type { PowerState } from '../types';

/** The time a wake may take, in ms. An Apple TV reports `screensaver` at once and `awake` after about 5 s. */
const WAKE_TIMEOUT = 8000;

/** How often to repeat a wake, in ms. An Apple TV ignores one in the first 6 s after it fell asleep. */
const WAKE_INTERVAL = 2000;

/** How long to wait for a device that ignores the first wakes, in ms. */
const ENSURE_AWAKE_TIMEOUT = 14000;

export type PowerEventMap = {
    change: [state: PowerState];
};

/**
 * Power of an Apple TV. The state comes from Companion Link and `change` fires on every report,
 * including the one each Companion Link connect fetches, so a consumer can resync then. Waking and
 * sleeping are AirPlay HID keys.
 */
export interface PowerControl extends EventEmitter<PowerEventMap> {
    /** The last reported state; `unknown` before Companion Link reported one. */
    readonly state: PowerState;

    /** Sends one wake. An Apple TV ignores it in the first 6 s after it fell asleep; `state` tells whether it worked. */
    wake(): Promise<void>;
    sleep(): Promise<void>;
}

export class PowerController extends EventEmitter<PowerEventMap> implements PowerControl {
    /** The last reported state; `unknown` before Companion Link reported one. */
    get state(): PowerState {
        return this.#state;
    }

    readonly #remote: () => MediaRemote | undefined;
    #state: PowerState = 'unknown';

    /** When the device left `asleep`, on the monotonic clock; undefined once it is awake. */
    #wokeAt?: number;

    constructor(companionLinkState: CompanionLinkState, remote: () => MediaRemote | undefined) {
        super();

        this.#remote = remote;

        companionLinkState.on('attentionStateChanged', state => {
            if (state !== 'screensaver') {
                this.#wokeAt = undefined;
            } else if (this.#state === 'asleep') {
                this.#wokeAt = performance.now();
            }

            this.#state = state;
            this.emit('change', state);
        });
    }

    /** Sets the state back to `unknown` once a disconnect closed the sessions, as for a new device. */
    reset(): void {
        this.#state = 'unknown';
        this.#wokeAt = undefined;
    }

    /**
     * Wakes a sleeping device and waits until it is awake. Also waits for a wake that already runs.
     * Resolves without an error when the device takes too long or the signal aborts.
     */
    async ensureAwake(signal: AbortSignal): Promise<void> {
        const isWaking = this.#wokeAt !== undefined && performance.now() - this.#wokeAt < WAKE_TIMEOUT;

        if (signal.aborted || (this.#state !== 'asleep' && !isWaking)) {
            return;
        }

        const awake = new Promise<void>(resolve => {
            const finish = (): void => {
                clearTimeout(timer);
                clearInterval(repeat);
                signal.removeEventListener('abort', finish);
                this.off('change', onChange);
                resolve();
            };

            const onChange = (state: PowerState): void => {
                if (state === 'awake') {
                    finish();
                }
            };

            const timer = setTimeout(finish, ENSURE_AWAKE_TIMEOUT);

            const repeat = setInterval(() => {
                if (this.#state === 'asleep') {
                    this.wake().catch(finish);
                }
            }, WAKE_INTERVAL);

            signal.addEventListener('abort', finish, {once: true});
            this.on('change', onChange);
        });

        if (this.#state === 'asleep') {
            await this.wake();
        }

        await awake;
    }

    async wake(): Promise<void> {
        await this.#hid().wake();
    }

    async sleep(): Promise<void> {
        await this.#hid().suspend();
    }

    #hid(): MediaRemote['hid'] {
        const remote = this.#remote();

        if (!remote) {
            throw new UnavailableError('power', 'disconnected');
        }

        return remote.hid;
    }
}
