import { randomBytes } from 'node:crypto';
import { SRP, SrpServer } from 'fast-srp-hap';
import { Curve25519, Ed25519, type KeyPair } from '../crypto';
import { TLV8 } from '../encoding';
import { AuthenticationError, PairingError } from '../errors';
import type { Context } from '../transport';
import { decodeTlv, deriveKey, type PairingCipher, pairingCipher } from './cipher';
import { TRANSIENT_PAIRING_PIN } from './const';
import { decodeSessionId, deriveResumeKey, encodeSessionId, type PairResumeCache, randomSessionId, verifySessionId } from './resume';
import type { AccessoryIdentity, ControllerResolver, PairedController, PairingOptions, PairVerifyOptions } from './types';

/**
 * Answers HAP pair-setup as the accessory, M1, M3 and M5 with M2, M4 and M6. After M5,
 * {@link controller} holds the verified controller identity to persist.
 *
 * An M1 with the transient flag starts a transient pairing instead: SRP with the fixed
 * {@link TRANSIENT_PAIRING_PIN}, done after M4. The controller then encrypts the session with keys
 * from {@link sharedSecret}, without pair-verify.
 */
export class PairSetupServer {
    get controller(): PairedController | undefined {
        return this.#controller;
    }

    /** The SRP session key, available after M3. After a transient pairing it is the root of the session keys. */
    get sharedSecret(): Buffer | undefined {
        return this.#sharedSecret;
    }

    /** Whether the last M1 asked for a transient pairing. */
    get transient(): boolean {
        return this.#transient;
    }

    readonly #context: Context;
    readonly #identity: AccessoryIdentity;
    readonly #pin: string;
    readonly #useAes: boolean;
    #controller: PairedController | undefined;
    #sharedSecret: Buffer | undefined;
    #srp: SrpServer;
    #transient = false;

    constructor(context: Context, identity: AccessoryIdentity, pin: string, options: PairingOptions = {}) {
        this.#context = context;
        this.#identity = identity;
        this.#pin = pin;
        this.#useAes = options.useAes ?? false;
    }

    /**
     * Answers one pair-setup request with the next message.
     *
     * @throws {PairingError} If the request carries an unexpected state.
     * @throws {AuthenticationError} If the PIN proof or the controller signature is wrong.
     */
    async handle(request: Buffer): Promise<Buffer> {
        const data = decodeTlv(this.#context, request);
        const state = data.get(TLV8.Value.State)?.[0];

        switch (state) {
            case TLV8.State.M1:
                return this.#m1(data);

            case TLV8.State.M3:
                return this.#m3(data);

            case TLV8.State.M5:
                return this.#m5(data);

            default:
                throw new PairingError(`Unexpected pair-setup state ${state}.`);
        }
    }

    async #m1(data: Map<number, Buffer>): Promise<Buffer> {
        const flags = data.get(TLV8.Value.Flags);
        const salt = randomBytes(16);
        const secretKey = await SRP.genKey(32);

        // The controller writes the flags as a little-endian integer of minimal length.
        this.#transient = flags !== undefined && flags.byteLength > 0 && (flags.readUIntLE(0, Math.min(flags.byteLength, 6)) & TLV8.Flags.TransientPairing) !== 0;
        this.#controller = undefined;
        this.#sharedSecret = undefined;

        const pin = this.#transient ? TRANSIENT_PAIRING_PIN : this.#pin;

        this.#srp = new SrpServer(SRP.params.hap, salt, Buffer.from('Pair-Setup'), Buffer.from(pin), secretKey);

        return TLV8.encode([
            [TLV8.Value.State, TLV8.State.M2],
            [TLV8.Value.PublicKey, this.#srp.computeB()],
            [TLV8.Value.Salt, salt]
        ]);
    }

    async #m3(data: Map<number, Buffer>): Promise<Buffer> {
        this.#srp.setA(data.get(TLV8.Value.PublicKey));

        try {
            this.#srp.checkM1(data.get(TLV8.Value.Proof));
        } catch {
            throw new AuthenticationError('Invalid controller proof, wrong PIN.');
        }

        const serverProof = this.#srp.computeM2();
        this.#sharedSecret = this.#srp.computeK();

        return TLV8.encode([
            [TLV8.Value.State, TLV8.State.M4],
            [TLV8.Value.Proof, serverProof]
        ]);
    }

    async #m5(data: Map<number, Buffer>): Promise<Buffer> {
        if (this.#transient) {
            throw new PairingError('Unexpected pair-setup M5, a transient pairing ends after M4.');
        }

