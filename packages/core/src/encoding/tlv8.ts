import { TLV8PairingError } from '../errors';

/**
 * TLV8 pairing flags used during HAP pair-setup and pair-verify.
 * Sent as part of the TLV8 Flags (0x13) value.
 */
export const Flags = {
    TransientPairing: 0x10
} as const;

/**
 * TLV8 error codes returned by the accessory during pairing.
 * Included in the Error (0x07) TLV value.
 */
export const ErrorCode = {
    Unknown: 0x01,
    Authentication: 0x02,
    BackOff: 0x03,
    MaxPeers: 0x04,
    MaxTries: 0x05,
    Unavailable: 0x06,
    Busy: 0x07
} as const;

/**
 * HAP pairing method identifiers. Sent in the Method (0x00) TLV value
 * to indicate which pairing operation is being performed.
 */
export const Method = {
    PairSetup: 0x00,
    PairSetupWithAuth: 0x01,
    PairVerify: 0x02,
    AddPairing: 0x03,
    RemovePairing: 0x04,
    ListPairing: 0x05,
    PairResume: 0x06
} as const;

/**
 * HAP pairing state machine steps (M1 through M6).
 * Each state corresponds to a message in the SRP pair-setup or pair-verify flow.
 */
export const State = {
    M1: 0x01,
    M2: 0x02,
    M3: 0x03,
    M4: 0x04,
    M5: 0x05,
    M6: 0x06
} as const;

/**
 * TLV8 type identifiers for the fields exchanged during HAP pairing.
 * Each value is the type byte that precedes the length and data in a TLV8 entry.
 */
export const Value = {
    Method: 0x00,
    Identifier: 0x01,
    Salt: 0x02,
    PublicKey: 0x03,
    Proof: 0x04,
    EncryptedData: 0x05,
    State: 0x06,
    Error: 0x07,
    BackOff: 0x08,
    Certificate: 0x09,
    Signature: 0x0A,
    Permissions: 0x0B,
    FragmentData: 0x0C,
    FragmentLast: 0x0D,
    SessionID: 0x0E,

    Name: 0x11,
    Flags: 0x13,
    Separator: 0xFF
} as const;

/** Throws the {@link TLV8PairingError} for the error or back-off in a decoded pairing response. */
export function bail(data: Map<number, Buffer>): never {
    if (data.has(Value.BackOff)) {
        const buffer = data.get(Value.BackOff);
        const time = buffer.readUintLE(0, buffer.length);

        throw new TLV8PairingError(`Device is busy, try again in ${time} seconds.`, ErrorCode.BackOff);
    }

    if (data.has(Value.Error)) {
        const code = data.get(Value.Error).readUint8();
        const errorCodeEntries = Object.entries(ErrorCode) as [string, number][];
        const errorCode = errorCodeEntries.find(([, value]) => value === code);

        if (!errorCode) {
            throw new TLV8PairingError(`Device returned an unknown error code: ${code}`, code);
        }

        throw new TLV8PairingError(`Device returned an error code: ${errorCode[0]}`, code);
    }

    throw new TLV8PairingError('Invalid response');
}

/**
 * Encodes `[type, value]` entries; a number value is a single byte. A value longer than 255 bytes
 * becomes consecutive fragments of the same type, as TLV8 requires.
 */
export function encode(entries: [number, number | Buffer | Uint8Array][]): Buffer {
    let totalSize = 0;

    for (const [, valueRaw] of entries) {
        const len = typeof valueRaw === 'number' ? 1 : valueRaw.length;
        const chunks = Math.max(1, Math.ceil(len / 255));
        totalSize += chunks * 2 + len;
    }

    const result = Buffer.allocUnsafe(totalSize);
    let pos = 0;

    for (const [type, valueRaw] of entries) {
        let value: Buffer | Uint8Array;
        let valueLen: number;

        if (typeof valueRaw === 'number') {
            value = Buffer.allocUnsafe(1);
            value[0] = valueRaw;
            valueLen = 1;
        } else {
            value = valueRaw;
            valueLen = value.length;
        }

        let offset = 0;

        do {
            const len = Math.min(valueLen - offset, 255);
            result[pos++] = type;
            result[pos++] = len;

            if (len > 0) {
                if (value instanceof Buffer) {
                    value.copy(result, pos, offset, offset + len);
                } else {
                    result.set(value.subarray(offset, offset + len), pos);
                }

                pos += len;
            }

            offset += len;
        } while (offset < valueLen);
    }

    return result;
}

/**
 * Decodes a TLV8 buffer into a map from type to value, for messages that hold each type once,
 * such as pairing messages. Adjacent entries of the same type are concatenated, which reassembles
 * fragmented values. When a type appears again after another type, the first value wins.
 *
 * @throws {RangeError} When an entry is truncated.
 */
export function decode(buf: Buffer): Map<number, Buffer> {
    const map = new Map<number, Buffer>();

    for (const [type, value] of decodeEntries(buf)) {
        if (!map.has(type)) {
            map.set(type, value);
        }
    }

    return map;
}

/**
 * Decodes a TLV8 buffer into its `[type, value]` entries in order, for lists in which a type
 * repeats. Adjacent entries of the same type are concatenated into one value, which reassembles
 * fragmented values; a separator entry between two items keeps them apart.
 *
 * @throws {RangeError} When an entry is truncated.
 */
export function decodeEntries(buf: Buffer): [number, Buffer][] {
    const entries: [number, Buffer][] = [];
    let i = 0;

    while (i < buf.length) {
        if (buf.length - i < 2) {
            throw new RangeError('Truncated TLV8 header');
        }

        const type = buf[i++];
        const len = buf[i++];

        if (len > buf.length - i) {
            throw new RangeError('Truncated TLV8 value');
        }

        const value = buf.subarray(i, i + len) as Buffer;
        const last = entries.at(-1);

        if (last && last[0] === type) {
            last[1] = Buffer.concat([last[1], value]);
        } else {
            entries.push([type, value]);
        }

        i += len;
    }

    return entries;
}
