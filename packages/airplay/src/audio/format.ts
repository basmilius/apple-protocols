import { PlaybackError } from '@apple-protocols/core';
import { encodeAlacFrame } from './alac';
import { AudioFormat, CompressionType } from './stream';

/** The format a realtime audio stream announces in SETUP and sends its packets in. */
export type AudioStreamFormat = {
    /** For logs, such as `PCM 44100/16/2`. */
    readonly name: string;

    /** SETUP `ct`. */
    readonly compressionType: number;

    /** SETUP `audioFormat`. */
    readonly audioFormat: number;

    /** Turns one packet of source PCM into the RTP payload. */
    encode(pcm: Buffer): Buffer;
};

export const PCM: AudioStreamFormat = {
    name: 'PCM 44100/16/2',
    compressionType: CompressionType.PCM,
    audioFormat: AudioFormat.PCM_44100_16_2,
    encode: (pcm) => pcm
};

export const ALAC: AudioStreamFormat = {
    name: 'ALAC 44100/16/2',
    compressionType: CompressionType.ALAC,
    audioFormat: AudioFormat.ALAC_44100_16_2,
    encode: encodeAlacFrame
};

/**
 * Picks the format of the realtime audio stream from the receiver's `/info`: PCM when the receiver
 * takes it, ALAC otherwise, and PCM when `/info` names no formats.
 *
 * @throws {PlaybackError} When the receiver names formats, but neither of the two.
 */
export function selectAudioFormat(info: Record<string, any>): AudioStreamFormat {
    const advertised = advertisedFormats(info);

    if (advertised === null || advertised.includes(bitIndex(PCM.audioFormat))) {
        return PCM;
    }

    if (advertised.includes(bitIndex(ALAC.audioFormat))) {
        return ALAC;
    }

    const names = advertised.map(formatName).join(', ');

    throw new PlaybackError(`The receiver takes these audio stream formats: ${names}. Audio streams send PCM or ALAC at 44100 Hz, 16-bit stereo.`);
}

/**
 * The bit indices of `audioFormat` the receiver takes for a realtime audio stream, or null when
 * `/info` does not say. The extended list holds the indices themselves, the older field a mask.
 */
export function advertisedFormats(info: Record<string, any>): number[] | null {
    const extended = info.supportedAudioFormatsExtended?.audioStream;

    if (Array.isArray(extended) && extended.length > 0) {
        return extended.map(Number).filter(Number.isInteger);
    }

    const mask = info.supportedAudioFormats;

    if ((typeof mask !== 'number' && typeof mask !== 'bigint') || BigInt(mask) === 0n) {
        return null;
    }

    const indices: number[] = [];

    for (let index = 0; index < 64; index++) {
        if ((BigInt(mask) >> BigInt(index)) & 1n) {
            indices.push(index);
        }
    }

    return indices;
}

function bitIndex(audioFormat: number): number {
    return Math.log2(audioFormat);
}

function formatName(index: number): string {
    const entry = Object.entries(AudioFormat).find(([, value]) => bitIndex(value) === index);

    return entry?.[0] ?? `format ${index}`;
}
