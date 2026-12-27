import type { AirPlaySession, AudioSource, BufferedAudioPlayback, UrlPlayback as AirPlayUrlPlayback } from '@apple-protocols/airplay';
import { ConnectionClosedError } from '@apple-protocols/core';
import { requireSession, UnavailableError } from '../errors';
import { claimAudio, releaseAudio } from './claim';
import { prepareMedia } from './prepare';
import type { PlayUrlOptions, StreamAudioOptions } from '../types';

/** The volume in dB of a new audio stream without a `volume` option; it would start silent otherwise. */
export const DEFAULT_VOLUME_DB = -20;

/** Converts a volume from 0 to 1 to dB on the curve RAOP uses too, where 0 is silent (-144 dB) and 1 is 0 dB. */
export function toDecibels(volume: number): number {
    if (volume <= 0) {
        return -144;
    }

    return 20 * Math.log10(Math.min(volume, 1));
}

/**
 * One URL playback or audio stream on a connection of its own. It ends when it played out, on
 * {@link stop}, or when the AirPlay session of the device ends.
 */
export interface MediaPlayback {
    readonly kind: 'url' | 'audio';

    /**
     * Settles when playback ended. For a URL, polling or watching the device starts at the first
     * read, so a consumer that never reads this sends nothing extra.
     */
    readonly ended: Promise<void>;

    stop(): void;
}

/** A URL the device plays itself. Its position is in `device.nowPlaying`. */
export interface UrlPlayback extends MediaPlayback {
    readonly kind: 'url';

    /** @throws {PlaybackError} When playback ended or the device refuses. */
    pause(): Promise<void>;

    /** @throws {PlaybackError} When playback ended or the device refuses. */
    resume(): Promise<void>;

    /**
     * Jumps to a position in seconds. Resolves when the device accepted it, before it plays there.
     *
     * @throws {RangeError} When the position is negative or not a number.
     * @throws {PlaybackError} When playback ended or the device refuses.
     */
    seek(seconds: number): Promise<void>;
}

/**
 * A buffered audio stream (experimental). The device holds seconds of audio ahead, so it pauses,
 * resumes and seeks without a new stream.
 */
export interface BufferedPlayback extends MediaPlayback {
    readonly kind: 'audio';
    readonly mode: 'buffered';

    /** Whether {@link seek} works: the source has a `seek()` method. */
    readonly canSeek: boolean;

    /** Whether the device holds its play position, after {@link pause} or before playback started. */
    readonly paused: boolean;

    /** The play position in seconds of the source, estimated from the start the device picked. */
    readonly position: number;

    pause(): Promise<void>;

    resume(): Promise<void>;

    /**
     * Jumps to `seconds` in the source; the device drops what it holds and plays from there.
     *
     * @throws {PlaybackError} When the source cannot seek.
     */
    seek(seconds: number): Promise<void>;
}

/** Wraps a buffered stream of the airplay package in a {@link BufferedPlayback} with the bookkeeping of the caller. */
export function bufferedPlayback(playback: BufferedAudioPlayback, ended: Promise<void>, stop: () => void): BufferedPlayback {
    return {
        kind: 'audio',
        mode: 'buffered',
        ended,
        get canSeek(): boolean {
            return playback.canSeek;
        },
        get paused(): boolean {
            return playback.paused;
        },
        get position(): number {
            return playback.position;
        },
        pause: () => playback.pause(),
        resume: () => playback.resume(),
        seek: (seconds: number) => playback.seek(seconds),
        stop
    };
}

class Playback implements MediaPlayback {
    get kind(): 'url' | 'audio' {
        return this.#kind;
    }

    /**
     * Settles when playback ended. For a URL, polling or watching the device starts at the first
     * read, so a consumer that never reads this sends nothing extra.
     */
    get ended(): Promise<void> {
        this.#ended ??= this.#wait();

        return this.#ended;
    }

    readonly #kind: 'url' | 'audio';
    readonly #stop: () => void;
    readonly #wait: () => Promise<void>;
    #ended?: Promise<void>;

    constructor(kind: 'url' | 'audio', wait: () => Promise<void>, stop: () => void) {
        this.#kind = kind;
        this.#stop = stop;
        this.#wait = wait;
    }

    stop(): void {
        this.#stop();
    }
}

class UrlMediaPlayback extends Playback implements UrlPlayback {
    override get kind(): 'url' {
        return 'url';
    }

    readonly #playback: AirPlayUrlPlayback;

    constructor(playback: AirPlayUrlPlayback, wait: () => Promise<void>, stop: () => void) {
        super('url', wait, stop);

        this.#playback = playback;
    }

    async pause(): Promise<void> {
        await this.#playback.pause();
    }

    async resume(): Promise<void> {
        await this.#playback.resume();
    }

    async seek(seconds: number): Promise<void> {
        await this.#playback.seek(seconds);
    }
}

