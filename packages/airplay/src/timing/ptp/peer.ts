import { type Logger, waitFor } from '@apple-protocols/core';
import type { HeaderFields } from './header';
import { type AnnounceBody, encodeAnnounce, encodeDelayReq, encodeFollowUp, encodeSync, isBetterMaster } from './messages';
import { PtpTimeline } from './timeline';
import { ptpNow, ptpNowNs, type PtpTimestamp, toNanoseconds } from './timestamp';

/** Interval between Sync and FollowUp pairs, logInterval -3. */
const SYNC_INTERVAL_MS = 125;

/** Interval between Announce messages, logInterval -2, the macOS cadence. */
const ANNOUNCE_INTERVAL_MS = 250;

/** Interval between DelayReq messages as a slave, logInterval -3, the macOS cadence. */
const DELAY_REQ_INTERVAL_MS = 125;

/** A grandmaster that sends no Announce for this long is gone, and we lead again. */
const ANNOUNCE_TIMEOUT_MS = 4000;

/** How long we stay grandmaster before a stream may count on it; a receiver announces once a second. */
const MASTER_SETTLE_MS = 2500;

/** The longest a stream waits for the timeline to settle. */
const SETTLE_TIMEOUT_MS = 5000;

/** Sync origins of the grandmaster kept to recognize a DelayResp that refers to one. */
const SYNC_ORIGIN_COUNT = 16;

/**
 * Our role toward one peer.
 *
 * - `master`: we are the grandmaster, with the Sync and Announce cadences running.
 * - `slave`: the peer announced a better clock; we follow it with DelayReq.
 */
export type PtpRole = 'master' | 'slave';

/**
 * How the wait for a settled timeline ended.
 *
 * - `slave`: we follow a grandmaster and its offset is known.
 * - `master`: we lead, and the peer announced no better clock in time.
 * - `stopped`: the peer was removed, because its last session closed.
 * - `aborted`: the signal fired.
 * - `timeout`: neither happened within the settle timeout.
 */
export type PtpSettleResult = 'slave' | 'master' | 'stopped' | 'aborted' | 'timeout';

/** The PTP clock toward one receiver, as {@link PtpNode.peer} reports it. */
export type PtpPeerStatus = {
    readonly address: string;
    readonly role: PtpRole;

    /** Clock identity of the grandmaster in hex: the peer's or a third device's as a slave, ours as master. */
    readonly grandmaster: string;

    /** Path delay of the sample the offset comes from, in nanoseconds; null as master or before the first sample. */
    readonly delayNs: number | null;

    /** Offset samples in the filter; the offset counts as known from 12. */
    readonly samples: number;

    /** AirPlay sessions that use this peer. */
    readonly sessions: number;
};

/** What a peer needs from the node: our identity, the log and the two sockets. */
export type PtpPeerHost = {
    readonly clockIdentity: Buffer;
    readonly portIdentity: Buffer;
    readonly logger: Logger;
    sendEvent(message: Buffer, address: string, label: string, sent?: () => void): void;
    sendGeneral(message: Buffer, address: string, label: string): void;
};

/**
 * The PTP state toward one receiver. It starts as grandmaster and sends Sync and Announce to the
 * peer at the macOS rates. When the peer announces a better clock, such as a Sonos does, it stops
 * those, sends DelayReq to that peer and measures the offset to its clock, as a Mac does.
 */
export class PtpPeer {
    get address(): string {
        return this.#address;
    }

    get role(): PtpRole {
        return this.#role;
    }

    get timeline(): PtpTimeline {
        return this.#timeline;
    }

    get status(): PtpPeerStatus {
        const delay = this.#timeline.delay;

        return {
            address: this.#address,
            role: this.#role,
            grandmaster: this.#timeline.grandmasterIdentity.toString('hex'),
            delayNs: delay === null ? null : Number(delay),
            samples: this.#timeline.sampleCount,
            sessions: this.#users
        };
    }

    readonly #address: string;
    readonly #host: PtpPeerHost;
    readonly #timeline: PtpTimeline;
    #role: PtpRole = 'master';
    #stopped: boolean = false;
    #users: number = 0;
    #syncSequenceId: number = 0;
    #announceSequenceId: number = 0;
    #delayReqSequenceId: number = 0;
    #syncTimer?: NodeJS.Timeout;
    #announceTimer?: NodeJS.Timeout;
    #delayReqTimer?: NodeJS.Timeout;
    #masterSince: number = 0;
    #grandmasterPort?: Buffer;
    #lastAnnounceAt: number = 0;
    #pendingSync?: { sequenceId: number; receivedNs: bigint };
    #pendingDelayReq?: { sequenceId: number; sentNs: bigint };
    #syncOrigins: bigint[] = [];
    #delayRespOnSync: boolean = false;

