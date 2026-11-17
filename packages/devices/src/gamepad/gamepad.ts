import type { CompanionLinkSession } from '@apple-protocols/companion-link';
import { requireSession, UnavailableError } from '../errors';
import type { GamepadState } from '../types';

type SystemButtons = {
    home: boolean;
    menu: boolean;
    options: boolean;
};

/**
 * A virtual extended game controller on an Apple TV, over Companion Link. A session runs on the
 * Companion Link connection it was started on. The controller itself stays on the Apple TV after
 * {@link stop}, because the stop message makes the Apple TV close the connection.
 */
export interface GamepadControl {
    /** Whether a controller session runs on the current Companion Link connection. */
    readonly active: boolean;

    /** Creates the controller on the Apple TV; {@link send} needs it. */
    start(): Promise<void>;

    /**
     * Releases every button and centers both sticks, then ends the session. The controller stays on
     * the Apple TV, because the stop message makes the Apple TV close the connection. Calling
     * {@link start} again is safe.
     */
    stop(): Promise<void>;

    /**
     * Sends the full state of the controller; it replaces the previous state.
     *
     * @throws {UnavailableError} When no controller session is active.
     */
    send(state: GamepadState): void;
}

export class GamepadController implements GamepadControl {
    get active(): boolean {
        const session = this.#session;

        return !!session && session === this.#companionLink() && !session.signal.aborted;
    }

    readonly #companionLink: () => CompanionLinkSession | undefined;
    #session: CompanionLinkSession | undefined;
    #systemButtons: SystemButtons = {home: false, menu: false, options: false};

    constructor(companionLink: () => CompanionLinkSession | undefined) {
        this.#companionLink = companionLink;
    }

    /** Forgets the controller session once a disconnect closed the sessions. */
    reset(): void {
        this.#session = undefined;
    }

    async start(): Promise<void> {
        const session = requireSession(this.#companionLink(), 'gamepad');

        await session.hid.gameControllerStart();

        this.#session = session;
        this.#systemButtons = {home: false, menu: false, options: false};
    }

    async stop(): Promise<void> {
        if (this.active) {
            this.send({});
        }

        this.reset();
    }

    send(state: GamepadState): void {
        const session = requireSession(this.#companionLink(), 'gamepad');

        if (!this.active) {
            throw new UnavailableError('gamepad', 'disconnected', 'The gamepad is not started; call start() first.');
        }

        session.hid.sendGameControllerEvent({
            ...state,
            buttonHome: this.#change('home', state.buttonHome),
            buttonMenu: this.#change('menu', state.buttonMenu),
            buttonOptions: this.#change('options', state.buttonOptions)
        });
    }

    /**
     * The device turns Home, Menu and Options into a press or release only when the value is set,
     * so a button is sent on a change only.
     */
    #change(button: keyof SystemButtons, pressed: boolean | undefined): boolean | undefined {
        const value = pressed ?? false;

        if (this.#systemButtons[button] === value) {
            return undefined;
        }

        this.#systemButtons[button] = value;

        return value;
    }
}
