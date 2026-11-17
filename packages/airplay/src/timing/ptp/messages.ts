import { DEFAULT_PORT_NUMBER, decodeHeader, encodeHeader, HeaderFields, PTP_HEADER_LENGTH } from './header';
import { decodeTimestamp, encodeTimestamp, PtpTimestamp } from './timestamp';
import { encodeAppleClockIdentityTlv, encodeFollowUpInfoTlv } from './tlv';

/** The PTPv2 message types we send or receive. */
export const enum PtpMessageType {
    Sync = 0x00,
    DelayReq = 0x01,
    FollowUp = 0x08,
    DelayResp = 0x09,
    Announce = 0x0B,
    Signaling = 0x0C
}

/**
 * PTPv2 control field per message type. PTPv1 receivers need it; PTPv2-only
 * stacks ignore it.
 */
const ControlField = {
    Sync: 0x00,
    DelayReq: 0x01,
    FollowUp: 0x02,
    DelayResp: 0x03,
    Management: 0x04,
    AllOthers: 0x05
} as const;

/** Header flags: two-step (0x0200), unicast (0x0400) and PTP timescale (0x0008). */
const Flags = {
    TwoStep: 0x0200,
    Unicast: 0x0400,
    PtpTimescale: 0x0008
} as const;

/** macOS sends transportSpecific = 1 in its PTP messages. */
const TRANSPORT_SPECIFIC = 1;

/**
 * The clock a Mac announces when it streams to a receiver of another brand. With priority1 250 it
 * loses the best master selection to a receiver that announces 248, and follows that receiver.
 */
export const DEFAULT_CLOCK = {
    priority1: 250,
    clockClass: 248,
    clockAccuracy: 0x21,
    offsetScaledLogVariance: 0x436A,
    priority2: 245
} as const;

/** UTC to TAI offset in leap seconds, as macOS sends it. */
const DEFAULT_CURRENT_UTC_OFFSET = 37;

/** Time source "internalOscillator", which Apple claims as grandmaster. */
const DEFAULT_TIME_SOURCE = 0xA0;

/** log2 of the interval in seconds, written in the header of each message type, as macOS writes it. */
const LogInterval = {
    Sync: -3,
    FollowUp: -3,
    DelayReq: -3,
    DelayResp: 0x7F,
    Announce: -2
} as const;

/** A decoded PTP message, discriminated by `type`. */
export type DecodedPtpMessage =
    | { type: PtpMessageType.Sync; header: HeaderFields; body: { originTimestamp: PtpTimestamp } }
    | { type: PtpMessageType.DelayReq; header: HeaderFields; body: { originTimestamp: PtpTimestamp } }
    | { type: PtpMessageType.FollowUp; header: HeaderFields; body: { preciseOriginTimestamp: PtpTimestamp } }
    | {
        type: PtpMessageType.DelayResp;
        header: HeaderFields;
        body: { receiveTimestamp: PtpTimestamp; requestingPortIdentity: Buffer }
    }
    | { type: PtpMessageType.Announce; header: HeaderFields; body: AnnounceBody }
    | {
        type: PtpMessageType.Signaling;
        header: HeaderFields;
        body: { targetPortIdentity: Buffer; tlv: Buffer }
    };

/** Parsed Announce body fields. */
export type AnnounceBody = {
    originTimestamp: PtpTimestamp;
    currentUtcOffset: number;
    grandmasterPriority1: number;
    grandmasterClockQuality: {
        clockClass: number;
        clockAccuracy: number;
        offsetScaledLogVariance: number;
    };
    grandmasterPriority2: number;
    grandmasterIdentity: Buffer;
    stepsRemoved: number;
    timeSource: number;
};

/** Our 10-byte port identity: the clock identity and the port number. */
export function portIdentity(clockIdentity: Buffer): Buffer {
    const identity = Buffer.alloc(10);

    clockIdentity.copy(identity, 0, 0, 8);
    identity.writeUInt16BE(DEFAULT_PORT_NUMBER, 8);

    return identity;
}

function buildHeader(
    messageType: PtpMessageType,
    clockIdentity: Buffer,
    sequenceId: number,
    messageLength: number,
    controlField: number,
    logMessageInterval: number,
    flags: number
): Buffer {
    return encodeHeader({
        messageType,
        transportSpecific: TRANSPORT_SPECIFIC,
        messageLength,
        domainNumber: 0,
        flags,
        correctionField: 0n,
        sourcePortIdentity: portIdentity(clockIdentity),
        sequenceId,
        controlField,
        logMessageInterval
    });
}

/**
 * Encodes a two-step Sync message of 44 bytes (34 header, 10 timestamp). The
 * precise origin timestamp follows in a FollowUp.
 *
 * @param clockIdentity - Our 8-byte EUI-64 clock identity.
 */