    constructor(address: string, host: PtpPeerHost) {
        this.#address = address;
        this.#host = host;
        this.#timeline = new PtpTimeline(host.clockIdentity);
        this.#lead();
    }

    /** Counts one more session that uses this peer. */
    retain(): void {
        this.#users++;
    }

    /** Counts one session less; stops the peer when it was the last and returns whether it did. */
    release(): boolean {
        this.#users--;

        if (this.#users > 0) {
            return false;
        }

        this.stop();

        return true;
    }

    /** Stops the cadences for good; a stream that waits for the timeline gets `stopped`. */
    stop(): void {
        this.#stopTimers();
        this.#stopped = true;
    }

    /** Notes when a Sync of the grandmaster arrived; its FollowUp brings the origin. */
    onSync(header: HeaderFields, receivedNs: bigint): void {
        if (this.#role !== 'slave' || !this.#isGrandmaster(header.sourcePortIdentity)) {
            return;
        }

        this.#pendingSync = {sequenceId: header.sequenceId, receivedNs};
    }

    onFollowUp(header: HeaderFields, preciseOriginTimestamp: PtpTimestamp): void {
        const sync = this.#pendingSync;

        if (this.#role !== 'slave' || !sync || sync.sequenceId !== header.sequenceId || !this.#isGrandmaster(header.sourcePortIdentity)) {
            return;
        }

        const origin = toNanoseconds(preciseOriginTimestamp);

        this.#pendingSync = undefined;
        this.#syncOrigins.push(origin);

        if (this.#syncOrigins.length > SYNC_ORIGIN_COUNT) {
            this.#syncOrigins.shift();
        }

        this.#timeline.addSync(origin + scaledToNanoseconds(header.correctionField), sync.receivedNs);
    }

    onDelayResp(header: HeaderFields, receiveTimestamp: PtpTimestamp, requestingPortIdentity: Buffer): void {
        const request = this.#pendingDelayReq;

        if (this.#role !== 'slave' || !request || request.sequenceId !== header.sequenceId || !requestingPortIdentity.equals(this.#host.portIdentity)) {
            return;
        }

        this.#pendingDelayReq = undefined;

        const receivedNs = this.#delayRespReceiveTime(toNanoseconds(receiveTimestamp), scaledToNanoseconds(header.correctionField));

        if (receivedNs !== null) {
            this.#timeline.addDelay(request.sentNs, receivedNs);
        }
    }

    /** Follows the peer once it announces a better clock than ours, and keeps following it while it announces. */
    onAnnounce(header: HeaderFields, body: AnnounceBody): void {
        if (this.#role === 'slave' && this.#isGrandmaster(header.sourcePortIdentity)) {
            this.#lastAnnounceAt = performance.now();

            return;
        }

        if (this.#stopped || !isBetterMaster(body, this.#host.clockIdentity)) {
            return;
        }

        this.#host.logger.info(`Peer ${this.#address} announces a better clock ${body.grandmasterIdentity.toString('hex')}, following it`);

        this.#stopTimers();
        this.#role = 'slave';
        this.#grandmasterPort = Buffer.from(header.sourcePortIdentity);
        this.#lastAnnounceAt = performance.now();
        this.#pendingSync = undefined;
        this.#pendingDelayReq = undefined;
        this.#syncOrigins = [];
        this.#delayRespOnSync = false;
        this.#timeline.follow(Buffer.from(body.grandmasterIdentity));
        this.#delayReqTimer = setInterval(() => this.#sendDelayReq(), DELAY_REQ_INTERVAL_MS);
    }

