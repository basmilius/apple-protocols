import { waitFor } from '@apple-protocols/core';
import type { Channel } from './channel';
import { HidCommand, type HidCommandKey } from './const';
import * as Messages from './messages';
import type { ButtonPressType, GameControllerState } from './types';

/** How long to wait for a refusal of the screensaver, which arrives within tens of milliseconds. */
const SCREENSAVER_REFUSAL_MS = 1000;

/** Remote buttons as HID commands, and the experimental game controller. */
export class Hid {
    readonly #channel: Channel;

    constructor(channel: Channel) {
        this.#channel = channel;
    }

    /** Sends one button edge: down, or up when `down` is false. Screensaver has no release, so its up edge sends nothing. */
    async command(command: HidCommandKey, down: boolean = false): Promise<void> {
        if (command === 'Screensaver') {
            if (down) {
                await this.#startScreensaver();
            }

            return;
        }

        await this.#channel.exchange(Messages.hidCommand(HidCommand[command], down));
    }

    /**
     * A full press: down and up for a single tap, that twice without a pause for a double tap,
     * and for a hold the release after `holdDelayMs`.
     */
    async press(command: HidCommandKey, type: ButtonPressType = 'SingleTap', holdDelayMs: number = 500): Promise<void> {
        switch (type) {
            case 'DoubleTap':
                await this.command(command, true);
                await this.command(command, false);
                await this.command(command, true);
                await this.command(command, false);

                break;

            case 'Hold':
                await this.command(command, true);
                await waitFor(holdDelayMs);
                await this.command(command, false);

                break;

            case 'SingleTap':
                await this.command(command, true);
                await this.command(command, false);

                break;
        }
    }

    /** Creates the virtual game controller on the device; call it before the first event. */
    async gameControllerStart(): Promise<void> {
        await this.#channel.exchange(Messages.gameControllerStart());
    }

    /**
     * Removes the virtual game controller. Warning: while a controller exists, the Apple TV closes
     * the connection on this, because its daemon aborts on the release.
     */
    async gameControllerStop(): Promise<void> {
        await this.#channel.exchange(Messages.gameControllerStop());
    }

    /** Sends the full controller state; every event replaces the previous one. */
    sendGameControllerEvent(state: GameControllerState): void {
        this.#channel.send(Messages.gameControllerEvent(state));
    }

    /** The device refuses the screensaver at once, but often leaves out the reply when it starts. */
    async #startScreensaver(): Promise<void> {
        const reply = this.#channel.exchange(Messages.hidCommand(HidCommand.Screensaver, true));

        // The missing reply still runs into its timeout, long after the race below is over.
        reply.catch(() => undefined);

        await Promise.race([reply, waitFor(SCREENSAVER_REFUSAL_MS)]);
    }
}
