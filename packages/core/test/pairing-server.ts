/*
 * Tests HAP M1-M6 pair-setup, M1-M4 pair-verify, pair-resume and the list and remove pairing
 * requests in memory, including shared-secret agreement.
 * Run: bun run packages/core/test/pairing-server.ts
 */

import { TLV8 } from '../src/encoding';
import { TLV8PairingError } from '../src/errors';
import { type AccessoryCredentials, type AccessoryIdentity, type ControllerResolver, generateAccessoryIdentity, listPairings, PairResumeCache, PairSetup, PairSetupServer, PairVerify, PairVerifyServer, removePairing } from '../src/pairing';
import { Context } from '../src/transport';

function assert(condition: boolean, message: string): void {
    if (!condition) {
        throw new Error(`assertion failed: ${message}`);
    }
}

async function main(): Promise<void> {
    const context = new Context('proxy-pairing-test');
    const identity = generateAccessoryIdentity();
    const pin = '1234';

    const pairServer = new PairSetupServer(context, identity, pin);
    const pairClient = new PairSetup(context, (payload) => pairServer.handle(payload));

    await pairClient.start();
    const credentials = await pairClient.pin(async () => pin);

    assert(credentials.accessoryIdentifier === identity.identifier, 'accessory identifier round-trips to the client');
    assert(credentials.accessoryLongTermPublicKey.equals(identity.publicKey), 'accessory long-term public key round-trips to the client');
    assert(pairServer.controller !== undefined, 'server captured the controller identity');
    assert(pairServer.controller!.identifier === credentials.pairingId.toString(), 'server controller id matches the client pairing id');
    assert(pairServer.controller!.longTermPublicKey.equals(credentials.publicKey), 'server captured the controller public key');

    console.log('pair-setup ok: controller', pairServer.controller!.identifier, '<-> accessory', identity.identifier);

    const resolveController = (pairingId: string) =>
        pairServer.controller && pairServer.controller.identifier === pairingId
            ? pairServer.controller.longTermPublicKey
            : undefined;

    const verifyServer = new PairVerifyServer(context, identity, resolveController);
    const verifyClient = new PairVerify(context, (payload) => verifyServer.handle(payload));

    const keys = await verifyClient.start(credentials);

    assert(verifyServer.sharedSecret !== undefined, 'server derived a shared secret');
    assert(keys.sharedSecret.equals(verifyServer.sharedSecret!), 'client and server derived the same ECDH shared secret');
    assert(verifyServer.pairingId !== undefined && verifyServer.pairingId.toString() === credentials.pairingId.toString(), 'server verified the controller pairing id');

    console.log('pair-verify ok: shared secret', keys.sharedSecret.toString('hex').slice(0, 16), '…');

    await resume(context, identity, credentials, resolveController);
    await admin(context, credentials);

    console.log('\n✓ HAP server-side pairing interoperates with the existing client.');
}

async function resume(context: Context, identity: AccessoryIdentity, credentials: AccessoryCredentials, resolveController: ControllerResolver): Promise<void> {
    const clientCache = new PairResumeCache();
    const serverCache = new PairResumeCache();
    const messages: Buffer[] = [];

    const verify = async (cache: PairResumeCache = serverCache) => {
        const server = new PairVerifyServer(context, identity, resolveController, {resumeCache: cache});
        const client = new PairVerify(context, async (payload) => {
            messages.push(payload);

            return await server.handle(payload);
        }, {resumeCache: clientCache});

        messages.length = 0;

        const keys = await client.start(credentials);

        return {client, keys, messages: messages.length, server};
    };

    const first = await verify();
    const firstSession = clientCache.findByPeer(identity.identifier);

    assert(!first.client.resumed && first.messages === 2, 'the first connection runs a full pair-verify');
    assert(firstSession !== undefined, 'the client remembers the verified session');
    assert(firstSession.sessionId === serverCache.findByPeer(credentials.pairingId.toString())?.sessionId, 'both sides derive the same resume session id');

    const second = await verify();
    const secondSession = clientCache.findByPeer(identity.identifier);

    assert(second.client.resumed && second.server.resumed && second.messages === 1, 'the second connection resumes in one round trip');
    assert(second.keys.sharedSecret.equals(second.server.sharedSecret), 'client and server derive the same resumed secret');
    assert(!second.keys.sharedSecret.equals(first.keys.sharedSecret), 'the resumed secret differs from the verified one');
    assert(second.server.pairingId.toString() === credentials.pairingId.toString(), 'the server knows the controller of the resumed session');
    assert(secondSession.sessionId !== firstSession.sessionId, 'the accessory hands out a new session id');
    assert(serverCache.findBySessionId(firstSession.sessionId) === undefined, 'the accessory forgets a session once it is resumed');

    const third = await verify();

    assert(third.client.resumed && third.keys.sharedSecret.equals(third.server.sharedSecret), 'a resumed session resumes again');

    const fallback = await verify(new PairResumeCache());

    assert(!fallback.client.resumed && !fallback.server.resumed && fallback.messages === 2, 'an accessory without the session answers with pair-verify M2');
    assert(fallback.keys.sharedSecret.equals(fallback.server.sharedSecret), 'the fallback pair-verify agrees on the secret');

    const strictServer = new PairVerifyServer(context, identity, resolveController);
    const strictClient = new PairVerify(context, (payload) => strictServer.handle(payload), {resumeCache: clientCache});
    let refused = false;

    try {
        await strictClient.start(credentials);
    } catch {
        refused = true;
    }

    assert(refused, 'an accessory without resume support refuses method 6, as a native verify server does');

    console.log('pair-resume ok: resumed twice, fell back to pair-verify for an unknown session');
}

