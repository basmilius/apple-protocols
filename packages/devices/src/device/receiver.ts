import { type AirPlaySession, type AudioSource, type BufferedAudioPlayback, connect as connectAirPlay, type TimingServer } from '@apple-protocols/airplay';
import { connect as connectRaop } from '@apple-protocols/airplay/raop';
import { ConnectionClosedError, type LogSink } from '@apple-protocols/core';
import { Context } from '@apple-protocols/core/transport';
import { accessoryCredentialsOf } from '../credentials/credentials';
import { lookupDeviceModel, readModelIdentifier } from '../deviceModel';
import type { DeviceModel } from '../deviceModels/types';
import { UnavailableError } from '../errors';
import { logSinkOf } from '../lifecycle/log';
import { acquireTiming, acquireTimingServer, releaseTiming, type Timing } from '../lifecycle/timing';
import { claimAudio, releaseAudio } from '../media/claim';
import { type BufferedPlayback, bufferedPlayback, DEFAULT_VOLUME_DB, type MediaPlayback, toDecibels } from '../media/media';
import { Pairing, type PairOptions } from '../pairing/pairing';
import type { DeviceOptions, ReceiverTarget, ReceiverTransport, StreamAudioOptions } from '../types';
import { toAirPlayTarget } from './device';

/**
 * The `timing` option works as on a device, but the shared timing is held only while a stream
 * runs. A RAOP stream always uses NTP: the given `TimingServer`, or the shared one. A RAOP
 * receiver that pairs gets pair-verify with the `credentials`, or a transient pairing without.
 */
export type ReceiverOptions = Pick<DeviceOptions, 'credentials' | 'identity' | 'log' | 'logLevels' | 'timing'> & {
    /** Answers the password challenge of a RAOP receiver. */
    readonly password?: string;

    /** The transport to stream over. AirPlay when the target has that service, RAOP otherwise. */
    readonly transport?: ReceiverTransport;
};

type Stream = {
    readonly ended: Promise<void>;

    /** Set for a buffered stream. */
    readonly buffered?: BufferedAudioPlayback;

    stop(): void;
    close(): void;
};

type Running = {
    readonly abort: AbortController;

    /** Stops this stream when another one claims the receiver. */
    release(): void;

    stop?(): void;
};

/** An AirPlay session a group stream opened on a receiver, with the timing it holds. */
export type ReceiverGroupSession = {
    readonly session: AirPlaySession;
    close(): void;
};

/** Package-internal: how a group stream connects to a receiver without a public method for it. */
const groupSessions = new WeakMap<Receiver, (signal: AbortSignal) => Promise<ReceiverGroupSession>>();

/**
 * Connects to an AirPlay receiver for a group stream, with timing of its own for as long as the
 * session lives; `close()` ends both.
 *
 * @throws {UnavailableError} When there is no timing.
 */
export async function openReceiverGroupSession(receiver: Receiver, signal: AbortSignal): Promise<ReceiverGroupSession> {
    return await groupSessions.get(receiver)(signal);
}

/**
 * An audio destination such as a speaker, a TV or an AirPort Express. Each stream opens its
 * own AirPlay or RAOP connection and closes it when the stream ends.
 */
export class Receiver {
    get address(): string {
        return this.#target.address;
    }

    get id(): string {
        return this.#id;
    }

    get model(): DeviceModel {
        return lookupDeviceModel(this.modelName);
    }

