/*
 * Tests HAP M1-M6 pair-setup, M1-M4 pair-verify and pair-resume in memory, including shared-secret agreement.
 * Run: bun run packages/core/test/pairing-server.ts
 */

import { Context } from '../src/transport';
import { type AccessoryCredentials, type AccessoryIdentity, type ControllerResolver, generateAccessoryIdentity, PairResumeCache, PairSetup, PairSetupServer, PairVerify, PairVerifyServer } from '../src/pairing';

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

main().catch((error) => {
    console.error('\n✗ pairing verification failed:', error);
    process.exit(1);
});
