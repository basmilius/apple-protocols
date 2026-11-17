import type { Hid, MediaRemote } from '@apple-protocols/airplay/mrp';
import type { CompanionLinkSession } from '@apple-protocols/companion-link';
import { UnavailableError } from '../errors';
import type { PressOptions, RemoteKey } from '../types';
import { AIRPLAY_KEYS, COMPANION_LINK_KEYS } from './keys';

type AirPlayKey = keyof typeof AIRPLAY_KEYS & keyof Hid;

/**
 * Remote keys. A tap goes over AirPlay HID when AirPlay knows the key; a hold or a double press goes
 * over Companion Link when it is connected and knows the key. Either way falls back to the other
 * protocol. These are the paths the presses took before, so the bytes on the wire stay the same.
 */
export interface RemoteControl {
    /**
     * Presses a remote key, as a tap, a hold or a double press.
     *
     * @throws {UnavailableError} When no connected protocol knows the key.
     */
    press(key: RemoteKey, options?: PressOptions): Promise<void>;

    /**
     * Presses a key down and keeps it down until {@link keyUp}, as a finger on a button does. Goes
     * over Companion Link only. Release every key you press: the device holds it until then.
     *
     * @throws {UnavailableError} When Companion Link is not connected or does not know the key.
     */
    keyDown(key: RemoteKey): Promise<void>;

    /**
     * Releases a key that {@link keyDown} pressed.
     *
     * @throws {UnavailableError} When Companion Link is not connected or does not know the key.
     */
    keyUp(key: RemoteKey): Promise<void>;
}

export class RemoteController implements RemoteControl {
    readonly #companionLink: () => CompanionLinkSession | undefined;
    readonly #remote: () => MediaRemote | undefined;

    constructor(remote: () => MediaRemote | undefined, companionLink: () => CompanionLinkSession | undefined) {
        this.#companionLink = companionLink;
        this.#remote = remote;
    }

    /**
     * Presses a remote key, as a tap, a hold or a double press.
     *
     * @throws {UnavailableError} When no connected protocol knows the key.
     */
    async press(key: RemoteKey, options: PressOptions = {}): Promise<void> {
        const mode = options.mode ?? 'tap';
        const remote = AIRPLAY_KEYS[key] ? this.#remote() : undefined;
        const command = COMPANION_LINK_KEYS[key];
        const companionLink = command ? this.#companionLink() : undefined;

        if (mode === 'tap' && remote) {
            await remote.hid[key as AirPlayKey]();

            return;
        }

        if (companionLink) {
            const type = mode === 'hold' ? 'Hold' : mode === 'double' ? 'DoubleTap' : 'SingleTap';

            await companionLink.hid.press(command, type, options.holdMs);

            return;
        }

        if (!remote) {
            throw new UnavailableError('remote', 'disconnected', `No connected protocol can press '${key}'.`);
        }

        const [page, usage] = AIRPLAY_KEYS[key];

        if (mode === 'double') {
            await remote.hid.doublePress(page, usage);
        } else {
            await remote.hid.longPress(page, usage, options.holdMs);
        }
    }

    /**
     * Presses a key down and keeps it down until {@link keyUp}, as a finger on a button does. Goes
     * over Companion Link only. Release every key you press: the device holds it until then.
     *
     * @throws {UnavailableError} When Companion Link is not connected or does not know the key.
     */
    async keyDown(key: RemoteKey): Promise<void> {
        await this.#edge(key, true);
    }

    /**
     * Releases a key that {@link keyDown} pressed.
     *
     * @throws {UnavailableError} When Companion Link is not connected or does not know the key.
     */
    async keyUp(key: RemoteKey): Promise<void> {
        await this.#edge(key, false);
    }

    async #edge(key: RemoteKey, down: boolean): Promise<void> {
        const command = COMPANION_LINK_KEYS[key];
        const companionLink = this.#companionLink();

        if (!command) {
            throw new UnavailableError('remote', 'unsupported', `Companion Link has no key '${key}' to press down or up.`);
        }

        if (!companionLink) {
            throw new UnavailableError('remote', 'disconnected', `Pressing '${key}' down or up needs Companion Link.`);
        }

        await companionLink.hid.command(command, down);
    }
}
