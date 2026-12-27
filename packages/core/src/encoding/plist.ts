/**
 * Binary plist parsing and serialization.
 * Apple's binary plist format is the body format of many Apple protocols.
 */
import { serialize as serializeBinary } from '@plist/binary.serialize';

type SerializeInput = Parameters<typeof serializeBinary>[0];

export type PlistValue =
    | null
    | string
    | number
    | bigint
    | boolean
    | ArrayBuffer
    | Date
    | PlistDictionary
    | PlistValue[];

export type PlistDictionary = { [key: string]: PlistValue };

const HEADER = 'bplist00';
const TRAILER_SIZE = 32;
const MAX_OBJECT_COUNT = 32768;
const MAX_DEPTH = 256;

/** Milliseconds between the Unix epoch and the Cocoa epoch (2001-01-01 GMT). */
const COCOA_EPOCH = 978307200000;

/**
 * The 16-byte integer that stands in for a negative `bigint` during serialization: these high 8
 * bytes, and the index of the value in the low 8.
 */
const PLACEHOLDER_HIGH = 0x7F3A9C51E6D2B804n;

const INT64_MIN = -(1n << 63n);

const UTF8 = new TextDecoder('utf-8');
const UTF16_BE = new TextDecoder('utf-16be');

/**
 * Parses a binary plist.
 *
 * Integers of 1, 2 and 4 bytes are unsigned; only 8-byte integers carry a sign. A signed
 * read turns 200 into -56 and 44100 into -21436. An 8-byte integer comes back as a `bigint`.
 *
 * @throws Error when the buffer is not a well-formed binary plist.
 */
export function parse(buffer: ArrayBuffer): PlistValue {
    const bytes = new Uint8Array(buffer);
    const view = new DataView(buffer);

    if (bytes.byteLength < HEADER.length + TRAILER_SIZE || UTF8.decode(bytes.subarray(0, HEADER.length)) !== HEADER) {
        throw new Error(`Invalid binary plist. Expected '${HEADER}' at offset 0.`);
    }

    const trailer = bytes.byteLength - TRAILER_SIZE;
    const offsetSize = view.getUint8(trailer + 6);
    const refSize = view.getUint8(trailer + 7);
    const objectCount = Number(view.getBigUint64(trailer + 8));
    const topObject = Number(view.getBigUint64(trailer + 16));
    const offsetTable = Number(view.getBigUint64(trailer + 24));

    if (objectCount > MAX_OBJECT_COUNT) {
        throw new Error('Binary plist has too many objects.');
    }

    const readUInt = (offset: number, size: number): number => {
        if (offset < 0 || offset + size > bytes.byteLength) {
            throw new Error('Binary plist points outside the buffer.');
        }

        let value = 0;

        for (let i = 0; i < size; i++) {
            value = value * 256 + bytes[offset + i];
        }

        return value;
    };

    /** Reads a count that is either the low nibble or, for 0xF, an integer object that follows. */
    const readCount = (offset: number, info: number): [count: number, start: number] => {
        if (info !== 0xF) {
            return [info, offset + 1];
        }

        const size = 1 << (view.getUint8(offset + 1) & 0x0F);

        return [readUInt(offset + 2, size), offset + 2 + size];
    };

    const readInteger = (offset: number, size: number): number | bigint => {
        if (size === 8) {
            return view.getBigInt64(offset, false);
        }

        if (size === 16) {
            return view.getBigUint64(offset + 8, false);
        }

        return readUInt(offset, size);
    };

    const readReal = (offset: number, size: number): number => {
        if (size === 4) {
            return view.getFloat32(offset, false);
        }

        if (size === 8) {
            return view.getFloat64(offset, false);
        }

        throw new Error(`Invalid real length: ${size}`);
    };

    const readObject = (index: number, depth: number): PlistValue => {
        if (index >= objectCount || depth > MAX_DEPTH) {
            throw new Error('Binary plist has an invalid object reference.');
        }

        const offset = readUInt(offsetTable + index * offsetSize, offsetSize);
        const marker = readUInt(offset, 1);
        const type = marker >> 4;
        const info = marker & 0x0F;

        switch (type) {
            case 0x0:
                if (info === 0x8 || info === 0x9) {
                    return info === 0x9;
                }

                if (info === 0x0 || info === 0xF) {
                    return null;
                }

                throw new Error(`Unhandled simple type 0x${info.toString(16)}`);

            case 0x1:
                return readInteger(offset + 1, 1 << info);

            case 0x2:
                return readReal(offset + 1, 1 << info);

            case 0x3:
                return new Date(COCOA_EPOCH + 1000 * view.getFloat64(offset + 1, false));

            case 0x4: {
                const [length, start] = readCount(offset, info);
                readUInt(start + length, 0);

                return buffer.slice(start, start + length);
            }

            case 0x5: {
                const [length, start] = readCount(offset, info);
                readUInt(start + length, 0);

                return UTF8.decode(bytes.subarray(start, start + length));
            }

            case 0x6: {
                const [length, start] = readCount(offset, info);
                readUInt(start + length * 2, 0);

                return UTF16_BE.decode(bytes.subarray(start, start + length * 2));
            }

            case 0x8:
                return {CF$UID: readUInt(offset + 1, info + 1)};

            case 0xA: {
                const [length, start] = readCount(offset, info);
                const items: PlistValue[] = [];

                for (let i = 0; i < length; i++) {
                    items.push(readObject(readUInt(start + i * refSize, refSize), depth + 1));
                }

                return items;
            }

            case 0xD: {
                const [length, start] = readCount(offset, info);
                const dictionary: PlistDictionary = {};

                for (let i = 0; i < length; i++) {
                    const key = readObject(readUInt(start + i * refSize, refSize), depth + 1);

                    if (typeof key !== 'string') {
                        throw new Error('Invalid key type.');
                    }

                    if (key === '__proto__') {
                        throw new Error('Attempted prototype pollution');
                    }

                    dictionary[key] = readObject(readUInt(start + (length + i) * refSize, refSize), depth + 1);
                }

                return dictionary;
            }

            default:
                throw new Error(`Unhandled type 0x${type.toString(16)}`);
        }
    };

    return readObject(topObject, 0);
}

