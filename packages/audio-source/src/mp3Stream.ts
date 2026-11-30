import type { AudioSource } from '@apple-protocols/airplay';
import { PlaybackError } from '@apple-protocols/core';
import type { MPEGDecoder } from 'mpg123-decoder';
import { AUDIO_BYTES_PER_CHANNEL, AUDIO_CHANNELS, AUDIO_SAMPLE_RATE } from './const';
import { isMp3 } from './decoder';
import { fetchAudio, type FetchOptions } from './fetchAudio';

const FRAME_SIZE = AUDIO_CHANNELS * AUDIO_BYTES_PER_CHANNEL;

/** Compressed bytes per decode call: about half a second of audio at 128 kbit/s. */
const INPUT_CHUNK_BYTES = 8 * 1024;

/** Bitrates in kbit/s per bitrate index: MPEG-1 layers I, II and III, then MPEG-2/2.5 layer I and layers II/III. */
const BITRATES: readonly (readonly number[])[] = [
    [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448],
    [0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384],
    [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
    [0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256],
    [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160]
];

/** Sample rates in Hz per sample rate index, for MPEG-1; MPEG-2 halves them and MPEG-2.5 quarters them. */
const SAMPLE_RATES: readonly number[] = [44100, 48000, 32000];

/**
 * MP3 that is decoded while it plays. Keeps the compressed data and about one decoded chunk in memory,
 * where {@link Mp3Source} holds the whole track as PCM: 10 MB per minute of audio, plus the decoder's working copies.
 */
export class Mp3StreamSource implements AudioSource {
    /** The length of the audio in seconds, summed from the MPEG frame headers. */
    readonly duration: number;

    /** The compressed MP3 data. */
    readonly #data: Buffer;

    /** Decoded PCM that is not read yet. */
    readonly #chunks: Buffer[] = [];

    #decoder?: MPEGDecoder;
    #starting?: Promise<void>;

    /** The position in the compressed data. */
    #inputOffset: number = 0;

    /** The position in the first PCM chunk. */
    #chunkOffset: number = 0;

    /** Bytes of PCM in {@link #chunks} that are not read yet. */
    #buffered: number = 0;

    /** The source frames before the current decode call, the output frames so far and the last source frame; for resampling across calls. */
    #sourceFrames: number = 0;
    #outputFrames: number = 0;
    #lastLeft: number = 0;
    #lastRight: number = 0;
    #sourceRate: number = AUDIO_SAMPLE_RATE;

    private constructor(data: Buffer, duration: number) {
        this.#data = data;
        this.duration = duration;
    }

    /** @throws {PlaybackError} When the data is not MP3 or holds no MPEG audio frame. */
    static async fromBuffer(data: Buffer): Promise<Mp3StreamSource> {
        if (!isMp3(data)) {
            throw new PlaybackError('Invalid MP3 file');
        }

        const duration = mp3Duration(data);

        if (duration <= 0) {
            throw new PlaybackError('MP3 file holds no audio frames');
        }

        return new Mp3StreamSource(data, duration);
    }

    /** Downloads an MP3; the decoding happens while it plays. */
    static async fromUrl(url: string, options: FetchOptions = {}): Promise<Mp3StreamSource> {
        return Mp3StreamSource.fromBuffer(await fetchAudio(url, options));
    }

    /** Loads the decoder. {@link readFrames} does this as well, so calling it is optional. */
    start(): Promise<void> {
        return this.#starting ??= (async () => {
            try {
                const {MPEGDecoder} = await import('mpg123-decoder');
                const decoder = new MPEGDecoder();
                await decoder.ready;
                this.#decoder = decoder;
            } catch (err) {
                this.#starting = undefined;

                throw new PlaybackError(`Cannot load the MP3 decoder: ${err instanceof Error ? err.message : String(err)}`);
            }
        })();
    }

    /** Reads up to `count` frames and decodes as much MP3 as that takes; null at the end of the audio. */
    async readFrames(count: number): Promise<Buffer | null> {
        if (!Number.isSafeInteger(count) || count <= 0) {
            throw new RangeError('Frame count must be a positive integer.');
        }

        await this.start();

        const bytes = count * FRAME_SIZE;

        while (this.#buffered < bytes && this.#inputOffset < this.#data.length) {
            this.#decodeNext();
        }

        const size = Math.min(bytes, this.#buffered);

        return size === 0 ? null : this.#take(size);
    }

    /** Reads from the start again. */
    async reset(): Promise<void> {
        const starting = this.#starting;

        this.#rewind();

        if (starting) {
            await starting.catch(() => {});
            await this.#decoder?.reset();
        }
    }

    /** Frees the decoder; the next read decodes from the start. */
    async stop(): Promise<void> {
        const starting = this.#starting;

        this.#starting = undefined;
        this.#rewind();

        await starting?.catch(() => {});

        this.#decoder?.free();
        this.#decoder = undefined;
    }

    /** Decodes the next piece of compressed data and queues its PCM. */
    #decodeNext(): void {
        const end = Math.min(this.#inputOffset + INPUT_CHUNK_BYTES, this.#data.length);
        const input = this.#data.subarray(this.#inputOffset, end);
        const last = end === this.#data.length;

        this.#inputOffset = end;

        let decoded: {channelData: Float32Array[]; samplesDecoded: number; sampleRate: number};

        try {
            decoded = this.#decoder!.decode(input);
        } catch (err) {
            throw new PlaybackError(`MP3 decode failed: ${err instanceof Error ? err.message : String(err)}`);
        }

        const pcm = this.#convert(decoded.channelData, decoded.samplesDecoded, decoded.sampleRate, last);

        if (pcm.length > 0) {
            this.#chunks.push(pcm);
            this.#buffered += pcm.length;
        }
    }

    /**
     * Converts decoded float samples to signed 16-bit big-endian stereo PCM at 44100 Hz. Mono is copied to both
     * channels. Other sample rates are resampled with linear interpolation that continues across calls.
     *
     * @param last - True for the final call, which also writes the frames that waited for a next source frame.
     */
    #convert(channelData: Float32Array[], frames: number, sampleRate: number, last: boolean): Buffer {
        if (frames > 0 && (!Number.isFinite(sampleRate) || sampleRate <= 0 || channelData.length < 1)) {
            throw new PlaybackError('MP3 decoder returned an invalid format.');
        }

        if (frames > 0) {
            this.#sourceRate = sampleRate;
        }

        const left = channelData[0];
        const right = channelData[Math.min(1, channelData.length - 1)];

        if (this.#sourceRate === AUDIO_SAMPLE_RATE) {
            const output = Buffer.allocUnsafe(frames * FRAME_SIZE);

            for (let i = 0; i < frames; i++) {
                output.writeInt16BE(toInt16(left[i]), i * FRAME_SIZE);
                output.writeInt16BE(toInt16(right[i]), i * FRAME_SIZE + AUDIO_BYTES_PER_CHANNEL);
            }

            return output;
        }

        const ratio = this.#sourceRate / AUDIO_SAMPLE_RATE;
        const base = this.#sourceFrames;
        const total = base + frames;
        const output = Buffer.allocUnsafe((Math.ceil(frames / ratio) + 2) * FRAME_SIZE);
        let written = 0;

        const sample = (channel: Float32Array, previous: number, index: number): number => index < base ? previous : toInt16(channel[index - base]);

        for (;;) {
            const position = this.#outputFrames * ratio;
            const index = Math.floor(position);

            // The frame after `index` arrives with the next call, unless this is the last one.
            if (index >= total || (index + 1 >= total && !last)) {
                break;
            }

            const fraction = position - index;
            const next = Math.min(index + 1, total - 1);
            const leftSample = sample(left, this.#lastLeft, index);
            const rightSample = sample(right, this.#lastRight, index);

            output.writeInt16BE(clamp(Math.round(leftSample + (sample(left, this.#lastLeft, next) - leftSample) * fraction)), written);
            output.writeInt16BE(clamp(Math.round(rightSample + (sample(right, this.#lastRight, next) - rightSample) * fraction)), written + AUDIO_BYTES_PER_CHANNEL);

            written += FRAME_SIZE;
            this.#outputFrames++;
        }

        if (frames > 0) {
            this.#lastLeft = toInt16(left[frames - 1]);
            this.#lastRight = toInt16(right[frames - 1]);
            this.#sourceFrames = total;
        }

        return output.subarray(0, written);
    }

    /** Copies `bytes` out of the queued PCM. */
    #take(bytes: number): Buffer {
        const output = Buffer.allocUnsafe(bytes);
        let written = 0;

        while (written < bytes) {
            const chunk = this.#chunks[0];
            const size = Math.min(bytes - written, chunk.length - this.#chunkOffset);

            chunk.copy(output, written, this.#chunkOffset, this.#chunkOffset + size);
            this.#chunkOffset += size;
            written += size;

            if (this.#chunkOffset === chunk.length) {
                this.#chunks.shift();
                this.#chunkOffset = 0;
            }
        }

        this.#buffered -= bytes;

        return output;
    }

    #rewind(): void {
        this.#chunks.length = 0;
        this.#chunkOffset = 0;
        this.#buffered = 0;
        this.#inputOffset = 0;
        this.#sourceFrames = 0;
        this.#outputFrames = 0;
        this.#lastLeft = 0;
        this.#lastRight = 0;
    }
}

function clamp(sample: number): number {
    return Math.max(-32768, Math.min(32767, sample));
}

function toInt16(sample: number): number {
    return clamp(Math.round(sample * 32767));
}

/**
 * Sums the length of the MPEG audio frames, so it is right for variable bitrates as well.
 *
 * @returns The length in seconds; 0 when the data holds no frame.
 */
function mp3Duration(data: Buffer): number {
    let offset = 0;

    // An ID3v2 tag has a 10-byte header with its size as four 7-bit bytes.
    if (data.length > 10 && data[0] === 0x49 && data[1] === 0x44 && data[2] === 0x33) {
        offset = 10 + ((data[6] & 0x7F) << 21 | (data[7] & 0x7F) << 14 | (data[8] & 0x7F) << 7 | (data[9] & 0x7F));
    }

    let seconds = 0;

    while (offset + 4 <= data.length) {
        const frame = parseFrameHeader(data, offset);

        if (!frame) {
            offset++;
            continue;
        }

        seconds += frame.samples / frame.sampleRate;
        offset += frame.length;
    }

    return seconds;
}

/** Reads the MPEG audio frame header at `offset`; null when there is none. */
function parseFrameHeader(data: Buffer, offset: number): {length: number; samples: number; sampleRate: number} | null {
    if (data[offset] !== 0xFF || (data[offset + 1] & 0xE0) !== 0xE0) {
        return null;
    }

    const version = (data[offset + 1] >> 3) & 0x03; // 0 = MPEG-2.5, 2 = MPEG-2, 3 = MPEG-1
    const layer = (data[offset + 1] >> 1) & 0x03; // 1 = layer III, 2 = layer II, 3 = layer I
    const bitrateIndex = data[offset + 2] >> 4;
    const sampleRateIndex = (data[offset + 2] >> 2) & 0x03;
    const padding = (data[offset + 2] >> 1) & 0x01;

    if (version === 1 || layer === 0 || bitrateIndex === 0 || bitrateIndex === 15 || sampleRateIndex === 3) {
        return null;
    }

    const mpeg1 = version === 3;
    const sampleRate = SAMPLE_RATES[sampleRateIndex] / (mpeg1 ? 1 : version === 2 ? 2 : 4);
    const bitrate = BITRATES[mpeg1 ? 3 - layer : layer === 3 ? 3 : 4][bitrateIndex] * 1000;

    if (layer === 3) {
        return {length: (Math.floor(12 * bitrate / sampleRate) + padding) * 4, samples: 384, sampleRate};
    }

    const samples = layer === 2 || mpeg1 ? 1152 : 576;

    return {length: Math.floor(samples / 8 * bitrate / sampleRate) + padding, samples, sampleRate};
}