/** Lists and removes pairings against a responder that answers in the accessory's list format. */
async function admin(context: Context, credentials: AccessoryCredentials): Promise<void> {
    const pairings = new Map<string, {publicKey: Buffer; permissions: number}>([
        [credentials.pairingId.toString(), {publicKey: credentials.publicKey, permissions: 1}],
        ['5B7E1A8C-0000-4000-8000-000000000002', {publicKey: Buffer.alloc(32, 7), permissions: 0}]
    ]);
    const requests: Map<number, Buffer>[] = [];

    const accessory = async (payload: Buffer): Promise<Buffer> => {
        const request = TLV8.decode(payload);
        requests.push(request);

        const method = request.get(TLV8.Value.Method)?.[0];

        if (method === TLV8.Method.RemovePairing) {
            pairings.delete(request.get(TLV8.Value.Identifier).toString());

            return TLV8.encode([[TLV8.Value.State, TLV8.State.M2]]);
        }

        const entries: [number, number | Buffer][] = [[TLV8.Value.State, TLV8.State.M2]];

        [...pairings].forEach(([identifier, pairing], index) => {
            if (index > 0) {
                entries.push([TLV8.Value.Separator, Buffer.alloc(0)]);
            }

            entries.push([TLV8.Value.Identifier, Buffer.from(identifier)], [TLV8.Value.PublicKey, pairing.publicKey], [TLV8.Value.Permissions, pairing.permissions]);
        });

        return TLV8.encode(entries);
    };

    const listed = await listPairings(context, accessory);

    assert(requests[0].get(TLV8.Value.State)[0] === 1 && requests[0].get(TLV8.Value.Method)[0] === 5, 'list sends M1 with method 5');
    assert(listed.length === 2 && listed[0].identifier === credentials.pairingId.toString() && listed[0].publicKey.equals(credentials.publicKey), 'list decodes each pairing between separators');
    assert(listed[0].permissions === 1 && listed[1].permissions === 0, 'list keeps the permission bits');

    await removePairing(context, accessory, listed[1].identifier);

    assert(requests[1].get(TLV8.Value.Method)[0] === 4 && requests[1].get(TLV8.Value.Identifier).toString() === listed[1].identifier, 'remove sends M1 with method 4 and the identifier');
    assert((await listPairings(context, accessory)).length === 1, 'the removed pairing is gone');

    let refused = false;

    try {
        await listPairings(context, async () => TLV8.encode([[TLV8.Value.State, TLV8.State.M2], [TLV8.Value.Error, TLV8.ErrorCode.Authentication]]));
    } catch (error) {
        refused = error instanceof TLV8PairingError;
    }

    assert(refused, 'an error TLV in M2 throws TLV8PairingError');

    console.log('admin pairing ok: listed 2 pairings, removed 1');
}

main().catch((error) => {
    console.error('\n✗ pairing verification failed:', error);
    process.exit(1);
});