export function encodeSync(sequenceId: number, clockIdentity: Buffer): Buffer {
    const header = buildHeader(
        PtpMessageType.Sync,
        clockIdentity,
        sequenceId,
        PTP_HEADER_LENGTH + 10,
        ControlField.Sync,
        LogInterval.Sync,
        Flags.TwoStep | Flags.Unicast | Flags.PtpTimescale
    );

    return Buffer.concat([header, encodeTimestamp({seconds: 0n, nanoseconds: 0})]);
}

/**
 * Encodes a FollowUp message carrying the precise origin timestamp for the
 * preceding Sync, with the 802.1AS FollowUpInformation TLV and the Apple
 * clock identity TLV that a Mac sends: 96 bytes.
 *
 * @param sequenceId - Must match the preceding Sync.
 * @param clockIdentity - Our 8-byte EUI-64 clock identity.
 * @param preciseOriginTimestamp - When the Sync was sent.
 */
export function encodeFollowUp(
    sequenceId: number,
    clockIdentity: Buffer,
    preciseOriginTimestamp: PtpTimestamp
): Buffer {
    const timestamp = encodeTimestamp(preciseOriginTimestamp);
    const followUpInfo = encodeFollowUpInfoTlv();
    const appleClock = encodeAppleClockIdentityTlv(clockIdentity);

    const header = buildHeader(
        PtpMessageType.FollowUp,
        clockIdentity,
        sequenceId,
        PTP_HEADER_LENGTH + timestamp.length + followUpInfo.length + appleClock.length,
        ControlField.FollowUp,
        LogInterval.FollowUp,
        Flags.Unicast | Flags.PtpTimescale
    );

    return Buffer.concat([header, timestamp, followUpInfo, appleClock]);
}

/**
 * Encodes a 64-byte Announce message with {@link DEFAULT_CLOCK} as the grandmaster.
 *
 * @param clockIdentity - Our 8-byte EUI-64 clock identity, also the grandmasterIdentity.
 */
export function encodeAnnounce(sequenceId: number, clockIdentity: Buffer): Buffer {
    const header = buildHeader(
        PtpMessageType.Announce,
        clockIdentity,
        sequenceId,
        PTP_HEADER_LENGTH + 10 + 20,
        ControlField.AllOthers,
        LogInterval.Announce,
        Flags.Unicast | Flags.PtpTimescale
    );

    const body = Buffer.alloc(20);

    body.writeInt16BE(DEFAULT_CURRENT_UTC_OFFSET, 0);
    body[3] = DEFAULT_CLOCK.priority1;
    body[4] = DEFAULT_CLOCK.clockClass;
    body[5] = DEFAULT_CLOCK.clockAccuracy;
    body.writeUInt16BE(DEFAULT_CLOCK.offsetScaledLogVariance, 6);
    body[8] = DEFAULT_CLOCK.priority2;
    clockIdentity.copy(body, 9, 0, 8);
    body.writeUInt16BE(0, 17);
    body[19] = DEFAULT_TIME_SOURCE;

    return Buffer.concat([header, encodeTimestamp({seconds: 0n, nanoseconds: 0}), body]);
}

/**
 * Encodes a 44-byte DelayReq message, which a slave sends to its master. The
 * origin timestamp stays zero; the slave keeps its own send time.
 *
 * @param clockIdentity - Our 8-byte EUI-64 clock identity.
 */
export function encodeDelayReq(sequenceId: number, clockIdentity: Buffer): Buffer {
    const header = buildHeader(
        PtpMessageType.DelayReq,
        clockIdentity,
        sequenceId,
        PTP_HEADER_LENGTH + 10,
        ControlField.DelayReq,
        LogInterval.DelayReq,
        Flags.Unicast | Flags.PtpTimescale
    );

    return Buffer.concat([header, encodeTimestamp({seconds: 0n, nanoseconds: 0})]);
}

/**
 * Encodes a 54-byte DelayResp message that answers a DelayReq: 34 header,
 * 10 receiveTimestamp and 10 requestingPortIdentity.
 *
 * @param sequenceId - Copied from the DelayReq.
 * @param clockIdentity - Our 8-byte EUI-64 clock identity.
 * @param receiveTimestamp - When we received the DelayReq.
 * @param requestingPortIdentity - The 10-byte source port identity of the DelayReq.
 */
export function encodeDelayResp(
    sequenceId: number,
    clockIdentity: Buffer,
    receiveTimestamp: PtpTimestamp,
    requestingPortIdentity: Buffer
): Buffer {
    const timestamp = encodeTimestamp(receiveTimestamp);

    const header = buildHeader(
        PtpMessageType.DelayResp,
        clockIdentity,
        sequenceId,
        PTP_HEADER_LENGTH + timestamp.length + 10,
        ControlField.DelayResp,
        LogInterval.DelayResp,
        Flags.Unicast | Flags.PtpTimescale
    );

    const requester = Buffer.alloc(10);

    requestingPortIdentity.copy(requester, 0, 0, 10);

    return Buffer.concat([header, timestamp, requester]);
}