/**
 * Serializes a value to a binary plist. A negative `bigint` goes out as a signed 8-byte integer,
 * the form {@link parse} reads it from, so a 64-bit id a receiver sent goes back unchanged. A
 * `bigint` from 2^63 goes out as 16 bytes.
 *
 * @throws {RangeError} When a `bigint` is below -2^63.
 */
export function serialize(value: SerializeInput): ArrayBufferLike {
    const negatives: bigint[] = [];
    const data = serializeBinary(withPlaceholders(value, negatives) as SerializeInput);

    return negatives.length === 0 ? data : withSignedIntegers(new Uint8Array(data), negatives);
}

/** Replaces every negative `bigint` with a placeholder the serializer writes as 16 bytes. */
function withPlaceholders(value: unknown, negatives: bigint[]): unknown {
    if (typeof value === 'bigint') {
        if (value >= 0n) {
            return value;
        }

        if (value < INT64_MIN) {
            throw new RangeError('A plist integer is at least -2^63.');
        }

        negatives.push(value);

        return (PLACEHOLDER_HIGH << 64n) | BigInt(negatives.length - 1);
    }

    if (Array.isArray(value)) {
        return value.map(entry => withPlaceholders(entry, negatives));
    }

    if (value !== null && typeof value === 'object' && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)) {
        return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, withPlaceholders(entry, negatives)]));
    }

    return value;
}

/**
 * Rewrites every placeholder object as the signed 8-byte integer it stands for, then moves the
 * objects after it and rebuilds the offset table and the trailer.
 */
function withSignedIntegers(bytes: Uint8Array, negatives: readonly bigint[]): ArrayBuffer {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const trailer = bytes.byteLength - TRAILER_SIZE;
    const offsetSize = bytes[trailer + 6];
    const objectCount = Number(view.getBigUint64(trailer + 8));
    const offsetTable = Number(view.getBigUint64(trailer + 24));

    const offsetOf = (index: number): number => {
        let offset = 0;

        for (let i = 0; i < offsetSize; i++) {
            offset = offset * 256 + bytes[offsetTable + index * offsetSize + i];
        }

        return offset;
    };

    // The serializer writes the objects in the order of their index, one after the other.
    const objects: Uint8Array[] = [];

    for (let index = 0; index < objectCount; index++) {
        const object = bytes.subarray(offsetOf(index), index + 1 < objectCount ? offsetOf(index + 1) : offsetTable);
        const objectView = new DataView(object.buffer, object.byteOffset, object.byteLength);

        if (object.byteLength !== 17 || object[0] !== 0x14 || objectView.getBigUint64(1) !== PLACEHOLDER_HIGH) {
            objects.push(object);

            continue;
        }

        const integer = new Uint8Array(9);

        integer[0] = 0x13;
        new DataView(integer.buffer).setBigInt64(1, negatives[Number(objectView.getBigUint64(9))]);
        objects.push(integer);
    }

    const offsets: number[] = [];
    let position = HEADER.length;

    for (const object of objects) {
        offsets.push(position);
        position += object.byteLength;
    }

    const newOffsetSize = position < 0x100 ? 1 : position < 0x10000 ? 2 : 4;
    const output = new Uint8Array(position + objectCount * newOffsetSize + TRAILER_SIZE);
    const outputView = new DataView(output.buffer);

    output.set(bytes.subarray(0, HEADER.length));
    objects.forEach((object, index) => output.set(object, offsets[index]));

    offsets.forEach((offset, index) => {
        for (let i = 0; i < newOffsetSize; i++) {
            output[position + index * newOffsetSize + i] = (offset >>> (8 * (newOffsetSize - 1 - i))) & 0xFF;
        }
    });

    const newTrailer = position + objectCount * newOffsetSize;

    output.set(bytes.subarray(trailer), newTrailer);
    output[newTrailer + 6] = newOffsetSize;
    outputView.setBigUint64(newTrailer + 24, BigInt(position));

    return output.buffer;
}
