import { CommandError } from '@apple-protocols/core';
import { Plist } from '@apple-protocols/core/encoding';
import type { Channel } from './channel';
import { CaptionSetting, type CaptionSettingKey } from './const';
import * as Messages from './messages';

/** System settings, Siri and the Up Next queue. */
export class System {
    readonly #channel: Channel;

    constructor(channel: Channel) {
        this.#channel = channel;
    }

    /** Turns the captions of the current video on or off. */
    async setCaptions(enabled: boolean): Promise<void> {
        await this.#channel.exchange(Messages.setCaptions(enabled));
    }

    /**
     * The caption mode, over `_mcc`.
     *
     * @returns A {@link CaptionSetting} value.
     * @throws {CommandError} When the reply holds no mode.
     */
    async getCaptionSetting(): Promise<number> {
        const reply = await this.#channel.exchange(Messages.mediaCaptionSettingGet());
        const setting = reply._c?._mcs;

        if (typeof setting !== 'number' && typeof setting !== 'bigint') {
            throw new CommandError('The device sent no caption setting.');
        }

        return Number(setting);
    }

    /** Sets the caption mode over `_mcc`; `Toggle` flips between always on and forced only. */
    async setCaptionSetting(setting: CaptionSettingKey): Promise<void> {
        await this.#channel.exchange(Messages.mediaCaptionSettingSet(CaptionSetting[setting]));
    }

    /** Light appearance when true, dark when false. */
    async setAppearance(light: boolean): Promise<void> {
        await this.#channel.exchange(Messages.toggleSystemAppearance(light));
    }

    async setReduceLoudSounds(enabled: boolean): Promise<void> {
        await this.#channel.exchange(Messages.toggleReduceLoudSounds(enabled));
    }

    async setFindingMode(enabled: boolean): Promise<void> {
        await this.#channel.exchange(Messages.toggleFindingMode(enabled));
    }

    /** Push-to-talk begin; see `supportsSiriPTT` on the session. */
    async siriStart(): Promise<void> {
        await this.#channel.exchange(Messages.siriStart());
    }

    async siriStop(): Promise<void> {
        await this.#channel.exchange(Messages.siriStop());
    }

    /** What the device knows about the paired Siri Remote, from the plist in the reply. */
    async siriRemoteInfo(): Promise<any> {
        const reply = await this.#channel.exchange(Messages.fetchSiriRemoteInfo());

        // A copy owns its ArrayBuffer; a small Buffer shares the pool's, at an offset.
        return Plist.parse(Uint8Array.from(reply._c.SiriRemoteInfoKey as Uint8Array).buffer);
    }

    /** The Up Next queue, as the raw reply. */
    async fetchUpNext(paginationToken?: string): Promise<any> {
        return await this.#channel.exchange(Messages.fetchUpNext(paginationToken));
    }

    async addToUpNext(identifier: string, kind: string): Promise<void> {
        await this.#channel.exchange(Messages.addToUpNext(identifier, kind));
    }

    async removeFromUpNext(identifier: string, kind: string): Promise<void> {
        await this.#channel.exchange(Messages.removeFromUpNext(identifier, kind));
    }

    async markAsWatched(identifier: string, kind: string): Promise<void> {
        await this.#channel.exchange(Messages.markAsWatched(identifier, kind));
    }
}
