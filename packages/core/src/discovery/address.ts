import { isIPv4, isIPv6 } from 'node:net';
import { networkInterfaces } from 'node:os';

/** Formats the 16 bytes of an AAAA record in the canonical text form, with the longest zero run as `::`. */
export function formatIPv6(buf: Buffer, offset: number): string {
    const groups: number[] = [];

    for (let i = 0; i < 8; i++) {
        groups.push(buf.readUInt16BE(offset + i * 2));
    }

    let bestStart = -1;
    let bestLength = 0;

    for (let start = 0; start < 8; start++) {
        let length = 0;

        while (start + length < 8 && groups[start + length] === 0) {
            length++;
        }

        if (length > bestLength && length > 1) {
            bestStart = start;
            bestLength = length;
        }
    }

    const hex = groups.map((group) => group.toString(16));

    if (bestStart < 0) {
        return hex.join(':');
    }

    return `${hex.slice(0, bestStart).join(':')}::${hex.slice(bestStart + bestLength).join(':')}`;
}

/** Whether an IPv6 address is link-local (fe80::/10), and so needs a zone to be reachable. */
export function isLinkLocal(address: string): boolean {
    return isIPv6(withoutZone(address)) && (parseInt(address.split(':')[0] || '0', 16) & 0xFFC0) === 0xFE80;
}

/** The address without its `%zone` suffix. */
export function withoutZone(address: string): string {
    return address.replace(/%.*$/, '');
}

/** Sorts addresses by preference and drops duplicates: IPv4 first, then routable IPv6, then link-local IPv6. */
export function sortAddresses(addresses: Iterable<string>): string[] {
    const rank = (address: string): number => {
        if (isIPv4(address)) {
            return 0;
        }

        return isLinkLocal(address) ? 2 : 1;
    };

    return [...new Set(addresses)].sort((first, second) => rank(first) - rank(second));
}

/** The name of the interface that holds this local address, or the one whose IPv4 subnet holds a remote address. */
export function interfaceOf(address: string): string | undefined {
    const plain = withoutZone(address);
    const zone = address.includes('%') ? address.slice(address.indexOf('%') + 1) : undefined;

    if (zone) {
        return zone;
    }

    for (const [name, nets] of Object.entries(networkInterfaces())) {
        for (const net of nets ?? []) {
            if (net.internal) {
                continue;
            }

            if (withoutZone(net.address) === plain) {
                return name;
            }

            if (net.family === 'IPv4' && isIPv4(plain) && sameSubnet(net.address, plain, net.netmask)) {
                return name;
            }
        }
    }

    return undefined;
}

function sameSubnet(first: string, second: string, netmask: string): boolean {
    const toNumber = (address: string): number => address.split('.').reduce((value, part) => (value << 8) | Number(part), 0) >>> 0;
    const mask = toNumber(netmask);

    return (toNumber(first) & mask) === (toNumber(second) & mask);
}
