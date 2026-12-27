import { randomBytes } from 'node:crypto';
import { createConnection, type Socket } from 'node:net';
import { ConnectionClosedError, PlaybackError, SetupError } from '@apple-protocols/core';
import { ChaCha20 } from '@apple-protocols/core/crypto';
import { Plist } from '@apple-protocols/core/encoding';
import type { Context } from '@apple-protocols/core/transport';
import type { ControlChannel } from '../channels/control';
import { AUDIO_BYTES_PER_CHANNEL, AUDIO_CHANNELS, AUDIO_FRAMES_PER_PACKET, AUDIO_SAMPLE_RATE } from '../const';
import type { PtpClockLink } from '../timing/ptp';
import { ptpNowNs } from '../timing/ptp/timestamp';
import { randomInt32, randomInt64 } from '../utils';
import { alacMagicCookie } from './alac';
import { ALAC, ALAC_24, advertisedFormats, type AudioStreamFormat, bitIndex, formatName } from './format';
import type { AudioSourceSession } from './sourceSession';

/** SETUP `type` of a buffered audio stream. */
const BUFFERED_STREAM_TYPE = 103;

/** Seconds of audio the stream keeps ahead of the play position in the receiver's buffer. */
const LEAD_SECONDS = 8;

/** Seconds of audio sent before the stream asks the receiver to start, and again after a seek. */
const START_SECONDS = 1;

/** Milliseconds the stream waits between two looks at the play position when it has nothing to send. */
const IDLE_INTERVAL = 50;

/** Milliseconds of margin after the last frame played out, before TEARDOWN. */
const PLAYOUT_MARGIN = 500;

/** Bytes in front of the encrypted part of a frame: the length, the media time and the sequence number. */
const HEADER_LENGTH = 19;

/** The extension that names the format of a frame, as the index of its `audioFormat` bit. */
const EXTENSION_AUDIO_FORMAT = 0x02;

/** Bytes behind the encrypted part: the Poly1305 tag and the 8-byte nonce counter. */
const TRAILER_LENGTH = 24;

/** Bytes per PCM frame of the source. */
const FRAME_SIZE = AUDIO_CHANNELS * AUDIO_BYTES_PER_CHANNEL;

/** Bytes per packet of source PCM. */
const PACKET_SIZE = AUDIO_FRAMES_PER_PACKET * FRAME_SIZE;

/** What a buffered stream runs on: the control channel of an audio session that runs PTP. */
export type BufferedAudioStreamTarget = {
    readonly context: Context;
    readonly control: ControlChannel;

    /** Receiver address for the audio connection. */
    readonly address: string;

    readonly format: AudioStreamFormat;
    readonly ptp: PtpClockLink;

    /** The bundle identifier the stream SETUP names as `clientID`; the key stays out without it. */
    readonly clientId?: string;
};

/** Counters of a buffered stream. */
export type BufferedAudioStats = {
    readonly packetsSent: number;
    readonly totalBytesSent: number;

    /** Seconds of audio the receiver holds ahead of its play position, as far as the sender knows. */
    readonly bufferedSeconds: number;
};

/** Where media time `media` renders, in `performance.now()` milliseconds. */
type Anchor = {
    readonly media: number;
    readonly localMs: number;
};

/**
 * Picks the format of a buffered stream from the receiver's `/info` and features: ALAC
 * 44100/16/2 when the receiver lists it or nothing names a format, otherwise ALAC 44100/24/2.
 * Apple receivers list ALAC for a buffered stream only at 24 bits.
 *
 * @throws {PlaybackError} When the receiver names buffered formats, but no ALAC at 44100 Hz.
 */
export function selectBufferedFormat(info: Record<string, any>, features: bigint = 0n): AudioStreamFormat {
    const advertised = advertisedFormats(info, features, 'bufferStream');

    if (advertised === null) {
        return ALAC;
    }

    const format = [ALAC, ALAC_24].find((candidate) => advertised.includes(bitIndex(candidate.audioFormat)));

    if (format) {
        return format;
    }

    const names = advertised.map(formatName).join(', ');

    throw new PlaybackError(`The receiver takes these buffered stream formats: ${names}. A buffered stream sends ALAC at 44100 Hz, 16 or 24-bit stereo; 48000 Hz is not supported. Use a realtime stream instead.`);
}

function toArrayBuffer(buffer: Buffer): ArrayBuffer {
    return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer;
}