type Running = {
    readonly abort: AbortController;
    playback?: Playback;
};

/**
 * URL playback and audio streaming. Each runs on its own connection, so remote control stays
 * untouched, and a new one of a kind stops the previous one.
 */
export interface MediaControl {
    /**
     * Has the device fetch and play a URL. Resolves once playback started.
     *
     * @throws {UnavailableError} When the device cannot play URLs; stream the audio instead.
     * @throws {PlaybackError} When the device refuses this URL.
     */
    playUrl(url: string, options?: PlayUrlOptions): Promise<UrlPlayback>;

    /**
     * Streams audio to the device. Resolves once the stream is set up; {@link MediaPlayback.ended}
     * settles when the source ran out and the stream closed. With `mode: 'buffered'`
     * (experimental) it resolves with a {@link BufferedPlayback}.
     *
     * @throws {PlaybackError} For a buffered stream, when the session is not on PTP or the device takes no ALAC at 44100 Hz for buffered audio.
     */
    streamAudio(source: AudioSource, options: StreamAudioOptions & {readonly mode: 'buffered'}): Promise<BufferedPlayback>;
    streamAudio(source: AudioSource, options?: StreamAudioOptions): Promise<MediaPlayback>;
}

export class MediaController implements MediaControl {
    readonly #session: () => AirPlaySession | undefined;
    #audio?: Running;
    #url?: Running;

    constructor(session: () => AirPlaySession | undefined) {
        this.#session = session;
    }

    /**
     * Has the device fetch and play a URL. Resolves once playback started.
     *
     * @throws {UnavailableError} When the device cannot play URLs; stream the audio instead.
     * @throws {PlaybackError} When the device refuses this URL.
     */
    async playUrl(url: string, options: PlayUrlOptions = {}): Promise<UrlPlayback> {
        if (!requireSession(this.#session(), 'playUrl').supportsUrlPlayback) {
            throw new UnavailableError('playUrl', 'unsupported', 'This device cannot play a URL itself; stream the audio instead.');
        }

        this.#url?.abort.abort();
        this.#url?.playback?.stop();

        const running: Running = {abort: new AbortController()};
        const signal = options.signal ? AbortSignal.any([running.abort.signal, options.signal]) : running.abort.signal;

        this.#url = running;

        await prepareMedia(this, signal);

        const playback = await requireSession(this.#session(), 'playUrl').playUrl(url, {position: options.position ?? 0, signal});

        if (this.#url !== running) {
            playback.stop();

            throw new ConnectionClosedError('URL playback cancelled.');
        }

        const urlPlayback = new UrlMediaPlayback(playback, async () => {
            try {
                await playback.ended;
            } finally {
                if (this.#url === running) {
                    this.#url = undefined;
                }
            }
        }, () => {
            running.abort.abort();
            playback.stop();
        });

        running.playback = urlPlayback;

        return urlPlayback;
    }

    /**
     * Streams audio to the device. Resolves once the stream is set up; {@link MediaPlayback.ended}
     * settles when the source ran out and the stream closed. With `mode: 'buffered'`
     * (experimental) it resolves with a {@link BufferedPlayback}.
     */
    streamAudio(source: AudioSource, options: StreamAudioOptions & {readonly mode: 'buffered'}): Promise<BufferedPlayback>;
    streamAudio(source: AudioSource, options?: StreamAudioOptions): Promise<MediaPlayback>;
    async streamAudio(source: AudioSource, options: StreamAudioOptions = {}): Promise<MediaPlayback> {
        requireSession(this.#session(), 'streamAudio');

        const running: Running = {abort: new AbortController()};
        const signal = options.signal ? AbortSignal.any([running.abort.signal, options.signal]) : running.abort.signal;
        const volumeDb = options.volume === undefined ? DEFAULT_VOLUME_DB : toDecibels(options.volume);

        const stop = (): void => {
            running.abort.abort();
            running.playback?.stop();
        };

        // Stops the previous stream, or takes the device out of a group stream.
        claimAudio(this, stop);
        this.#audio = running;

        await prepareMedia(this, signal);

        const playback = await requireSession(this.#session(), 'streamAudio').streamAudio(source, {volumeDb, redundancy: options.redundancy, signal, mode: options.mode, clientId: options.clientId, onCommand: options.onCommand});

        if (this.#audio !== running) {
            playback.stop();

            throw new ConnectionClosedError('Audio stream cancelled.');
        }

        const finished = playback.ended.finally(() => {
            releaseAudio(this, stop);

            if (this.#audio === running) {
                this.#audio = undefined;
            }
        });

        finished.catch(() => undefined);

        const stopPlayback = (): void => {
            running.abort.abort();
            playback.stop();
        };

        running.playback = new Playback('audio', () => finished, stopPlayback);

        if (playback.mode === 'buffered') {
            return bufferedPlayback(playback, finished, stopPlayback);
        }

        return running.playback;
    }
}