        const sharedSecret = this.#sharedSecret;
        const sessionKey = deriveKey(sharedSecret, 'Pair-Setup-Encrypt-Salt', 'Pair-Setup-Encrypt-Info');
        const cipher = pairingCipher('Pair-Setup', sharedSecret, sessionKey, this.#useAes);

        const inner = TLV8.decode(cipher.open('PS-Msg05', data.get(TLV8.Value.EncryptedData)));
        const controllerIdentifier = inner.get(TLV8.Value.Identifier);
        const controllerPublicKey = inner.get(TLV8.Value.PublicKey);
        const controllerSignature = inner.get(TLV8.Value.Signature);

        const iosDeviceX = deriveKey(sharedSecret, 'Pair-Setup-Controller-Sign-Salt', 'Pair-Setup-Controller-Sign-Info');

        if (!Ed25519.verify(Buffer.concat([iosDeviceX, controllerIdentifier, controllerPublicKey]), controllerSignature, controllerPublicKey)) {
            throw new AuthenticationError('Invalid controller signature.');
        }

        this.#controller = {
            identifier: controllerIdentifier.toString(),
            longTermPublicKey: controllerPublicKey
        };

        const accessoryIdentifier = Buffer.from(this.#identity.identifier);
        const accessoryX = deriveKey(sharedSecret, 'Pair-Setup-Accessory-Sign-Salt', 'Pair-Setup-Accessory-Sign-Info');
        const accessorySignature = Buffer.from(Ed25519.sign(Buffer.concat([accessoryX, accessoryIdentifier, this.#identity.publicKey]), this.#identity.secretKey));

        const innerTlv = TLV8.encode([
            [TLV8.Value.Identifier, accessoryIdentifier],
            [TLV8.Value.PublicKey, this.#identity.publicKey],
            [TLV8.Value.Signature, accessorySignature]
        ]);

        return TLV8.encode([
            [TLV8.Value.State, TLV8.State.M6],
            [TLV8.Value.EncryptedData, cipher.seal('PS-Msg06', innerTlv)]
        ]);
    }
}

/**
 * Answers HAP pair-verify as the accessory, M1 and M3 with M2 and M4. Once M3 verifies the
 * controller, {@link sharedSecret} feeds the channel key derivation.
 *
 * With a {@link PairResumeCache} it also answers a resume request (M1 with method 6) for a session
 * it remembers, in one round trip. For a session it does not know it answers with a pair-verify M2.
 */
export class PairVerifyServer {
    /** The pairing identifier of the verified controller, available after M3 or a resume. */
    get pairingId(): Buffer | undefined {
        return this.#pairingId;
    }

    /** Whether the last M1 resumed a session; the exchange is then done after one reply. */
    get resumed(): boolean {
        return this.#resumed;
    }

    /** The Curve25519 shared secret, available after M1, or the secret of the resumed session. */
    get sharedSecret(): Buffer | undefined {
        return this.#sharedSecret;
    }

    readonly #context: Context;
    readonly #identity: AccessoryIdentity;
    readonly #resolveController: ControllerResolver;
    readonly #resumeCache: PairResumeCache | undefined;
    readonly #useAes: boolean;
    #cipher: PairingCipher;
    #controllerPublicKey: Buffer;
    #ephemeralKeyPair: KeyPair;
    #pairingId: Buffer | undefined;
    #resumed = false;
    #sharedSecret: Buffer | undefined;

    constructor(context: Context, identity: AccessoryIdentity, resolveController: ControllerResolver, options: PairVerifyOptions = {}) {
        this.#context = context;
        this.#identity = identity;
        this.#resolveController = resolveController;
        this.#resumeCache = options.resumeCache;
        this.#useAes = options.useAes ?? false;
    }

    /**
     * Answers one pair-verify request with the next message.
     *
     * @throws {PairingError} If the request carries an unexpected state.
     * @throws {AuthenticationError} If the controller is unknown or its signature is wrong.
     */
    async handle(request: Buffer): Promise<Buffer> {
        const data = decodeTlv(this.#context, request);
        const state = data.get(TLV8.Value.State)?.[0];

        switch (state) {
            case TLV8.State.M1:
                return this.#m1(data);

            case TLV8.State.M3:
                return this.#m3(data);

            default:
                throw new PairingError(`Unexpected pair-verify state ${state}.`);
        }
    }

    async #m1(data: Map<number, Buffer>): Promise<Buffer> {
        this.#pairingId = undefined;
        this.#resumed = false;

        const method = data.get(TLV8.Value.Method)?.[0] ?? TLV8.Method.PairVerify;

        if (method === TLV8.Method.PairResume && this.#resumeCache) {
            const reply = this.#resume(this.#resumeCache, data);

            if (reply) {
                return reply;
            }
        } else if (method !== TLV8.Method.PairVerify) {
            throw new PairingError(`Unsupported pair-verify method ${method}.`);
        }

        this.#controllerPublicKey = data.get(TLV8.Value.PublicKey);
        this.#ephemeralKeyPair = Curve25519.generateKeyPair();

        const sharedSecret = Buffer.from(Curve25519.generateSharedSecKey(this.#ephemeralKeyPair.secretKey, this.#controllerPublicKey));
        const sessionKey = deriveKey(sharedSecret, 'Pair-Verify-Encrypt-Salt', 'Pair-Verify-Encrypt-Info');

        this.#sharedSecret = sharedSecret;
        this.#cipher = pairingCipher('Pair-Verify', sharedSecret, sessionKey, this.#useAes);

        const accessoryEphemeralPublicKey = Buffer.from(this.#ephemeralKeyPair.publicKey);
        const accessoryIdentifier = Buffer.from(this.#identity.identifier);
        const accessoryInfo = Buffer.concat([accessoryEphemeralPublicKey, accessoryIdentifier, this.#controllerPublicKey]);
        const accessorySignature = Buffer.from(Ed25519.sign(accessoryInfo, this.#identity.secretKey));

        const innerTlv = TLV8.encode([
            [TLV8.Value.Identifier, accessoryIdentifier],
            [TLV8.Value.Signature, accessorySignature]
        ]);

        return TLV8.encode([
            [TLV8.Value.State, TLV8.State.M2],
            [TLV8.Value.PublicKey, accessoryEphemeralPublicKey],
            [TLV8.Value.EncryptedData, this.#cipher.seal('PV-Msg02', innerTlv)]
        ]);
    }

    async #m3(data: Map<number, Buffer>): Promise<Buffer> {
        const inner = TLV8.decode(this.#cipher.open('PV-Msg03', data.get(TLV8.Value.EncryptedData)));
        const controllerIdentifier = inner.get(TLV8.Value.Identifier);
        const controllerSignature = inner.get(TLV8.Value.Signature);

        const longTermPublicKey = this.#resolveController(controllerIdentifier.toString());

        if (!longTermPublicKey) {
            throw new AuthenticationError('Unknown controller. Pair before verifying.');
        }

        const controllerInfo = Buffer.concat([this.#controllerPublicKey, controllerIdentifier, Buffer.from(this.#ephemeralKeyPair.publicKey)]);

        if (!Ed25519.verify(controllerInfo, controllerSignature, longTermPublicKey)) {
            throw new AuthenticationError('Invalid controller signature.');
        }

        this.#pairingId = controllerIdentifier;
        this.#resumeCache?.save(controllerIdentifier.toString(), verifySessionId(this.#sharedSecret), this.#sharedSecret);

        return TLV8.encode([
            [TLV8.Value.State, TLV8.State.M4]
        ]);
    }

    /**
     * Resumes a remembered session and returns the reply, or undefined when the session is unknown
     * or expired, so the request continues as a pair-verify M1.
     *
     * @throws {AuthenticationError} If the request does not decrypt with the session's secret.
     */
    #resume(cache: PairResumeCache, data: Map<number, Buffer>): Buffer | undefined {
        const requestedId = decodeSessionId(data.get(TLV8.Value.SessionID));
        const session = requestedId === undefined ? undefined : cache.findBySessionId(requestedId);

        if (!session) {
            this.#context.logger.debug(`Pair-resume of unknown session ${requestedId}, continuing with pair-verify.`);

            return undefined;
        }

        const controllerPublicKey = data.get(TLV8.Value.PublicKey);
        const encryptedData = data.get(TLV8.Value.EncryptedData);

        if (controllerPublicKey?.byteLength !== 32 || !encryptedData || encryptedData.byteLength < 16) {
            throw new PairingError('Invalid pair-resume request.');
        }

        const requestKey = deriveResumeKey(session.sharedSecret, controllerPublicKey, session.sessionId, 'Pair-Resume-Request-Info');

        try {
            pairingCipher('Pair-Verify', session.sharedSecret, requestKey, false).open('PR-Msg01', encryptedData);
        } catch {
            throw new AuthenticationError('Pair-resume request does not decrypt.');
        }

        cache.remove(session.sessionId);

        const sessionId = randomSessionId(randomBytes(8));
        const responseKey = deriveResumeKey(session.sharedSecret, controllerPublicKey, sessionId, 'Pair-Resume-Response-Info');
        const sealed = pairingCipher('Pair-Verify', session.sharedSecret, responseKey, false).seal('PR-Msg02', Buffer.alloc(0));
        const sharedSecret = deriveResumeKey(session.sharedSecret, controllerPublicKey, sessionId, 'Pair-Resume-Shared-Secret-Info');

        cache.save(session.peer, sessionId, sharedSecret);

        this.#pairingId = Buffer.from(session.peer);
        this.#resumed = true;
        this.#sharedSecret = sharedSecret;

        return TLV8.encode([
            [TLV8.Value.State, TLV8.State.M2],
            [TLV8.Value.Method, TLV8.Method.PairResume],
            [TLV8.Value.SessionID, encodeSessionId(sessionId)],
            [TLV8.Value.EncryptedData, sealed]
        ]);
    }
}

/** Generates an accessory identity with a random MAC-style identifier and a new Ed25519 key pair. */
export function generateAccessoryIdentity(): AccessoryIdentity {
    const keyPair = Ed25519.generateKeyPair();
    const identifier = Array.from(randomBytes(6)).map((byte) => byte.toString(16).padStart(2, '0').toUpperCase()).join(':');

    return {
        identifier,
        publicKey: Buffer.from(keyPair.publicKey),
        secretKey: Buffer.from(keyPair.secretKey)
    };
}
