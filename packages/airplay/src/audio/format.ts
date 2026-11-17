import { PlaybackError } from '@apple-protocols/core';
import { AirPlayFeatureFlags, hasFeatureFlag } from '../airplayFeatures';
import { encodeAlacFrame } from './alac';
import { AudioFormat, CompressionType } from './stream';

/** The format an audio stream announces in SETUP and sends its packets in. */
export type AudioStreamFormat = {
    /** For logs, such as `PCM 44100/16/2`. */
    readonly name: string;

    /** SETUP `ct`. */
    readonly compressionType: number;

    /** SETUP `audioFormat`. */
    readonly audioFormat: number;

    /** Bits per sample on the wire; the source is always 16-bit. */
    readonly bitDepth: 16 | 24;

    /** Turns one packet of source PCM into the RTP payload. */
    encode(pcm: Buffer): Buffer;
};

export const PCM: AudioStreamFormat = {
    name: 'PCM 44100/16/2',
    compressionType: CompressionType.PCM,
    audioFormat: AudioFormat.PCM_44100_16_2,
    bitDepth: 16,
    encode: (pcm) => pcm
};

export const ALAC: AudioStreamFormat = {
    name: 'ALAC 44100/16/2',
    compressionType: CompressionType.ALAC,
    audioFormat: AudioFormat.ALAC_44100_16_2,
    bitDepth: 16,
    encode: (pcm) => encodeAlacFrame(pcm, 16)
};

/** ALAC with the 16-bit source widened to 24 bits; Apple receivers take only this for a buffered stream. */
export const ALAC_24: AudioStreamFormat = {
    name: 'ALAC 44100/24/2',
    compressionType: CompressionType.ALAC,
    audioFormat: AudioFormat.ALAC_44100_24_2,
    bitDepth: 24,
    encode: (pcm) => encodeAlacFrame(pcm, 24)
};

/** The `audioFormat` a receiver takes when it sets one of the four format bits in its features. */
const FEATURE_FORMATS: readonly (readonly [bigint, number])[] = [
    [AirPlayFeatureFlags.AudioFormats0, AudioFormat.PCM_44100_16_2],
    [AirPlayFeatureFlags.AudioFormats1, AudioFormat.ALAC_44100_16_2],
    [AirPlayFeatureFlags.AudioFormats2, AudioFormat.AAC_LC_44100_2],
    [AirPlayFeatureFlags.AudioFormats3, AudioFormat.AAC_ELD_44100_2]
];

/**
 * Picks the format of the realtime audio stream (type 96) from the receiver's `/info` and
 * features: PCM when the receiver takes it, ALAC otherwise, and PCM when neither names a format.
 *
 * @throws {PlaybackError} When the receiver names formats, but neither of the two.
 */
export function selectAudioFormat(info: Record<string, any>, features: bigint = 0n): AudioStreamFormat {
    const advertised = advertisedFormats(info, features);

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
 * The bit indices of `audioFormat` the receiver takes for a stream type, realtime (`audioStream`)
 * when omitted, buffered (`bufferStream`) otherwise, or null when nothing says. The first source
 * that names a format decides:
 *
 * 1. `supportedFormats[streamType]`, the mask a sender reads for this stream type;
 * 2. `supportedAudioFormatsExtended[streamType]`, a list of indices that receivers of other brands
 *    send instead;
 * 3. `supportedAudioFormats`, an older mask for both stream types;
 * 4. the format bits of `features`, the way a sender fills in a missing `supportedFormats`.
 */
export function advertisedFormats(info: Record<string, any>, features: bigint = 0n, streamType: 'audioStream' | 'bufferStream' = 'audioStream'): number[] | null {
    const mask = toMask(info.supportedFormats?.[streamType]);

    if (mask !== 0n) {
        return maskIndices(mask);
    }

    const extended = info.supportedAudioFormatsExtended?.[streamType];

    if (Array.isArray(extended) && extended.length > 0) {
        return extended.map(Number).filter(Number.isInteger);
    }

    const legacyMask = toMask(info.supportedAudioFormats);

    if (legacyMask !== 0n) {
        return maskIndices(legacyMask);
    }

    let featureMask = 0n;

    for (const [flag, format] of FEATURE_FORMATS) {
        if (hasFeatureFlag(features, flag)) {
            featureMask |= BigInt(format);
        }
    }

    return featureMask === 0n ? null : maskIndices(featureMask);
}

/** A mask from a plist value; a 64-bit mask can arrive as a negative bigint. Zero when it is not a number. */
function toMask(value: unknown): bigint {
    if (typeof value === 'bigint') {
        return BigInt.asUintN(64, value);
    }

    if (typeof value === 'number' && Number.isInteger(value)) {
        return BigInt.asUintN(64, BigInt(value));
    }

    return 0n;
}

function maskIndices(mask: bigint): number[] {
    const indices: number[] = [];

    for (let index = 0; index < 64; index++) {
        if ((mask >> BigInt(index)) & 1n) {
            indices.push(index);
        }
    }

    return indices;
}

export function bitIndex(audioFormat: number): number {
    return Math.log2(audioFormat);
}

export function formatName(index: number): string {
    const entry = Object.entries(AudioFormat).find(([, value]) => bitIndex(value) === index);

    return entry?.[0] ?? `format ${index}`;
}