    /** The model identifier from the TXT record; empty when unknown. */
    get modelName(): string {
        return readModelIdentifier(this.#target.airplay?.txt) ?? readModelIdentifier(this.#target.raop?.txt) ?? '';
    }

    /** The transport a stream uses. */
    get transport(): ReceiverTransport {
        return this.#options.transport ?? (this.#target.raop && !this.#target.airplay ? 'raop' : 'airplay');
    }

    readonly #context: Context;
    readonly #id: string;
    readonly #logSink?: LogSink;
    readonly #options: ReceiverOptions;
    readonly #target: ReceiverTarget;
    #running?: Running;

    constructor(target: ReceiverTarget, options: ReceiverOptions = {}) {
        this.#id = target.id ?? target.address;
        this.#options = options;
        this.#target = target;
        this.#logSink = logSinkOf(this.#id, options);
        this.#context = new Context(this.#id, options.identity, this.#logSink);

        groupSessions.set(this, signal => this.#openGroupSession(signal));
    }

    /**
     * Starts a PIN pairing over AirPlay; the PIN shows on screen once this resolves. The
     * credentials it yields go into the `credentials` option.
     */
    static async pair(target: ReceiverTarget, options: PairOptions = {}): Promise<Pairing> {
        return await Pairing.start({address: target.address, id: target.id, port: target.airplay?.port, txt: target.airplay?.txt}, options);
    }

    /**
     * Streams audio to the receiver. Resolves once the stream is set up;
     * {@link MediaPlayback.ended} settles when the source ran out and the connection closed. A new
     * stream stops the previous one, and the source is stopped in every case.
     *
     * @throws {CredentialsError} When an AirPlay receiver needs credentials from a PIN pairing.
     * @throws {SetupError} When the given PTP node cannot serve an AirPlay receiver and there is no timing server to fall back on.
     * @throws {UnavailableError} When there is no timing: `timing: false`, or the shared timing could not start; for a buffered stream, when the receiver streams over RAOP.
     * @throws {PlaybackError} For a buffered stream, when the session is not on PTP or the receiver takes no ALAC at 44100 Hz for buffered audio.
     */
    streamAudio(source: AudioSource, options: StreamAudioOptions & {readonly mode: 'buffered'}): Promise<BufferedPlayback>;
    streamAudio(source: AudioSource, options?: StreamAudioOptions): Promise<MediaPlayback>;
    async streamAudio(source: AudioSource, options: StreamAudioOptions = {}): Promise<MediaPlayback> {
        if (options.mode === 'buffered' && this.transport === 'raop') {
            await source.stop();

            throw new UnavailableError('streamAudio', 'unsupported', 'A buffered stream needs AirPlay; this receiver streams over RAOP.');
        }

        const running: Running = {
            abort: new AbortController(),
            release: () => {
                running.abort.abort();
                running.stop?.();
            }
        };

        const signal = options.signal ? AbortSignal.any([running.abort.signal, options.signal]) : running.abort.signal;

        // Stops the previous stream, or takes the receiver out of a group stream.
        claimAudio(this, running.release);
        this.#running = running;

        let stream: Stream;

        try {
            stream = this.transport === 'raop'
                ? await this.#streamRaop(source, await this.#beforeStream(source, () => this.#raopTiming(signal)), signal, options.volume)
                : await this.#streamAirPlay(source, await this.#beforeStream(source, () => this.#airPlayTiming(signal)), signal, options);
        } catch (err) {
            this.#finish(running);

            throw err;
        }

        if (this.#running !== running) {
            stream.stop();

            throw new ConnectionClosedError('Audio stream cancelled.');
        }

        const stop = (): void => {
            running.abort.abort();
            stream.stop();
        };

        const ended = stream.ended.finally(() => {
            stream.close();
            this.#finish(running);
        });

        // Nobody may be waiting yet when the stream fails; `ended` still rejects for whoever looks.
        ended.catch(() => undefined);

        running.stop = stop;

        if (stream.buffered) {
            return bufferedPlayback(stream.buffered, ended, stop);
        }

        return {kind: 'audio', ended, stop};
    }

    /**
     * Runs a step that comes before the stream itself. A session stops the source once it streams;
     * when a step before that fails, nobody else does.
     */
    async #beforeStream<T>(source: AudioSource, step: () => Promise<T>): Promise<T> {
        try {
            return await step();
        } catch (err) {
            await source.stop();

            throw err;
        }
    }

    /** Ends the bookkeeping of a stream, unless a newer one took over, which then holds the timing. */
    #finish(running: Running): void {
        releaseAudio(this, running.release);

        if (this.#running !== running) {
            return;
        }

        this.#running = undefined;
        releaseTiming(this);
    }

