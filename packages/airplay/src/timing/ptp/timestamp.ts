/**
 * IEEE 1588 PTP timestamp represented as seconds + nanoseconds since the
 * Unix epoch. Apple gPTP follows PTPv2 and uses the Unix epoch (not the
 * PTP epoch) in its `preciseOriginTimestamp` fields.
 */
export type PtpTimestamp = {
    readonly seconds: bigint;
    readonly nanoseconds: number;
};

/**
 * The local PTP clock in nanoseconds since the Unix epoch, with microsecond resolution. It counts
 * from the wall clock at process start on the monotonic clock, so a clock step on the host does
 * not move it while a receiver follows it.
 */
export function ptpNowNs(): bigint {
    return BigInt(Math.round((performance.timeOrigin + performance.now()) * 1000)) * 1000n;
}

/** Captures the local PTP clock, {@link ptpNowNs}, as a {@link PtpTimestamp}. */
export function ptpNow(): PtpTimestamp {
    return fromNanoseconds(ptpNowNs());
}

/** Splits nanoseconds into a {@link PtpTimestamp}. */
export function fromNanoseconds(ns: bigint): PtpTimestamp {
    return {
        seconds: ns / 1_000_000_000n,
        nanoseconds: Number(ns % 1_000_000_000n)
    };
}

/** Joins a {@link PtpTimestamp} into nanoseconds. */
export function toNanoseconds(ts: PtpTimestamp): bigint {
    return ts.seconds * 1_000_000_000n + BigInt(ts.nanoseconds);
}

/**
 * Encodes a {@link PtpTimestamp} into the 10-byte PTP wire format:
 * 48-bit seconds (big-endian) followed by 32-bit nanoseconds (big-endian).
 */
export function encodeTimestamp(ts: PtpTimestamp): Buffer {
    const buf = Buffer.alloc(10);
    const high = Number((ts.seconds >> 32n) & 0xFFFFn);
    const low = Number(ts.seconds & 0xFFFFFFFFn);

    buf.writeUInt16BE(high, 0);
    buf.writeUInt32BE(low, 2);
    buf.writeUInt32BE(ts.nanoseconds, 6);

    return buf;
}

/**
 * Decodes a 10-byte PTP timestamp from the buffer at the given offset.
 */
export function decodeTimestamp(buf: Buffer, offset: number): PtpTimestamp {
    const high = BigInt(buf.readUInt16BE(offset));
    const low = BigInt(buf.readUInt32BE(offset + 2));
    const nanoseconds = buf.readUInt32BE(offset + 6);

    return {
        seconds: (high << 32n) | low,
        nanoseconds
    };
}