/**
 * Compares the grandmaster of an Announce with {@link DEFAULT_CLOCK} by the
 * IEEE 1588 dataset comparison: priority1, clock class, accuracy, variance,
 * priority2, then the identity. Lower wins on every field.
 *
 * @returns True when the announced grandmaster is better than ours.
 */
export function isBetterMaster(announce: AnnounceBody, clockIdentity: Buffer): boolean {
    const theirs = [
        announce.grandmasterPriority1,
        announce.grandmasterClockQuality.clockClass,
        announce.grandmasterClockQuality.clockAccuracy,
        announce.grandmasterClockQuality.offsetScaledLogVariance,
        announce.grandmasterPriority2
    ];

    const ours = [
        DEFAULT_CLOCK.priority1,
        DEFAULT_CLOCK.clockClass,
        DEFAULT_CLOCK.clockAccuracy,
        DEFAULT_CLOCK.offsetScaledLogVariance,
        DEFAULT_CLOCK.priority2
    ];

    for (let i = 0; i < ours.length; i++) {
        if (theirs[i] !== ours[i]) {
            return theirs[i] < ours[i];
        }
    }

    return Buffer.compare(announce.grandmasterIdentity, clockIdentity) < 0;
}

/**
 * Decodes a PTP message from a raw UDP packet. Only the types in
 * {@link PtpMessageType} decode.
 *
 * @returns The decoded message, or null for a short buffer or an unknown type.
 */
export function decodeMessage(buf: Buffer): DecodedPtpMessage | null {
    if (buf.length < PTP_HEADER_LENGTH) {
        return null;
    }

    const header = decodeHeader(buf);
    const offset = PTP_HEADER_LENGTH;

    switch (header.messageType) {
        case PtpMessageType.Sync: {
            if (buf.length < offset + 10) {
                return null;
            }

            return {
                type: PtpMessageType.Sync,
                header,
                body: {originTimestamp: decodeTimestamp(buf, offset)}
            };
        }

        case PtpMessageType.DelayReq: {
            if (buf.length < offset + 10) {
                return null;
            }

            return {
                type: PtpMessageType.DelayReq,
                header,
                body: {originTimestamp: decodeTimestamp(buf, offset)}
            };
        }

        case PtpMessageType.FollowUp: {
            if (buf.length < offset + 10) {
                return null;
            }

            return {
                type: PtpMessageType.FollowUp,
                header,
                body: {preciseOriginTimestamp: decodeTimestamp(buf, offset)}
            };
        }

        case PtpMessageType.DelayResp: {
            if (buf.length < offset + 10 + 10) {
                return null;
            }

            return {
                type: PtpMessageType.DelayResp,
                header,
                body: {
                    receiveTimestamp: decodeTimestamp(buf, offset),
                    requestingPortIdentity: Buffer.from(buf.subarray(offset + 10, offset + 20))
                }
            };
        }

        case PtpMessageType.Announce: {
            if (buf.length < offset + 10 + 20) {
                return null;
            }

            const originTimestamp = decodeTimestamp(buf, offset);
            const bodyOffset = offset + 10;
            const currentUtcOffset = buf.readInt16BE(bodyOffset);
            const grandmasterPriority1 = buf[bodyOffset + 3];
            const clockClass = buf[bodyOffset + 4];
            const clockAccuracy = buf[bodyOffset + 5];
            const offsetScaledLogVariance = buf.readUInt16BE(bodyOffset + 6);
            const grandmasterPriority2 = buf[bodyOffset + 8];
            const grandmasterIdentity = Buffer.from(buf.subarray(bodyOffset + 9, bodyOffset + 17));
            const stepsRemoved = buf.readUInt16BE(bodyOffset + 17);
            const timeSource = buf[bodyOffset + 19];

            return {
                type: PtpMessageType.Announce,
                header,
                body: {
                    originTimestamp,
                    currentUtcOffset,
                    grandmasterPriority1,
                    grandmasterClockQuality: {
                        clockClass,
                        clockAccuracy,
                        offsetScaledLogVariance
                    },
                    grandmasterPriority2,
                    grandmasterIdentity,
                    stepsRemoved,
                    timeSource
                }
            };
        }

        case PtpMessageType.Signaling: {
            if (buf.length < offset + 10) {
                return null;
            }

            const targetPortIdentity = Buffer.from(buf.subarray(offset, offset + 10));
            const tlv = Buffer.from(buf.subarray(offset + 10));

            return {
                type: PtpMessageType.Signaling,
                header,
                body: {
                    targetPortIdentity,
                    tlv
                }
            };
        }

        default:
            return null;
    }
}