    async #connectAirPlay(timing: Timing, signal: AbortSignal): Promise<AirPlaySession> {
        const target = this.#target;

        return await connectAirPlay(toAirPlayTarget({address: target.address, id: target.id, port: target.airplay?.port, txt: target.airplay?.txt}), {
            credentials: this.#options.credentials ? accessoryCredentialsOf(this.#options.credentials) : undefined,
            context: this.#context,
            ptp: timing.ptp,
            timing: timing.timing,
            signal
        });
    }

    /** A group stream holds timing under a key of its own, so it never releases the timing of a stream of the receiver itself. */
    async #openGroupSession(signal: AbortSignal): Promise<ReceiverGroupSession> {
        const user = {};

        try {
            const session = await this.#connectAirPlay(await this.#airPlayTiming(signal, user), signal);

            return {
                session,
                close: () => {
                    void session.close();
                    releaseTiming(user);
                }
            };
        } catch (err) {
            releaseTiming(user);

            throw err;
        }
    }

    async #streamAirPlay(source: AudioSource, timing: Timing, signal: AbortSignal, options: StreamAudioOptions): Promise<Stream> {
        const session = await this.#beforeStream(source, () => this.#connectAirPlay(timing, signal));

        try {
            const playback = await session.streamAudio(source, {
                volumeDb: options.volume === undefined ? DEFAULT_VOLUME_DB : toDecibels(options.volume),
                redundancy: options.redundancy,
                mode: options.mode,
                clientId: options.clientId,
                onCommand: options.onCommand,
                signal
            });

            return {
                ended: playback.ended,
                buffered: playback.mode === 'buffered' ? playback : undefined,
                stop: () => playback.stop(),
                close: () => void session.close()
            };
        } catch (err) {
            void session.close();

            throw err;
        }
    }

    async #streamRaop(source: AudioSource, timing: TimingServer, signal: AbortSignal, volume?: number): Promise<Stream> {
        const target = this.#target;
        const session = await this.#beforeStream(source, () => connectRaop({address: target.address, id: target.id, port: target.raop?.port, txt: target.raop?.txt}, {
            timing,
            context: this.#context,
            credentials: this.#options.credentials ? accessoryCredentialsOf(this.#options.credentials) : undefined,
            password: this.#options.password,
            signal
        }));

        try {
            // Without a volume the receiver keeps its own.
            const playback = await session.stream(source, volume === undefined ? {} : {volumeDb: toDecibels(volume)});

            return {ended: playback.ended, stop: () => playback.stop(), close: () => void session.close()};
        } catch (err) {
            void session.close();

            throw err;
        }
    }

    /**
     * The timing of an AirPlay stream: PTP and the NTP fallback from the `timing` option, or the
     * shared ones.
     *
     * @throws {UnavailableError} When there is no timing at all.
     * @throws {ConnectionClosedError} When the signal aborted while it started.
     */
    async #airPlayTiming(signal: AbortSignal, user: object = this): Promise<Timing> {
        const timing = await acquireTiming(this.#options.timing, user, this.#logSink);

        return available(timing.ptp || timing.timing ? timing : undefined, signal);
    }

    /**
     * The NTP timing server of a RAOP stream, because AirPlay 1 has no PTP: the one of the
     * `timing` option, or the shared one.
     *
     * @throws {UnavailableError} When there is no timing server.
     * @throws {ConnectionClosedError} When the signal aborted while it started.
     */
    async #raopTiming(signal: AbortSignal): Promise<TimingServer> {
        return available(await acquireTimingServer(this.#options.timing, this, this.#logSink), signal);
    }
}

function available<T>(timing: T | undefined, signal: AbortSignal): T {
    if (!timing) {
        throw new UnavailableError('streamAudio', 'disconnected', 'The receiver has no timing to synchronize with: it is turned off, or the timing could not start.');
    }

    if (signal.aborted) {
        throw new ConnectionClosedError('Audio stream cancelled.');
    }

    return timing;
}
