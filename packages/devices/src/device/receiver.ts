import { type AudioSource, connect as connectAirPlay, type TimingServer } from '@apple-protocols/airplay';
import { connect as connectRaop } from '@apple-protocols/airplay/raop';
import { ConnectionClosedError, type LogSink } from '@apple-protocols/core';
import { Context } from '@apple-protocols/core/transport';
import { accessoryCredentialsOf } from '../credentials/credentials';
import { lookupDeviceModel, type DeviceModel } from '../deviceModel';
import { UnavailableError } from '../errors';
import { logSinkOf } from '../lifecycle/log';
import { acquireTimingServer, releaseTimingServer } from '../lifecycle/timing';
import { DEFAULT_VOLUME_DB, type MediaPlayback, toDecibels } from '../media/media';
import { Pairing, type PairOptions } from '../pairing/pairing';
import type { DeviceOptions, ReceiverTarget, ReceiverTransport, StreamAudioOptions } from '../types';
import { toAirPlayTarget } from './device';

export type ReceiverOptions = Pick<DeviceOptions, 'credentials' | 'identity' | 'log' | 'logLevels'> & {
    /**
     * The NTP timing server the receiver synchronizes with. When omitted, the receiver uses the
     * server all devices share, for as long as a stream runs.
     */
    readonly timing?: TimingServer;

    /** Answers the password challenge of a RAOP receiver. */
    readonly password?: string;

    /** The transport to stream over. AirPlay when the target has that service, RAOP otherwise. */
    readonly transport?: ReceiverTransport;
};

type Stream = {
    readonly ended: Promise<void>;
    stop(): void;
    close(): void;
};

type Running = {
    readonly abort: AbortController;
    stop?(): void;
};

/**
 * A receiver that is neither an Apple TV nor a HomePod, such as a speaker, a TV or a Mac. It
 * takes audio streams and nothing else: each stream opens its own connection, over AirPlay or
 * over RAOP, and closes it when the stream ends.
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
        const txt = this.#target.airplay?.txt ?? this.#target.raop?.txt;

        return txt?.model ?? txt?.am ?? '';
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
     * @throws {UnavailableError} When no timing server could start.
     */
    async streamAudio(source: AudioSource, options: StreamAudioOptions = {}): Promise<MediaPlayback> {
        this.#running?.abort.abort();
        this.#running?.stop?.();

        const running: Running = {abort: new AbortController()};
        const signal = options.signal ? AbortSignal.any([running.abort.signal, options.signal]) : running.abort.signal;

        this.#running = running;

        let stream: Stream;

        try {
            const timing = await this.#beforeStream(source, () => this.#timing(signal));

            stream = this.transport === 'raop'
                ? await this.#streamRaop(source, timing, signal, options.volume)
                : await this.#streamAirPlay(source, timing, signal, options.volume);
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

    /** Ends the bookkeeping of a stream, unless a newer one took over, which then holds the timing server. */
    #finish(running: Running): void {
        if (this.#running !== running) {
            return;
        }

        this.#running = undefined;
        releaseTimingServer(this);
    }

    async #streamAirPlay(source: AudioSource, timing: TimingServer, signal: AbortSignal, volume?: number): Promise<Stream> {
        const target = this.#target;
        const session = await this.#beforeStream(source, () => connectAirPlay(toAirPlayTarget({address: target.address, id: target.id, port: target.airplay?.port, txt: target.airplay?.txt}), {
            credentials: this.#options.credentials ? accessoryCredentialsOf(this.#options.credentials) : undefined,
            context: this.#context,
            timing,
            signal
        }));

        try {
            const playback = await session.streamAudio(source, {
                volumeDb: volume === undefined ? DEFAULT_VOLUME_DB : toDecibels(volume),
                signal
            });

            return {ended: playback.ended, stop: () => playback.stop(), close: () => void session.close()};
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
     * The timing server of the options, or the shared one.
     *
     * @throws {UnavailableError} When the shared server could not start.
     * @throws {ConnectionClosedError} When the signal aborted while it started.
     */
    async #timing(signal: AbortSignal): Promise<TimingServer> {
        const timing = this.#options.timing ?? await acquireTimingServer(this, this.#logSink);

        if (!timing) {
            throw new UnavailableError('streamAudio', 'disconnected', 'The timing server could not start, so the receiver has nothing to synchronize with.');
        }

        if (signal.aborted) {
            throw new ConnectionClosedError('Audio stream cancelled.');
        }

        return timing;
    }
}
