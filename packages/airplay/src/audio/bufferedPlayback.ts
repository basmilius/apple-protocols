import { PlaybackError } from '@apple-protocols/core';
import type { AirPlaySession } from '../session';
import type { BufferedAudioStats, BufferedAudioStream } from './buffered';
import type { AudioSourceSession } from './sourceSession';

/**
 * A running buffered audio stream (type 103) on a connection of its own. The receiver holds
 * seconds of audio ahead, so it can pause, resume and, for a source that seeks, jump without
 * tearing the stream down. Owns that connection and the source: both end when the source ran out
 * and played, on {@link stop}, or when the session it came from ends.
 */
export class BufferedAudioPlayback {
    get mode(): 'buffered' {
        return 'buffered';
    }

    /** Whether {@link seek} works: the source has a `seek()` method. */
    get canSeek(): boolean {
        return this.#source.canSeek;
    }

    /**
     * Settles when streaming is over: resolves once the source ran out, played and TEARDOWN went
     * out, rejects when the stream failed or was stopped halfway.
     */
    get ended(): Promise<void> {
        return this.#ended;
    }

    /** Whether the receiver holds its play position, after {@link pause} or before playback started. */
    get paused(): boolean {
        return this.#stream.paused;
    }

    /** The play position in seconds of the source, estimated from the anchor the receiver picked. */
    get position(): number {
        return this.#stream.position;
    }

    /** Aborts when the stream's connection closes. */
    get signal(): AbortSignal {
        return this.#session.signal;
    }

    get stats(): BufferedAudioStats {
        return this.#stream.stats;
    }

    readonly #ended: Promise<void>;
    readonly #session: AirPlaySession;
    readonly #source: AudioSourceSession;
    readonly #stream: BufferedAudioStream;

    constructor(session: AirPlaySession, stream: BufferedAudioStream, source: AudioSourceSession) {
        this.#session = session;
        this.#source = source;
        this.#stream = stream;
        this.#ended = this.#run();

        // Nobody may be waiting yet when streaming fails; `ended` still rejects for whoever looks.
        this.#ended.catch(() => undefined);
    }

    /** Has the receiver hold its play position; the audio it holds stays. */
    async pause(): Promise<void> {
        await this.#stream.pause();
    }

    /** Plays on from where the receiver held. */
    async resume(): Promise<void> {
        await this.#stream.resume();
    }

    /**
     * Jumps to `seconds` in the source: the receiver drops what it holds and plays from there, or
     * stays paused when it was.
     *
     * @throws {PlaybackError} When the source cannot seek.
     */
    async seek(seconds: number): Promise<void> {
        if (!this.#source.canSeek) {
            throw new PlaybackError('This audio source cannot seek.');
        }

        if (!Number.isFinite(seconds) || seconds < 0) {
            throw new RangeError('The seek position must be a number of seconds from 0.');
        }

        await this.#stream.seek(this.#source, seconds);
    }

    /** Stops the source and closes the connection, without TEARDOWN. */
    stop(): void {
        void this.#source.stop().catch(error => this.#session.context.logger.error('Audio source cleanup failed', error));
        this.#stream.close();
        void this.#session.close();
    }

    async #run(): Promise<void> {
        try {
            await this.#stream.stream(this.#source);
        } finally {
            // The session goes first, so a source that fails or hangs on stop cannot keep it open.
            this.#stream.close();
            void this.#session.close();
            await this.#source.stop();
        }
    }
}