    /**
     * Resolves once a stream can count on the timeline: as a slave once the offset is known, as
     * grandmaster once the peer had time to announce a better clock. Gives up waiting after
     * {@link SETTLE_TIMEOUT_MS}.
     */
    async settled(signal?: AbortSignal): Promise<PtpSettleResult> {
        const deadline = performance.now() + SETTLE_TIMEOUT_MS;

        while (performance.now() < deadline) {
            if (signal?.aborted) {
                return 'aborted';
            }

            if (this.#stopped) {
                return 'stopped';
            }

            if (this.#role === 'slave' && this.#timeline.isReady) {
                return 'slave';
            }

            if (this.#role === 'master' && performance.now() - this.#masterSince >= MASTER_SETTLE_MS) {
                return 'master';
            }

            await waitFor(50);
        }

        this.#host.logger.warn(`PTP timeline of ${this.#address} did not settle within ${SETTLE_TIMEOUT_MS} ms (role=${this.#role}, samples=${this.#timeline.sampleCount})`);

        return 'timeout';
    }

    /**
     * When the grandmaster received our DelayReq, on its clock. A Sonos follows IEEE 1588: the
     * receive time minus the correction. A HomePod puts the precise origin of its last Sync in the
     * receive time and the time since then in the correction, so the two add up. Once a receive
     * time equals a Sync origin, the grandmaster counts as one that adds.
     *
     * @returns Null for a receive time of zero, which a HomePod sends before its first Sync.
     */
    #delayRespReceiveTime(receiveNs: bigint, correctionNs: bigint): bigint | null {
        if (receiveNs === 0n) {
            return null;
        }

        if (!this.#delayRespOnSync && this.#syncOrigins.includes(receiveNs)) {
            this.#delayRespOnSync = true;
            this.#host.logger.debug(`Grandmaster ${this.#address} times its DelayResp from its last Sync`);
        }

        return this.#delayRespOnSync ? receiveNs + correctionNs : receiveNs - correctionNs;
    }

    #isGrandmaster(sourcePortIdentity: Buffer): boolean {
        return !!this.#grandmasterPort && sourcePortIdentity.equals(this.#grandmasterPort);
    }

    /** Becomes the grandmaster: our clock is the timeline, with the Sync and Announce cadences. */
    #lead(): void {
        this.#stopTimers();
        this.#role = 'master';
        this.#masterSince = performance.now();
        this.#grandmasterPort = undefined;
        this.#timeline.lead(this.#host.clockIdentity);
        this.#syncTimer = setInterval(() => this.#sendSyncAndFollowUp(), SYNC_INTERVAL_MS);
        this.#announceTimer = setInterval(() => this.#sendAnnounce(), ANNOUNCE_INTERVAL_MS);
    }

    #stopTimers(): void {
        clearInterval(this.#syncTimer);
        clearInterval(this.#announceTimer);
        clearInterval(this.#delayReqTimer);

        this.#syncTimer = undefined;
        this.#announceTimer = undefined;
        this.#delayReqTimer = undefined;
    }

    /** Sends a Sync and the FollowUp that carries the time it went out, as two-step PTP does. */
    #sendSyncAndFollowUp(): void {
        const sequenceId = this.#syncSequenceId = (this.#syncSequenceId + 1) & 0xFFFF;

        this.#host.sendEvent(encodeSync(sequenceId, this.#host.clockIdentity), this.#address, 'Sync', () => {
            this.#host.sendGeneral(encodeFollowUp(sequenceId, this.#host.clockIdentity, ptpNow()), this.#address, 'FollowUp');
        });
    }

    #sendAnnounce(): void {
        const sequenceId = this.#announceSequenceId = (this.#announceSequenceId + 1) & 0xFFFF;

        this.#host.sendGeneral(encodeAnnounce(sequenceId, this.#host.clockIdentity), this.#address, 'Announce');
    }

    /** Sends a DelayReq to the grandmaster and notes when it left. A grandmaster that stopped announcing is gone, and we lead again. */
    #sendDelayReq(): void {
        if (performance.now() - this.#lastAnnounceAt > ANNOUNCE_TIMEOUT_MS) {
            this.#host.logger.info(`Grandmaster ${this.#address} stopped announcing, leading again`);
            this.#lead();

            return;
        }

        const sequenceId = this.#delayReqSequenceId = (this.#delayReqSequenceId + 1) & 0xFFFF;

        this.#pendingDelayReq = {sequenceId, sentNs: ptpNowNs()};
        this.#host.sendEvent(encodeDelayReq(sequenceId, this.#host.clockIdentity), this.#address, 'DelayReq');
    }
}

/** Converts a PTP correction field, nanoseconds times 2^16, to whole nanoseconds. */
function scaledToNanoseconds(correction: bigint): bigint {
    return correction >> 16n;
}
