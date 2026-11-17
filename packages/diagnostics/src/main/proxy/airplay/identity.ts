import { createHash } from 'node:crypto';
import type { Plist } from '@apple-protocols/core/encoding';
import type { AccessoryIdentity } from '@apple-protocols/core/pairing';

type PlistDictionary = Plist.PlistDictionary;

/** What the proxy shows a controller in its TXT record and in `/info`. */
export type ProxyIdentity = {
    readonly deviceId: string;
    readonly publicKey: Buffer;
    readonly pairingId: string;

    /** The instance name the proxy advertises under. */
    readonly name: string;
};

/** Derives stable values from the accessory identity of the proxy. */
export function proxyIdentity(identity: AccessoryIdentity, name: string): ProxyIdentity {
    const hash = createHash('sha256').update(identity.publicKey).digest('hex');

    return {
        deviceId: identity.identifier,
        publicKey: identity.publicKey,
        pairingId: `${hash.slice(0, 8)}-${hash.slice(8, 12)}-${hash.slice(12, 16)}-${hash.slice(16, 20)}-${hash.slice(20, 32)}`,
        name
    };
}

/**
 * Copies the TXT record of the device and replaces `pk`, `pi` and `deviceid` with the values of the
 * proxy, so a controller sees a different device and runs a fresh pair-setup.
 */
export function proxyTxt(proxy: ProxyIdentity, base: Record<string, string>): Record<string, string> {
    return {
        ...base,
        ...proxyTxtValues(proxy)
    };
}

/**
 * Returns a copy of an `/info` plist with the identity of the proxy in place of the device's:
 * `deviceID`, `pi`, `pk` when present, `name`, and the same TXT keys inside `txtAirPlay`. Every field
 * keeps the type the device sent.
 */
export function proxyInfo(proxy: ProxyIdentity, info: PlistDictionary): PlistDictionary {
    const rewritten: PlistDictionary = {
        ...info,
        deviceID: proxy.deviceId,
        pi: proxy.pairingId,
        name: proxy.name
    };

    if ('pk' in info) {
        rewritten.pk = info.pk instanceof ArrayBuffer ? toArrayBuffer(proxy.publicKey) : proxy.publicKey.toString('hex');
    }

    if (info.txtAirPlay instanceof ArrayBuffer) {
        rewritten.txtAirPlay = toArrayBuffer(replaceTxtEntries(Buffer.from(info.txtAirPlay), proxyTxtValues(proxy)));
    }

    return rewritten;
}

function proxyTxtValues(proxy: ProxyIdentity): Record<string, string> {
    return {
        pk: proxy.publicKey.toString('hex'),
        pi: proxy.pairingId,
        deviceid: proxy.deviceId
    };
}

/**
 * Replaces the values of the given keys in TXT rdata (length-prefixed `key=value` strings) and appends
 * the keys that were missing. The other entries keep their bytes and their order.
 */
function replaceTxtEntries(data: Buffer, values: Record<string, string>): Buffer {
    const entries: Buffer[] = [];
    const missing = new Set(Object.keys(values));
    let offset = 0;

    while (offset < data.byteLength) {
        const length = data[offset];
        const entry = data.subarray(offset + 1, offset + 1 + length);
        offset += 1 + length;

        if (entry.byteLength !== length) {
            throw new Error('TXT data ends inside an entry.');
        }

        const separator = entry.indexOf('=');
        const key = entry.toString('utf8', 0, separator < 0 ? entry.byteLength : separator);

        if (Object.hasOwn(values, key)) {
            entries.push(Buffer.from(`${key}=${values[key]}`));
            missing.delete(key);
        } else {
            entries.push(entry);
        }
    }

    for (const key of missing) {
        entries.push(Buffer.from(`${key}=${values[key]}`));
    }

    return Buffer.concat(entries.flatMap(entry => {
        if (entry.byteLength > 255) {
            throw new Error(`TXT entry is longer than 255 bytes: ${entry.toString('utf8', 0, 32)}…`);
        }

        return [Buffer.from([entry.byteLength]), entry];
    }));
}

/** Copies the bytes into their own ArrayBuffer, which `Plist.parse` and `Plist.serialize` need. */
export function toArrayBuffer(buffer: Buffer): ArrayBuffer {
    return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer;
}
