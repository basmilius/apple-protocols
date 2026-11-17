import { TLV8 } from '../encoding';
import { InvalidResponseError } from '../errors';
import type { Context } from '../transport';
import { decodeTlv } from './cipher';
import type { PairingTransport } from './types';

/** One controller pairing as the accessory lists it. */
export type PairingPeer = {
    /** The controller's pairing identifier. */
    readonly identifier: string;

    /** The controller's Ed25519 long-term public key. */
    readonly publicKey: Buffer;

    /** The permission bits the accessory stores for the controller, as it reports them. */
    readonly permissions: number;
};

/**
 * Asks the accessory for its pairings: M1 with method 5 (list pairings), answered by M2 with an
 * identifier, public key and permissions per pairing. The transport carries the request over a
 * connection that a pair-verify encrypted.
 *
 * @throws {TLV8PairingError} When the accessory refuses, for example because this controller is no admin.
 */
export async function listPairings(context: Context, transport: PairingTransport): Promise<PairingPeer[]> {
    const response = await transport(TLV8.encode([
        [TLV8.Value.State, TLV8.State.M1],
        [TLV8.Value.Method, TLV8.Method.ListPairing]
    ]), 'm1');

    decodeTlv(context, response);

    const peers: PairingPeer[] = [];
    let current: {identifier?: string; publicKey?: Buffer; permissions?: number} = {};

    const flush = (): void => {
        if (current.identifier !== undefined) {
            peers.push({
                identifier: current.identifier,
                publicKey: current.publicKey ?? Buffer.alloc(0),
                permissions: current.permissions ?? 0
            });
        }

        current = {};
    };

    for (const [type, value] of TLV8.decodeEntries(response)) {
        switch (type) {
            case TLV8.Value.Identifier:
                current.identifier = value.toString();
                break;

            case TLV8.Value.PublicKey:
                current.publicKey = Buffer.from(value);
                break;

            case TLV8.Value.Permissions:
                current.permissions = readPermissions(value);
                break;

            case TLV8.Value.Separator:
                flush();
                break;
        }
    }

    flush();

    return peers;
}

/**
 * Removes the pairing of a controller from the accessory: M1 with method 4 (remove pairing) and
 * the controller's identifier. Removing this controller's own pairing ends its credentials.
 *
 * @throws {TLV8PairingError} When the accessory refuses, for example because this controller is no admin.
 */
export async function removePairing(context: Context, transport: PairingTransport, identifier: string): Promise<void> {
    const response = await transport(TLV8.encode([
        [TLV8.Value.State, TLV8.State.M1],
        [TLV8.Value.Method, TLV8.Method.RemovePairing],
        [TLV8.Value.Identifier, Buffer.from(identifier)]
    ]), 'm1');

    decodeTlv(context, response);
}

/** Permissions arrive as a little-endian integer of 1, 2, 4 or 8 bytes. */
function readPermissions(value: Buffer): number {
    if (![1, 2, 4, 8].includes(value.byteLength)) {
        throw new InvalidResponseError(`Pairing permissions of ${value.byteLength} bytes.`);
    }

    return Number(value.byteLength === 8 ? value.readBigUInt64LE(0) : BigInt(value.readUIntLE(0, value.byteLength)));
}
