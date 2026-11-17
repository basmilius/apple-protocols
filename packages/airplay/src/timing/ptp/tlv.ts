/** IEEE 1588-2008 TLV type of an organization extension. */
const ORGANIZATION_EXTENSION = 0x0003;

/** IEEE 802.1 organization ID, for the 802.1AS TLVs. */
const IEEE_802_1_ORGANIZATION_ID = 0x0080C2;

/** Apple organization ID. */
const APPLE_ORGANIZATION_ID = 0x000D93;

/** Organization subtype of the 802.1AS FollowUpInformation TLV. */
const FOLLOW_UP_INFORMATION_SUBTYPE = 1;

/** Organization subtype of the Apple TLV that names the clock behind a FollowUp. */
const APPLE_CLOCK_IDENTITY_SUBTYPE = 4;

/**
 * Encodes an organization extension TLV: type, length, a 3-byte organization ID, a 3-byte subtype
 * and the data.
 */
function encodeOrganizationTlv(organizationId: number, subtype: number, data: Buffer): Buffer {
    const tlv = Buffer.alloc(10 + data.length);

    tlv.writeUInt16BE(ORGANIZATION_EXTENSION, 0);
    tlv.writeUInt16BE(6 + data.length, 2);
    tlv.writeUIntBE(organizationId, 4, 3);
    tlv.writeUIntBE(subtype, 7, 3);
    data.copy(tlv, 10);

    return tlv;
}

/**
 * Encodes the 802.1AS FollowUpInformation TLV that trails every FollowUp, 32 bytes. A sender
 * without a rate estimate sends zeros in the 22 data bytes.
 */
export function encodeFollowUpInfoTlv(): Buffer {
    return encodeOrganizationTlv(IEEE_802_1_ORGANIZATION_ID, FOLLOW_UP_INFORMATION_SUBTYPE, Buffer.alloc(22));
}

/** Encodes the Apple TLV that a Mac adds to its FollowUp: its clock identity and two zero bytes, 20 bytes. */
export function encodeAppleClockIdentityTlv(clockIdentity: Buffer): Buffer {
    const data = Buffer.alloc(10);

    clockIdentity.copy(data, 0, 0, 8);

    return encodeOrganizationTlv(APPLE_ORGANIZATION_ID, APPLE_CLOCK_IDENTITY_SUBTYPE, data);
}
