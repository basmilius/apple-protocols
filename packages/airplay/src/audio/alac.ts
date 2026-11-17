import { AUDIO_FRAMES_PER_PACKET } from '../const';

/** Bytes per stereo frame of 16-bit PCM. */
const FRAME_SIZE = 4;

/** Element tag of a channel pair. */
const ID_CPE = 1;

/** Element tag that ends a frame. */
const ID_END = 7;

/**
 * Wraps stereo 16-bit big-endian PCM in one uncompressed (escape) ALAC frame. The frame holds up to
 * {@link AUDIO_FRAMES_PER_PACKET} frames; a shorter block carries its frame count in the header.
 *
 * Layout, most significant bit first: element tag (3), instance tag (4), unused (12), partial frame
 * flag (1), shifted bytes (2), escape flag (1), the frame count (32) for a partial frame only, then
 * the samples left and right per frame (16 each), the end tag (3) and zero bits up to a byte.
 */
export function encodeAlacFrame(pcm: Buffer): Buffer {
    const frameCount = Math.floor(pcm.length / FRAME_SIZE);
    const partial = frameCount !== AUDIO_FRAMES_PER_PACKET;
    const bitCount = 23 + (partial ? 32 : 0) + frameCount * FRAME_SIZE * 8 + 3;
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
    // big-endian source. The samples therefore go in as the source bytes, shifted by the header.
    const shift = position & 7;
    let index = position >> 3;

    for (let i = 0; i < frameCount * FRAME_SIZE; i++) {
        frame[index] |= pcm[i] >> shift;
        frame[index + 1] = (pcm[i] << (8 - shift)) & 0xFF;
        index++;
    }

    position += frameCount * FRAME_SIZE * 8;

    writeBits(ID_END, 3);

    return frame;
}
