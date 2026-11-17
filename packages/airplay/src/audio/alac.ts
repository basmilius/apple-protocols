import { AUDIO_CHANNELS, AUDIO_FRAMES_PER_PACKET, AUDIO_SAMPLE_RATE } from '../const';

/** Sample width of an ALAC stream: the 16-bit source as it is, or widened to 24 bits. */
export type AlacBitDepth = 16 | 24;

/** Bytes per stereo frame of the 16-bit PCM source. */
const FRAME_SIZE = 4;

/** Element tag of a channel pair. */
const ID_CPE = 1;

/** Element tag that ends a frame. */
const ID_END = 7;

/**
 * Wraps stereo 16-bit big-endian PCM in one uncompressed (escape) ALAC frame of `bitDepth` bits
 * per sample. At 24 bits every sample goes in shifted left by 8, so the audio stays bit for bit
 * the same. The frame holds up to {@link AUDIO_FRAMES_PER_PACKET} frames; a shorter block carries
 * its frame count in the header.
 *
 * Layout, most significant bit first: element tag (3), instance tag (4), unused (12), partial frame
 * flag (1), shifted bytes (2), escape flag (1), the frame count (32) for a partial frame only, then
 * the samples left and right per frame (`bitDepth` each), the end tag (3) and zero bits up to a
 * byte. The bit depth itself is not in the frame; the decoder takes it from the magic cookie.
 */
export function encodeAlacFrame(pcm: Buffer, bitDepth: AlacBitDepth = 16): Buffer {
    const frameCount = Math.floor(pcm.length / FRAME_SIZE);
    const samples = bitDepth === 24 ? widenTo24(pcm, frameCount * 2) : pcm;
    const sampleBytes = frameCount * 2 * bitDepth / 8;
    const partial = frameCount !== AUDIO_FRAMES_PER_PACKET;
    const bitCount = 23 + (partial ? 32 : 0) + sampleBytes * 8 + 3;
    const frame = Buffer.alloc(Math.ceil(bitCount / 8));
    let position = 0;

    const writeBits = (value: number, width: number): void => {
        for (let bit = width - 1; bit >= 0; bit--) {
            if ((value >>> bit) & 1) {
                frame[position >> 3] |= 0x80 >> (position & 7);
            }

            position++;
        }
    };

    writeBits(ID_CPE, 3);
    writeBits(0, 4);
    writeBits(0, 12);
    writeBits(partial ? 0b1001 : 0b0001, 4);

    if (partial) {
        writeBits(frameCount, 32);
    }

    // The bitstream writes each sample most significant bit first, which is the byte order of the
    // big-endian samples. The samples therefore go in as bytes, shifted by the header.
    const shift = position & 7;
    let index = position >> 3;

    for (let i = 0; i < sampleBytes; i++) {
        frame[index] |= samples[i] >> shift;
        frame[index + 1] = (samples[i] << (8 - shift)) & 0xFF;
        index++;
    }

    position += sampleBytes * 8;

    writeBits(ID_END, 3);

    return frame;
}

/**
 * The 24-byte ALACSpecificConfig, the `magicCookie` of a buffered stream: frames per packet (32),
 * compatible version (8), bit depth (8), the Rice parameters pb, mb and kb (8 each, the standard
 * 40, 10 and 14), channels (8), maximum run (16, 255), maximum frame bytes (32) and average bit
 * rate (32), both 0 for unknown, and the sample rate (32), all big-endian.
 */
export function alacMagicCookie(bitDepth: AlacBitDepth): Buffer {
    const cookie = Buffer.alloc(24);

    cookie.writeUInt32BE(AUDIO_FRAMES_PER_PACKET, 0);
    cookie.writeUInt8(0, 4);
    cookie.writeUInt8(bitDepth, 5);
    cookie.writeUInt8(40, 6);
    cookie.writeUInt8(10, 7);
    cookie.writeUInt8(14, 8);
    cookie.writeUInt8(AUDIO_CHANNELS, 9);
    cookie.writeUInt16BE(255, 10);
    cookie.writeUInt32BE(0, 12);
    cookie.writeUInt32BE(0, 16);
    cookie.writeUInt32BE(AUDIO_SAMPLE_RATE, 20);

    return cookie;
}

/** 16-bit big-endian samples as 24-bit big-endian ones: the two source bytes, then a zero byte. */
function widenTo24(pcm: Buffer, sampleCount: number): Buffer {
    const wide = Buffer.alloc(sampleCount * 3);

    for (let i = 0; i < sampleCount; i++) {
        wide[i * 3] = pcm[i * 2];
        wide[i * 3 + 1] = pcm[i * 2 + 1];
    }

    return wide;
}
