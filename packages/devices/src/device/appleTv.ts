import { AccountsController, type AccountsControl } from '../accounts/accounts';
import { AppsController, type AppsControl } from '../apps/apps';
import { GamepadController, type GamepadControl } from '../gamepad/gamepad';
import { PowerController, type PowerControl } from '../power/power';
import { SystemController, type SystemControl } from '../system/system';
import { TextController, type TextControl } from '../text/text';
import { TouchController, type TouchControl } from '../touch/touch';
import type { AppleTVCapability, DeviceOptions, DeviceTarget } from '../types';
import { AppleDevice } from './device';

export type AppleTVOptions = DeviceOptions & {
    /** The iCloud alternate DSID that Companion Link announces during its startup. */
    readonly activeUserAccount?: string;
};

/**
 * An Apple TV: AirPlay for remote control, now playing, volume and media, Companion Link for apps,
 * accounts, power state, text input, touch and the gamepad. Companion Link attaches by itself once
 * it answers; until then the device is `degraded`.
 */
export class AppleTV extends AppleDevice<AppleTVCapability> {
    readonly accounts: AccountsControl;
    readonly apps: AppsControl;
    readonly gamepad: GamepadControl;
    readonly power: PowerControl;
    readonly system: SystemControl;
    readonly text: TextControl;
    readonly touch: TouchControl;

    readonly #gamepad: GamepadController;
    readonly #power: PowerController;
    readonly #text: TextController;

    constructor(target: DeviceTarget, options: AppleTVOptions = {}) {
        super(target, options, 'quickSlowRare', true);

        const companionLink = () => this.sessions.companionLink;
        const mediaRemote = () => this.sessions.mediaRemote;

        this.#gamepad = new GamepadController(companionLink);
        this.#power = new PowerController(this.companionLinkState, mediaRemote);

        this.accounts = new AccountsController(companionLink);
        this.apps = new AppsController(companionLink);
        this.gamepad = this.#gamepad;
        this.power = this.#power;
        this.system = new SystemController(companionLink);
        this.#text = new TextController(this.mediaRemoteState, mediaRemote, this.companionLinkState, companionLink);
        this.text = this.#text;
        this.touch = new TouchController(companionLink);

        this.on('status', () => this.#text.sync());
    }

    /** A sleeping Apple TV accepts a URL and stops it again within two seconds, so it has to be awake first. */
    protected override async prepareUrlPlayback(signal: AbortSignal): Promise<void> {
        await this.#power.ensureAwake(signal);
    }

    protected override reset(): void {
        super.reset();

        this.#gamepad.reset();
        this.#power.reset();
    }
}
