import { type MediaRemote, SendCommandError } from '@apple-protocols/airplay/mrp';
import { CommandRefusedError, UnavailableError } from '../errors';
import { languageOptionFields, REPEAT_TO_PROTO, SHUFFLE_TO_PROTO } from '../nowPlaying/snapshot';
import type { LanguageOption, RepeatMode, ShuffleMode, SleepTimer } from '../types';

/**
 * Playback commands for the now-playing app, sent as MRP SEND_COMMAND.
 *
 * @throws {CommandRefusedError} When the device refuses the command.
 */
export interface PlaybackControl {
    play(): Promise<void>;
    pause(): Promise<void>;
    togglePlayPause(): Promise<void>;
    stop(): Promise<void>;
    next(): Promise<void>;
    previous(): Promise<void>;

    /**
     * Skips forward in the current item.
     *
     * @param seconds - The time to skip, 15 when omitted.
     */
    skipForward(seconds?: number): Promise<void>;

    /**
     * Skips backward in the current item.
     *
     * @param seconds - The time to skip, 15 when omitted.
     */
    skipBackward(seconds?: number): Promise<void>;

    /**
     * Moves the playback position of the current item.
     *
     * @param seconds - The position from the start.
     */
    seek(seconds: number): Promise<void>;

    setRepeat(mode: RepeatMode): Promise<void>;
    setShuffle(mode: ShuffleMode): Promise<void>;

    /**
     * Changes the playback speed.
     *
     * @param rate - The speed, where 1 is normal.
     * @throws {RangeError} When the app lists its speeds in `nowPlaying.rates` and this is none of them.
     */
    setRate(rate: number): Promise<void>;

    /**
     * Has the now-playing app pause later. Not every app takes it; `nowPlaying.supports('sleepTimer')`
     * tells whether this one lists the command.
     *
     * @param timer - Seconds from now, or the end of the chapter or of the item.
     */
    setSleepTimer(timer: SleepTimer): Promise<void>;

    cancelSleepTimer(): Promise<void>;

    /**
     * Plays the current item with an audio track or subtitles from `nowPlaying.languages()`.
     * `nowPlaying.supports('language')` tells whether the app lists the command.
     *
     * @throws {RangeError} For an option of the kind `unknown`.
     */
    setLanguage(option: LanguageOption): Promise<void>;

    /**
     * Turns off a track the current item plays with, such as its subtitles.
     *
     * @throws {RangeError} For an option of the kind `unknown`.
     */
    disableLanguage(option: LanguageOption): Promise<void>;
}

/** The stop modes of the SetSleepTimer command. */
const SLEEP_TIMER_STOP_MODES = {
    cancel: 0,
    seconds: 1,
    endOfChapter: 2,
    endOfItem: 3
} as const;

export class PlaybackController implements PlaybackControl {
    readonly #remote: () => MediaRemote | undefined;

    constructor(remote: () => MediaRemote | undefined) {
        this.#remote = remote;
    }

    async play(): Promise<void> {
        await this.#send(commands => commands.play());
    }

    async pause(): Promise<void> {
        await this.#send(commands => commands.pause());
    }

    async togglePlayPause(): Promise<void> {
        await this.#send(commands => commands.togglePlayPause());
    }

    async stop(): Promise<void> {
        await this.#send(commands => commands.stop());
    }

    async next(): Promise<void> {
        await this.#send(commands => commands.nextTrack());
    }

    async previous(): Promise<void> {
        await this.#send(commands => commands.previousTrack());
    }

    async skipForward(seconds: number = 15): Promise<void> {
        await this.#send(commands => commands.skipForward(seconds));
    }

    async skipBackward(seconds: number = 15): Promise<void> {
        await this.#send(commands => commands.skipBackward(seconds));
    }

    async seek(seconds: number): Promise<void> {
        await this.#send(commands => commands.seekToPosition(seconds));
    }

    async setRepeat(mode: RepeatMode): Promise<void> {
        await this.#send(commands => commands.setRepeatMode(REPEAT_TO_PROTO[mode]));
    }

    async setShuffle(mode: ShuffleMode): Promise<void> {
        await this.#send(commands => commands.setShuffleMode(SHUFFLE_TO_PROTO[mode]));
    }

    async setRate(rate: number): Promise<void> {
        const rates = this.#remote()?.state.nowPlayingClient?.supportedRates ?? [];

        // Rate 0 pauses, and an app that lists no rates may still take one.
        if (rate !== 0 && rates.length > 0 && !rates.some(supported => Math.abs(supported - rate) < 0.001)) {
            throw new RangeError(`The app plays at ${rates.join(', ')}, not at ${rate}.`);
        }

        await this.#send(commands => commands.changePlaybackRate(rate));
    }

    async setSleepTimer(timer: SleepTimer): Promise<void> {
        if (typeof timer === 'number') {
            if (!(timer > 0)) {
                throw new RangeError('A sleep timer needs a positive number of seconds.');
            }

            await this.#send(commands => commands.setSleepTimer(timer, SLEEP_TIMER_STOP_MODES.seconds));

            return;
        }

        await this.#send(commands => commands.setSleepTimer(0, SLEEP_TIMER_STOP_MODES[timer]));
    }

    async cancelSleepTimer(): Promise<void> {
        await this.#send(commands => commands.setSleepTimer(0, SLEEP_TIMER_STOP_MODES.cancel));
    }

    async setLanguage(option: LanguageOption): Promise<void> {
        const fields = languageOptionFields(option);

        await this.#send(commands => commands.enableLanguageOption(fields));
    }

    async disableLanguage(option: LanguageOption): Promise<void> {
        const fields = languageOptionFields(option);

        await this.#send(commands => commands.disableLanguageOption(fields));
    }

    /** Runs a command and turns a refusal into a {@link CommandRefusedError} with string reasons. */
    async #send(command: (commands: MediaRemote['commands']) => Promise<void>): Promise<void> {
        const remote = this.#remote();

        if (!remote) {
            throw new UnavailableError('playback', 'disconnected');
        }

        try {
            await command(remote.commands);
        } catch (err) {
            if (err instanceof SendCommandError) {
                throw CommandRefusedError.from(err);
            }

            throw err;
        }
    }
}
