import { CaptionSetting, type CaptionSettingKey, type CompanionLinkSession } from '@apple-protocols/companion-link';
import { InvalidResponseError } from '@apple-protocols/core';
import { requireSession } from '../errors';
import type { CaptionMode } from '../types';

const CAPTION_MODES: Record<CaptionMode, CaptionSettingKey> = {
    automatic: 'Automatic',
    alwaysOn: 'AlwaysOn',
    forcedOnly: 'ForcedOnly'
};

/** System settings and Siri of an Apple TV, over Companion Link. */
export interface SystemControl {
    toggleCaptions(): Promise<void>;

    /** @throws {InvalidResponseError} When the device answers with a mode this package does not know. */
    getCaptionMode(): Promise<CaptionMode>;

    setCaptionMode(mode: CaptionMode): Promise<void>;
    setAppearance(mode: 'light' | 'dark'): Promise<void>;
    setReduceLoudSounds(enabled: boolean): Promise<void>;

    /** Turns Find My mode on or off. */
    setFindingMode(enabled: boolean): Promise<void>;

    startSiri(): Promise<void>;
    stopSiri(): Promise<void>;
}

export class SystemController implements SystemControl {
    readonly #companionLink: () => CompanionLinkSession | undefined;

    constructor(companionLink: () => CompanionLinkSession | undefined) {
        this.#companionLink = companionLink;
    }

    async toggleCaptions(): Promise<void> {
        await this.#system().toggleCaptions();
    }

    async getCaptionMode(): Promise<CaptionMode> {
        const setting = await this.#system().getCaptionSetting();
        const mode = (Object.keys(CAPTION_MODES) as CaptionMode[]).find(key => CaptionSetting[CAPTION_MODES[key]] === setting);

        if (!mode) {
            throw new InvalidResponseError(`Unknown caption mode ${setting}.`);
        }

        return mode;
    }

    async setCaptionMode(mode: CaptionMode): Promise<void> {
        await this.#system().setCaptionSetting(CAPTION_MODES[mode]);
    }

    async setAppearance(mode: 'light' | 'dark'): Promise<void> {
        await this.#system().setAppearance(mode === 'light');
    }

    async setReduceLoudSounds(enabled: boolean): Promise<void> {
        await this.#system().setReduceLoudSounds(enabled);
    }

    /** Turns Find My mode on or off. */
    async setFindingMode(enabled: boolean): Promise<void> {
        await this.#system().setFindingMode(enabled);
    }

    async startSiri(): Promise<void> {
        await this.#system().siriStart();
    }

    async stopSiri(): Promise<void> {
        await this.#system().siriStop();
    }

    #system(): CompanionLinkSession['system'] {
        return requireSession(this.#companionLink(), 'system').system;
    }
}
