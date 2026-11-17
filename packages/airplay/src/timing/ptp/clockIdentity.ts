import { randomBytes } from 'node:crypto';
import { networkInterfaces } from 'node:os';
import { withoutZone } from '../../utils';

/** MAC addresses that do not identify a host: none at all, or the placeholder macOS reports for some interfaces. */
const PLACEHOLDER_MACS = new Set(['00:00:00:00:00:00', '02:00:00:00:00:00']);

/**
 * Builds the 8-byte EUI-64 clock identity for PTPv2 `sourcePortIdentity.clockIdentity` from the
 * MAC-48 address of the interface that holds `localAddress`: the bytes `0xFF 0xFE` go between the
 * OUI and the NIC-specific part. Random when that interface has no usable MAC.
 */
export function clockIdentityFor(localAddress: string): Buffer {
    const mac = interfaceMac(localAddress);

    if (!mac) {
        return randomBytes(8);
    }

    const bytes = Buffer.from(mac.replace(/:/g, ''), 'hex');
    const id = Buffer.alloc(8);

    bytes.copy(id, 0, 0, 3);
    id[3] = 0xFF;
    id[4] = 0xFE;
    bytes.copy(id, 5, 3, 6);

    return id;
}

function interfaceMac(localAddress: string): string | null {
    for (const iface of Object.values(networkInterfaces())) {
        const net = iface?.find(candidate => withoutZone(candidate.address) === withoutZone(localAddress));

        if (net && !PLACEHOLDER_MACS.has(net.mac)) {
            return net.mac;
        }
    }

    return null;
}