/** A 64-bit fraction of a second, which a plist reads as signed, in nanoseconds. */
function fractionToNs(fraction: bigint | number): bigint {
    return (BigInt.asUintN(64, BigInt(fraction)) * 1_000_000_000n) >> 64n;
}

/**
 * A buffered audio stream (type 103): the audio goes over a TCP connection of its own, well ahead
 * of the play position, and the receiver renders it on its PTP clock from an anchor it picks.
 * Pausing, resuming and seeking change the rate and the receiver's buffer instead of the stream.
 *
 * On the connection every frame is a 4-byte big-endian length that counts itself, the media time
 * as a CMTime (value int64 and timescale int32, big-endian), a 24-bit sequence number, then the
 * extension list and the ALAC packet encrypted with ChaCha20-Poly1305 under the stream key `shk`.
 * The CMTime is the AAD; the tag and the 8-byte little-endian nonce counter close the frame.
 */
export class BufferedAudioStream {
    get stats(): BufferedAudioStats {
        return {
            packetsSent: this.#packetsSent,
            totalBytesSent: this.#totalBytesSent,
            bufferedSeconds: Math.max(0, this.#mediaNext - this.#playhead()) / AUDIO_SAMPLE_RATE
        };
    }

    /** Whether the receiver holds the play position: after {@link pause}, and until playback starts. */
    get paused(): boolean {
        return !this.#anchor;
    }

    /** The play position in seconds of the source. */
    get position(): number {
        return Math.max(0, this.#sourceBase.seconds + (this.#playhead() - this.#sourceBase.media) / AUDIO_SAMPLE_RATE);
    }

    readonly #address: string;
    readonly #clientId?: string;
    readonly #context: Context;
    readonly #control: ControlChannel;

    /**
     * The extension list before every packet: type, length and value, closed by a zero. An Apple
     * receiver reads the format from it alone and drops a frame without it, with no sign to the sender.
     */
    readonly #extensions: Buffer;

    readonly #format: AudioStreamFormat;
    readonly #ptp: PtpClockLink;
    readonly #key: Buffer = randomBytes(32);
    readonly #operations: (() => Promise<void>)[] = [];
    #anchor?: Anchor;
    #closed: boolean = false;
    #counter: bigint = 0n;
    #endMedia?: number;
    #mediaNext: number = randomInt32() & 0x7FFFFFFF;
    #packetsSent: number = 0;
    #pausedMedia: number = this.#mediaNext;
    #pendingStart?: number = this.#mediaNext;
    #port: number = 0;
    #seqNext: number = randomInt32() & 0x7FFFFF;
    #socket?: Socket;
    #sourceBase: {media: number; seconds: number} = {media: this.#mediaNext, seconds: 0};

    /** As the receiver sent it: an Apple receiver sends a 64-bit id, which only a `bigint` holds. */
    #streamId: number | bigint = 0;

    #totalBytesSent: number = 0;
    #wake?: () => void;

    constructor(target: BufferedAudioStreamTarget) {
        this.#address = target.address;
        this.#clientId = target.clientId;
        this.#context = target.context;
        this.#control = target.control;
        this.#extensions = Buffer.from([EXTENSION_AUDIO_FORMAT, 1, bitIndex(target.format.audioFormat), 0]);
        this.#format = target.format;
        this.#ptp = target.ptp;
    }

    get #path(): string {
        return `/${this.#control.sessionId}`;
    }

    /**
     * Sets the stream up: SETUP type 103 with ALAC and an APAP connection, the decoder cookie, the
     * audio mode, then the TCP connection to the port the receiver named.
     *
     * @throws {SetupError} When a request fails or the receiver names no port.
     */
    async setup(): Promise<void> {
        this.#context.logger.info('[audio]', `Buffered stream, ${this.#format.name}`);

        const response = await this.#control.setup(this.#path, {
            streams: [{
                audioFormat: this.#format.audioFormat,
                audioFormatIndex: Math.log2(this.#format.audioFormat),
                audioMode: 'default',
                ...(this.#clientId ? {clientID: this.#clientId} : {}),
                ct: this.#format.compressionType,
                isMedia: true,
                shk: toArrayBuffer(this.#key),
                spf: AUDIO_FRAMES_PER_PACKET,
                streamConnectionID: randomInt64(),
                streamConnections: {
                    streamConnectionTypeAPAP: {
                        streamConnectionKeyUseStreamEncryptionKey: true
                    }
                },
                supportsDynamicStreamID: true,
                type: BUFFERED_STREAM_TYPE
            }]
        });

        this.#checkOpen('Audio setup cancelled.');

        if (response.status !== 200) {
            throw new SetupError(`Failed to set up the buffered stream: ${response.status} ${await response.text()}`);
        }

        const stream = (Plist.parse(await response.arrayBuffer()) as any)?.streams?.[0];
        const port = Number(stream?.streamConnections?.streamConnectionTypeAPAP?.streamConnectionKeyPort ?? 0) & 0xFFFF;

        if (!port) {
            throw new SetupError('The receiver named no port for the buffered stream.');
        }

        this.#port = port;
        this.#streamId = typeof stream.streamID === 'bigint' || typeof stream.streamID === 'number' ? stream.streamID : 0;
        this.#context.logger.info('[audio]', `Buffered stream ${this.#streamId} on port ${port}, receiver buffer ${stream.audioBufferSize ?? '?'} bytes`);

        // An Apple receiver builds the ALAC cookie itself from the format and answers 501; a Sonos takes it.
        const cookie = await this.#control.setMagicCookie(this.#path, {
            magicCookie: toArrayBuffer(alacMagicCookie(this.#format.bitDepth)),
            magicCookieID: randomInt64()
        });

        if (!cookie.ok && cookie.status !== 501) {
            throw new PlaybackError(`SETMAGICCOOKIE failed: ${cookie.status} ${cookie.statusText}`);
        }

        await this.#expectOk(this.#control.setAudioMode('default'), 'POST /audioMode');
        await this.#connect();
    }

    /**
     * Sends the source until it runs out, asks the receiver to start once a second is buffered, and
     * waits until the last frame played out. Then it ends the stream and the session with TEARDOWN.
     */
    async stream(source: AudioSourceSession): Promise<void> {
        await source.start();

        let sourceDone = false;

        while (true) {
            this.#checkOpen('Audio stream cancelled.');

            const operation = this.#operations.shift();

            if (operation) {
                await operation();

                if (this.#endMedia === undefined) {
                    sourceDone = false;
                }

                continue;
            }

            const lead = this.#mediaNext - this.#playhead();

            if (this.#pendingStart !== undefined && (lead >= START_SECONDS * AUDIO_SAMPLE_RATE || sourceDone)) {
                await this.#start(this.#pendingStart);

                continue;
            }

            if (!sourceDone && lead < LEAD_SECONDS * AUDIO_SAMPLE_RATE) {
                sourceDone = !await this.#sendPacket(source);

                if (sourceDone) {
                    this.#endMedia = this.#mediaNext;
                    this.#context.logger.debug('[audio]', `Source done after ${this.#packetsSent} packets`);
                }

                continue;
            }

            if (sourceDone && this.#anchor && this.#playhead() >= this.#endMedia + PLAYOUT_MARGIN * AUDIO_SAMPLE_RATE / 1000) {
                break;
            }

            await this.#idle();
        }

        this.#context.logger.info('[audio]', `Buffered stream played out after ${this.#packetsSent} packets`);
        await this.#expectOk(this.#control.teardownStreams(this.#path, [{streamID: this.#streamId, type: BUFFERED_STREAM_TYPE}]), 'TEARDOWN of the stream');
        await this.#control.teardown(this.#path);
    }

    /** Has the receiver hold its play position, with SETRATEANCHORTIME at rate 0. */
    pause(): Promise<void> {
        return this.#enqueue(async () => {
            if (!this.#anchor) {
                return;
            }

            // SETRATE takes a whole media time; the play position runs between two samples.
            this.#pausedMedia = Math.floor(this.#playhead());
            this.#anchor = undefined;
            this.#pendingStart = undefined;

            await this.#expectOk(this.#control.setRateAnchorTime(this.#path, {rate: 0}), 'SETRATEANCHORTIME');
        });
    }

