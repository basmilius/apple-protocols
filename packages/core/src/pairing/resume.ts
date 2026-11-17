import { HKDF } from '../crypto';
import { deriveKey } from './cipher';

/** How long a resume session stays valid after the verify or resume that created it: 48 hours. */
export const PAIR_RESUME_TTL: number = 48 * 60 * 60 * 1000;

/** How many resume sessions a cache keeps before it drops the oldest. */
export const PAIR_RESUME_MAX_SESSIONS = 8;

/** One resumable session: the peer it belongs to, its id on the wire and the secret it continues from. */
export type PairResumeSession = {
    /** The accessory identifier on the controller side, the controller pairing id on the accessory side. */
    readonly peer: string;

    readonly sessionId: bigint;
    readonly sharedSecret: Buffer;

    /** Deadline on the `performance.now()` clock. */
    readonly expiresAt: number;
};

/** Options for a {@link PairResumeCache}. */
export type PairResumeCacheOptions = {
    /** Milliseconds a session stays resumable, {@link PAIR_RESUME_TTL} by default. */
    readonly ttl?: number;

    /** {@link PAIR_RESUME_MAX_SESSIONS} by default. */
    readonly maxSessions?: number;
};

/**
 * Remembers the sessions of earlier pair-verifies in memory, so a later connection can resume one
 * with a single round trip. One session per peer: a new verify or resume replaces the old one.
 */
export class PairResumeCache {
    readonly #maxSessions: number;
    readonly #sessions: PairResumeSession[] = [];
    readonly #ttl: number;

    constructor(options: PairResumeCacheOptions = {}) {
        this.#maxSessions = options.maxSessions ?? PAIR_RESUME_MAX_SESSIONS;
        this.#ttl = options.ttl ?? PAIR_RESUME_TTL;
    }

    /** The session for a peer, unless it expired. */
    findByPeer(peer: string): PairResumeSession | undefined {
        return this.#valid(this.#sessions.find((session) => session.peer === peer));
    }

    /** The session with this id, unless it expired. */
    findBySessionId(sessionId: bigint): PairResumeSession | undefined {
        return this.#valid(this.#sessions.find((session) => session.sessionId === sessionId));
    }

    /** Stores a session and replaces any earlier session of the same peer. */
    save(peer: string, sessionId: bigint, sharedSecret: Buffer): PairResumeSession {
        this.forget(peer);

        const session: PairResumeSession = {
            peer,
            sessionId,
            sharedSecret: Buffer.from(sharedSecret),
            expiresAt: performance.now() + this.#ttl
        };

        this.#sessions.push(session);

        while (this.#sessions.length > this.#maxSessions) {
            this.#sessions.shift();
        }

        return session;
    }

    /** Drops the session of a peer. */
    forget(peer: string): void {
        this.#remove((session) => session.peer === peer);
    }

    /** Drops the session with this id; an accessory does so once a resume used it. */
    remove(sessionId: bigint): void {
        this.#remove((session) => session.sessionId === sessionId);
    }

    clear(): void {
        this.#sessions.length = 0;
    }

    #remove(predicate: (session: PairResumeSession) => boolean): void {
        for (let index = this.#sessions.length - 1; index >= 0; index--) {
            if (predicate(this.#sessions[index])) {
                this.#sessions.splice(index, 1);
            }
        }
    }

    #valid(session: PairResumeSession | undefined): PairResumeSession | undefined {
        if (!session) {
            return undefined;
        }

        if (performance.now() >= session.expiresAt) {
            this.remove(session.sessionId);

            return undefined;
        }

        return session;
    }
}

/** The resume session id both sides derive from the shared secret of a pair-verify. */
export function verifySessionId(sharedSecret: Buffer): bigint {
    return deriveKey(sharedSecret, 'Pair-Verify-ResumeSessionID-Salt', 'Pair-Verify-ResumeSessionID-Info', 8).readBigUInt64LE(0);
}

/** A fresh resume session id, as the accessory picks one for every resume. */
export function randomSessionId(random: Buffer): bigint {
    return deriveKey(random, 'Pair-Resume-SessionID-Salt', 'Pair-Resume-SessionID-Info', 8).readBigUInt64LE(0);
}

/**
 * HKDF-SHA512 over the resume secret, salted with the controller's ephemeral public key and a
 * session id: the request key uses the old id, the response key and the next secret the new one.
 */
export function deriveResumeKey(sharedSecret: Buffer, controllerPublicKey: Buffer, sessionId: bigint, info: 'Pair-Resume-Request-Info' | 'Pair-Resume-Response-Info' | 'Pair-Resume-Shared-Secret-Info'): Buffer {
    const id = Buffer.alloc(8);
    id.writeBigUInt64LE(sessionId);

    return HKDF.derive({
        hash: 'sha512',
        key: sharedSecret,
        length: 32,
        salt: Buffer.concat([controllerPublicKey, id]),
        info: Buffer.from(info)
    });
}

/** A session id as a TLV8 value: little-endian in 1, 2, 4 or 8 bytes, the shortest that fits. */
export function encodeSessionId(sessionId: bigint): Buffer {
    const size = sessionId < 0x100n ? 1 : sessionId < 0x10000n ? 2 : sessionId < 0x100000000n ? 4 : 8;
    const buffer = Buffer.alloc(8);
    buffer.writeBigUInt64LE(sessionId);

    return buffer.subarray(0, size);
}

/** Reads a session id TLV8 value; undefined for a missing value or one of another length. */
export function decodeSessionId(value: Buffer | undefined): bigint | undefined {
    if (!value || ![1, 2, 4, 8].includes(value.byteLength)) {
        return undefined;
    }

    const buffer = Buffer.alloc(8);
    value.copy(buffer);

    return buffer.readBigUInt64LE(0);
}