    /** Starts the receiver again where it held, with SETRATE at rate 1. */
    resume(): Promise<void> {
        return this.#enqueue(async () => {
            if (this.#anchor || this.#pendingStart !== undefined) {
                return;
            }

            await this.#start(this.#pausedMedia);
        });
    }

    /**
     * Moves playback to `seconds` in the source: rate 0, FLUSHBUFFERED of everything sent so far,
     * then the source from the new position under the next sequence number, and rate 1 again when
     * the stream was playing.
     */
    seek(source: AudioSourceSession, seconds: number): Promise<void> {
        return this.#enqueue(async () => {
            const wasPlaying = !!this.#anchor || this.#pendingStart !== undefined;

            if (this.#anchor) {
                this.#anchor = undefined;
                await this.#expectOk(this.#control.setRateAnchorTime(this.#path, {rate: 0}), 'SETRATEANCHORTIME');
            }

            await source.seek(seconds);

            await this.#expectOk(this.#control.flushBuffered(this.#path, {
                flushUntilSeq: this.#seqNext,
                flushUntilMediaTimeValue: this.#mediaNext,
                flushUntilMediaTimeScale: AUDIO_SAMPLE_RATE
            }), 'FLUSHBUFFERED');

            this.#endMedia = undefined;
            this.#pausedMedia = this.#mediaNext;
            this.#pendingStart = wasPlaying ? this.#mediaNext : undefined;
            this.#sourceBase = {media: this.#mediaNext, seconds};
        });
    }

    /** Closes the audio connection; the session goes separately. Safe to call more than once. */
    close(): void {
        this.#closed = true;
        this.#socket?.destroy();
        this.#socket = undefined;
        this.#wake?.();

        for (const operation of this.#operations.splice(0)) {
            void operation().catch(() => undefined);
        }
    }

    async #connect(): Promise<void> {
        const socket = createConnection({host: this.#address, port: this.#port, noDelay: true});

        socket.setKeepAlive(true, 10000);

        await new Promise<void>((resolve, reject) => {
            socket.once('connect', resolve);
            socket.once('error', reject);
        });

        this.#checkOpen('Audio setup cancelled.');
        this.#socket = socket;

        // A receiver sends nothing back on this connection; the Mac's capture shows only ACKs.
        socket.on('data', data => this.#context.logger.net('[audio]', `Buffered connection sent ${data.length} bytes back`));
        socket.on('error', error => this.#context.logger.error('[audio]', 'Buffered connection error', error));
        socket.on('close', () => {
            if (!this.#closed) {
                this.#context.logger.warn('[audio]', 'The receiver closed the buffered connection.');
                this.#closed = true;
                this.#wake?.();
            }
        });

        this.#context.logger.net('[audio]', `Buffered connection open to port ${this.#port}`);
    }

    /** Runs an operation between two packets of the send loop, so it never interleaves with a write. */
    #enqueue(operation: () => Promise<void>): Promise<void> {
        if (this.#closed) {
            return Promise.reject(new ConnectionClosedError('The buffered stream has ended.'));
        }

        return new Promise((resolve, reject) => {
            this.#operations.push(async () => {
                if (this.#closed) {
                    reject(new ConnectionClosedError('The buffered stream has ended.'));

                    return;
                }

                // A refused pause or seek fails for its caller; the stream itself goes on.
                try {
                    await operation();
                    resolve();
                } catch (err) {
                    reject(err);
                }
            });

            this.#wake?.();
        });
    }

    async #expectOk(request: Promise<Response>, name: string): Promise<Response> {
        const response = await request;

        if (response.status !== 200) {
            throw new PlaybackError(`${name} failed: ${response.status} ${response.statusText}`);
        }

        return response;
    }

    #checkOpen(message: string): void {
        if (this.#closed) {
            throw new ConnectionClosedError(message);
        }
    }

    #idle(): Promise<void> {
        return new Promise(resolve => {
            let timer: NodeJS.Timeout;

            const done = (): void => {
                clearTimeout(timer);
                this.#wake = undefined;
                resolve();
            };

            timer = setTimeout(done, IDLE_INTERVAL);
            this.#wake = done;
        });
    }

    /** The media time the receiver renders now; while it holds, the held one. */
    #playhead(): number {
        if (!this.#anchor) {
            return this.#pausedMedia;
        }

        return this.#anchor.media + Math.max(0, performance.now() - this.#anchor.localMs) * AUDIO_SAMPLE_RATE / 1000;
    }

    /** Reads one packet from the source and sends it; false once the source ran out. */
    async #sendPacket(source: AudioSourceSession): Promise<boolean> {
        let pcm = await source.readFrames(AUDIO_FRAMES_PER_PACKET);

        if (!pcm || pcm.length === 0) {
            return false;
        }

        if (pcm.length < PACKET_SIZE) {
            const padded = Buffer.alloc(PACKET_SIZE);

            pcm.copy(padded);
            pcm = padded;
        }

        const frame = this.#encodeFrame(this.#format.encode(pcm));

        this.#mediaNext += AUDIO_FRAMES_PER_PACKET;
        this.#seqNext = (this.#seqNext + 1) & 0xFFFFFF;
        this.#packetsSent++;
        this.#totalBytesSent += frame.length;

        await this.#write(frame);

        return true;
    }

    #encodeFrame(payload: Buffer): Buffer {
        const header = Buffer.alloc(HEADER_LENGTH);

        header.writeUInt32BE(HEADER_LENGTH + this.#extensions.length + payload.length + TRAILER_LENGTH, 0);
        header.writeBigInt64BE(BigInt(this.#mediaNext), 4);
        header.writeUInt32BE(AUDIO_SAMPLE_RATE, 12);
        header.writeUIntBE(this.#seqNext, 16, 3);

        // The 64-bit nonce of the cipher, as the 12-byte nonce of IETF ChaCha20: four zero bytes first.
        const nonce = Buffer.alloc(12);

        nonce.writeBigUInt64LE(this.#counter++, 4);

        const {ciphertext, authTag} = ChaCha20.encrypt(this.#key, nonce, header.subarray(4, 16), Buffer.concat([this.#extensions, payload]));

        return Buffer.concat([header, ciphertext, authTag, nonce.subarray(4)]);
    }

    async #write(frame: Buffer): Promise<void> {
        const socket = this.#socket;

        if (!socket || this.#closed) {
            throw new ConnectionClosedError('The buffered connection closed.');
        }

        if (socket.write(frame)) {
            return;
        }

        await new Promise<void>((resolve, reject) => {
            const cleanup = (): void => {
                socket.off('drain', drained);
                socket.off('close', closed);
            };

            const drained = (): void => {
                cleanup();
                resolve();
            };

            const closed = (): void => {
                cleanup();
                reject(new ConnectionClosedError('The buffered connection closed.'));
            };

            socket.on('drain', drained);
            socket.on('close', closed);
        });
    }

    /**
     * SETRATE at rate 1 from media time `media`. The receiver answers with the network time on its
     * PTP clock at which that media time renders; the stream follows that clock through its PTP
     * timeline to know the play position. It waits until the timeline follows the receiver's
     * clock, as a realtime stream does before its anchor, so the answer can be read.
     */
    async #start(media: number): Promise<void> {
        this.#pendingStart = undefined;

        await this.#ptp.settled();
        this.#checkOpen('Audio stream cancelled.');

        const response = await this.#expectOk(this.#control.setRate(this.#path, {
            rate: 1,
            mediaTimeValue: media,
            mediaTimeScale: AUDIO_SAMPLE_RATE
        }), 'SETRATE');

        const body = Plist.parse(await response.arrayBuffer()) as Record<string, any>;

        if (Number(body?.status ?? 0) !== 0) {
            throw new PlaybackError(`SETRATE was refused with status ${body.status}.`);
        }

        this.#anchor = {media: Number(body?.mediaTimeValue ?? media) * AUDIO_SAMPLE_RATE / Number(body?.mediaTimeScale ?? AUDIO_SAMPLE_RATE), localMs: this.#renderStart(body)};
        this.#context.logger.info('[audio]', `Buffered stream starts at media time ${this.#anchor.media}, in ${Math.round(this.#anchor.localMs - performance.now())} ms`);
    }

    /** When the anchor of a SETRATE answer renders, in `performance.now()` milliseconds; now when the clock is not ours to read. */
    #renderStart(body: Record<string, any>): number {
        const now = performance.now();

        if (body?.networkTimeSecs == null || body?.networkTimeFrac == null) {
            return now;
        }

        const timeline = this.#ptp.timeline;
        const timelineId = BigInt.asUintN(64, BigInt(body.networkTimeTimelineID ?? 0));
        const followed = timeline.grandmasterIdentity.readBigUInt64BE(0);

        if (!timeline.isReady) {
            this.#context.logger.warn('[audio]', `The anchor is on clock ${timelineId.toString(16)}, but the PTP timeline has no offset yet; counting from now.`);

            return now;
        }

        if (timelineId !== followed) {
            this.#context.logger.warn('[audio]', `The anchor is on clock ${timelineId.toString(16)}, while this sender follows ${followed.toString(16)}; counting from now.`);

            return now;
        }

        const networkNs = BigInt(body.networkTimeSecs) * 1_000_000_000n + fractionToNs(body.networkTimeFrac);
        const untilMs = Number(networkNs - timeline.toNetworkTime(ptpNowNs())) / 1e6;

        if (Math.abs(untilMs) > 10000) {
            this.#context.logger.warn('[audio]', `The anchor is ${Math.round(untilMs)} ms away; counting from now.`);

            return now;
        }

        return now + untilMs;
    }
}
