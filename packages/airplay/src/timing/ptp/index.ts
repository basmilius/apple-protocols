import { createSocket, type RemoteInfo, type Socket } from 'node:dgram';
import { Logger, waitFor } from '@apple-protocols/core';
import { generateClockIdentity } from './clockIdentity';
import {
    type AnnounceBody,
    decodeMessage,
    encodeAnnounce,
    encodeDelayReq,
    encodeDelayResp,
    encodeFollowUp,
    encodeSync,
    isBetterMaster,
    portIdentity,
    PtpMessageType
} from './messages';
import { PtpTimeline } from './timeline';
import { fromNanoseconds, ptpNow, ptpNowNs, toNanoseconds } from './timestamp';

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

/** IANA event port for PTP (Sync, DelayReq). */
const EVENT_PORT = 319;

/** IANA general port for PTP (FollowUp, DelayResp, Announce, Signaling). */
const GENERAL_PORT = 320;

/**
 * State of the PTP master.
 *
 * - `idle`: the sockets are not bound yet.
 * - `master`: grandmaster, with the Sync and Announce cadences running.
 * - `slave`: a peer announced a better clock; we follow it with DelayReq.
 * - `stopped`: stopped.
 */
export type PtpMasterState = 'idle' | 'master' | 'slave' | 'stopped';

/**
 * How the wait for a settled timeline ended.
 *
 * - `slave`: we follow a grandmaster and its offset is known.
 * - `master`: we lead, and no receiver announced a better clock in time.
 * - `stopped`: the master stopped.
 * - `aborted`: the signal fired.
 * - `timeout`: neither happened within the settle timeout.
 */
export type PtpSettleResult = 'slave' | 'master' | 'stopped' | 'aborted' | 'timeout';

/** What an audio stream needs from a {@link PtpMaster}: the timeline, and a wait until it settled. */
export type PtpClockLink = {
    readonly timeline: PtpTimeline;
    settled(signal?: AbortSignal): Promise<PtpSettleResult>;
};

/** Package-internal: the timeline of a master, without a public method for it. */
const links = new WeakMap<PtpMaster, PtpClockLink>();

/** The timeline and settle wait of a master, for the audio stream. */
export function ptpClockOf(master: PtpMaster): PtpClockLink {
    return links.get(master);
}

/**
 * IEEE 1588 (PTPv2) clock for AirPlay 2 audio.
 *
 * It starts as grandmaster: it binds the two PTP UDP ports, sends Sync and
 * Announce at the macOS rates and answers DelayReq with DelayResp. It
 * announces the clock a Mac announces, so a receiver with a better clock,
 * such as a Sonos, wins the best master selection. Then it stops its Sync and
 * Announce, sends DelayReq to that receiver and measures the offset to its
 * clock, as a Mac does. Audio timestamps then go out on the receiver's clock.
 */
export class PtpMaster {
    /** UDP port for PTP event messages: 319, or an ephemeral port as fallback. */
    get eventPort(): number {
        return this.#eventPort;
    }

    /** UDP port for PTP general messages: 320, or an ephemeral port as fallback. */
    get generalPort(): number {
        return this.#generalPort;
    }

    get state(): PtpMasterState {
        return this.#state;
    }

    /** Our 8-byte EUI-64 clock identity, as advertised to peers. */
    get clockIdentity(): Buffer {
        return this.#clockIdentity;
    }

    /** Number of Sync messages sent to the peer. */
    get syncsSent(): number {
        return this.#syncsSent;
    }

    /** Number of Announce messages sent to the peer. */
    get announcesSent(): number {
        return this.#announcesSent;
    }

    /** Number of DelayReq messages received from any peer. */
    get delayReqsReceived(): number {
        return this.#delayReqsReceived;
    }

    /** Number of DelayResp messages sent in reply. */
    get delayRespsSent(): number {
        return this.#delayRespsSent;
    }

    /** Number of Announce messages received from peers. */
    get announcesReceived(): number {
        return this.#announcesReceived;
    }

    readonly #logger: Logger;
    readonly #clockIdentity: Buffer;
    readonly #portIdentity: Buffer;
    readonly #peerAddress: string;
    readonly #timeline: PtpTimeline;
    #eventSocket?: Socket;
    #generalSocket?: Socket;
    #eventPort: number = 0;
    #generalPort: number = 0;
    #syncSequenceId: number = 0;
    #announceSequenceId: number = 0;
    #delayReqSequenceId: number = 0;
    #state: PtpMasterState = 'idle';
    #syncTimer?: NodeJS.Timeout;
    #announceTimer?: NodeJS.Timeout;
    #delayReqTimer?: NodeJS.Timeout;
    #masterSince: number = 0;
    #grandmasterAddress?: string;
    #grandmasterPort?: Buffer;
    #lastAnnounceAt: number = 0;
    #pendingSync?: { sequenceId: number; receivedNs: bigint };
    #pendingDelayReq?: { sequenceId: number; sentNs: bigint };
    #syncOrigins: bigint[] = [];
    #delayRespOnSync: boolean = false;
    #syncsSent: number = 0;
    #announcesSent: number = 0;
    #delayReqsReceived: number = 0;
    #delayRespsSent: number = 0;
    #announcesReceived: number = 0;

    /**
     * @param peerAddress - IPv4 address of the receiver, the destination of Sync, FollowUp and Announce.
     */
    constructor(peerAddress: string) {
        this.#logger = new Logger('ptp-master');
        this.#clockIdentity = generateClockIdentity();
        this.#portIdentity = portIdentity(this.#clockIdentity);
        this.#peerAddress = peerAddress;
        this.#timeline = new PtpTimeline(this.#clockIdentity);

        this.onEventPacket = this.onEventPacket.bind(this);
        this.onGeneralPacket = this.onGeneralPacket.bind(this);
        this.onEventError = this.onEventError.bind(this);
        this.onGeneralError = this.onGeneralError.bind(this);

        links.set(this, {
            timeline: this.#timeline,
            settled: signal => this.#settled(signal)
        });
    }

    /**
     * Binds both PTP sockets and starts acting as the grandmaster. It prefers
     * the privileged ports 319 and 320 and falls back to ephemeral ports on
     * `EACCES`, so it runs on Linux without root. Some HomePods reject PTP on
     * non-standard ports.
     *
     * @returns The bound event and general ports.
     */
    async start(): Promise<{ eventPort: number; generalPort: number }> {
        if (this.#state !== 'idle') {
            return {
                eventPort: this.#eventPort,
                generalPort: this.#generalPort
            };
        }

        this.#eventSocket = await this.#bindSocket(EVENT_PORT, 'event');
        this.#generalSocket = await this.#bindSocket(GENERAL_PORT, 'general');

        this.#eventPort = this.#eventSocket.address().port;
        this.#generalPort = this.#generalSocket.address().port;

        this.#eventSocket.on('message', this.onEventPacket);
        this.#eventSocket.on('error', this.onEventError);
        this.#generalSocket.on('message', this.onGeneralPacket);
        this.#generalSocket.on('error', this.onGeneralError);

        this.#lead();

        this.#logger.info(`Started on event=${this.#eventPort} general=${this.#generalPort} peer=${this.#peerAddress}`);

        return {
            eventPort: this.#eventPort,
            generalPort: this.#generalPort
        };
    }

    /**
     * Stops the cadence timers and closes both sockets. Safe to call more than once.
     */
    stop(): void {
        this.#stopTimers();

        try {
            this.#eventSocket?.close();
        } catch {
            // Socket may already be closed.
        }

        try {
            this.#generalSocket?.close();
        } catch {
            // Socket may already be closed.
        }

        this.#eventSocket = undefined;
        this.#generalSocket = undefined;
        this.#state = 'stopped';
    }

    /**
     * Handles the event port: as grandmaster it answers a DelayReq with a
     * DelayResp, as a slave it notes when a Sync of the grandmaster arrived.
     */
    onEventPacket(buf: Buffer, info: RemoteInfo): void {
        const receivedNs = ptpNowNs();
        const decoded = decodeMessage(buf);

        if (!decoded) {
            return;
        }

        if (decoded.type === PtpMessageType.Sync && this.#state === 'slave' && this.#isGrandmaster(decoded.header.sourcePortIdentity)) {
            this.#pendingSync = {sequenceId: decoded.header.sequenceId, receivedNs};

            return;
        }

        if (decoded.type !== PtpMessageType.DelayReq || this.#state !== 'master') {
            return;
        }

        this.#delayReqsReceived++;

        const response = encodeDelayResp(
            decoded.header.sequenceId,
            this.#clockIdentity,
            fromNanoseconds(receivedNs),
            decoded.header.sourcePortIdentity
        );

        this.#generalSocket?.send(response, GENERAL_PORT, info.address, err => {
            if (err) {
                this.#logger.warn(`DelayResp send failed to ${info.address}:${GENERAL_PORT}`, err);

                return;
            }

            this.#delayRespsSent++;
        });
    }

    /**
     * Handles the general port: an Announce runs the best master selection, a
     * FollowUp and a DelayResp of the grandmaster feed the offset.
     */
    onGeneralPacket(buf: Buffer, info: RemoteInfo): void {
        const decoded = decodeMessage(buf);

        if (!decoded) {
            return;
        }

        switch (decoded.type) {
            case PtpMessageType.Announce:
                this.#onAnnounce(decoded.header.sourcePortIdentity, decoded.body, info.address);
                break;

            case PtpMessageType.FollowUp: {
                const sync = this.#pendingSync;

                if (this.#state !== 'slave' || !sync || sync.sequenceId !== decoded.header.sequenceId || !this.#isGrandmaster(decoded.header.sourcePortIdentity)) {
                    return;
                }

                const origin = toNanoseconds(decoded.body.preciseOriginTimestamp);

                this.#pendingSync = undefined;
                this.#syncOrigins.push(origin);

                if (this.#syncOrigins.length > SYNC_ORIGIN_COUNT) {
                    this.#syncOrigins.shift();
                }

                this.#timeline.addSync(origin + scaledToNanoseconds(decoded.header.correctionField), sync.receivedNs);
                break;
            }

            case PtpMessageType.DelayResp: {
                const request = this.#pendingDelayReq;

                if (this.#state !== 'slave' || !request || request.sequenceId !== decoded.header.sequenceId || !decoded.body.requestingPortIdentity.equals(this.#portIdentity)) {
                    return;
                }

                this.#pendingDelayReq = undefined;

                const receivedNs = this.#delayRespReceiveTime(toNanoseconds(decoded.body.receiveTimestamp), scaledToNanoseconds(decoded.header.correctionField));

                if (receivedNs !== null) {
                    this.#timeline.addDelay(request.sentNs, receivedNs);
                }

                break;
            }
        }
    }

    /** Logs the error only; {@link stop} owns the socket lifecycle. */
    onEventError(err: Error): void {
        this.#logger.warn('Event socket error', err);
    }

    /** Logs the error only; {@link stop} owns the socket lifecycle. */
    onGeneralError(err: Error): void {
        this.#logger.warn('General socket error', err);
    }

    /**
     * Follows a peer that announces a better clock than ours, and keeps
     * following it while it announces.
     */
    #onAnnounce(sourcePortIdentity: Buffer, body: AnnounceBody, address: string): void {
        this.#announcesReceived++;

        if (this.#state === 'slave' && this.#isGrandmaster(sourcePortIdentity)) {
            this.#lastAnnounceAt = performance.now();

            return;
        }

        if (this.#state === 'stopped' || this.#state === 'idle' || !isBetterMaster(body, this.#clockIdentity)) {
            return;
        }

        this.#logger.info(`Peer ${address} announces a better clock ${body.grandmasterIdentity.toString('hex')}, following it`);

        this.#stopTimers();
        this.#state = 'slave';
        this.#grandmasterAddress = address;
        this.#grandmasterPort = Buffer.from(sourcePortIdentity);
        this.#lastAnnounceAt = performance.now();
        this.#pendingSync = undefined;
        this.#pendingDelayReq = undefined;
        this.#syncOrigins = [];
        this.#delayRespOnSync = false;
        this.#timeline.follow(Buffer.from(body.grandmasterIdentity));
        this.#delayReqTimer = setInterval(() => this.#sendDelayReq(), DELAY_REQ_INTERVAL_MS);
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
            this.#logger.debug(`Grandmaster ${this.#grandmasterAddress} times its DelayResp from its last Sync`);
        }

        return this.#delayRespOnSync ? receiveNs + correctionNs : receiveNs - correctionNs;
    }

    #isGrandmaster(sourcePortIdentity: Buffer): boolean {
        return !!this.#grandmasterPort && sourcePortIdentity.equals(this.#grandmasterPort);
    }

    /** Becomes the grandmaster: our clock is the timeline, with the Sync and Announce cadences. */
    #lead(): void {
        this.#stopTimers();
        this.#state = 'master';
        this.#masterSince = performance.now();
        this.#grandmasterAddress = undefined;
        this.#grandmasterPort = undefined;
        this.#timeline.lead(this.#clockIdentity);
        this.#syncTimer = setInterval(() => this.#sendSyncAndFollowUp(), SYNC_INTERVAL_MS);
        this.#announceTimer = setInterval(() => this.#sendAnnounce(), ANNOUNCE_INTERVAL_MS);
    }

    /**
     * Resolves once a stream can count on the timeline: as a slave once the
     * offset is known, as grandmaster once a receiver had time to announce a
     * better clock. Gives up waiting after {@link SETTLE_TIMEOUT_MS}.
     */
    async #settled(signal?: AbortSignal): Promise<PtpSettleResult> {
        const deadline = performance.now() + SETTLE_TIMEOUT_MS;

        while (performance.now() < deadline) {
            if (signal?.aborted) {
                return 'aborted';
            }

            if (this.#state === 'slave' && this.#timeline.isReady) {
                return 'slave';
            }

            if (this.#state === 'master' && performance.now() - this.#masterSince >= MASTER_SETTLE_MS) {
                return 'master';
            }

            if (this.#state === 'stopped') {
                return 'stopped';
            }

            await waitFor(50);
        }

        this.#logger.warn(`PTP timeline did not settle within ${SETTLE_TIMEOUT_MS} ms (state=${this.#state}, samples=${this.#timeline.sampleCount})`);

        return 'timeout';
    }

    #stopTimers(): void {
        clearInterval(this.#syncTimer);
        clearInterval(this.#announceTimer);
        clearInterval(this.#delayReqTimer);

        this.#syncTimer = undefined;
        this.#announceTimer = undefined;
        this.#delayReqTimer = undefined;
    }

    /**
     * Binds `preferredPort` (319 or 320) and falls back to an ephemeral port on `EACCES`.
     *
     * @param label - Names the socket in log messages.
     */
    #bindSocket(preferredPort: number, label: string): Promise<Socket> {
        return new Promise<Socket>((resolve, reject) => {
            const socket = createSocket('udp4');

            const cleanup = () => {
                socket.removeListener('error', onError);
                socket.removeListener('listening', onListening);
            };

            const onError = (err: NodeJS.ErrnoException) => {
                cleanup();

                if (err.code === 'EACCES') {
                    this.#logger.warn(`Privileged ${label} port ${preferredPort} not available, falling back to ephemeral port. Some HomePods may reject PTP on non-standard ports.`);
                    this.#bindEphemeral(label).then(resolve, reject);

                    return;
                }

                reject(err);
            };

            const onListening = () => {
                cleanup();
                resolve(socket);
            };

            socket.once('error', onError);
            socket.once('listening', onListening);
            socket.bind(preferredPort);
        });
    }

    /**
     * Binds a new UDP socket to an ephemeral port.
     *
     * @param label - Names the socket in log messages.
     */
    #bindEphemeral(label: string): Promise<Socket> {
        return new Promise<Socket>((resolve, reject) => {
            const socket = createSocket('udp4');

            const cleanup = () => {
                socket.removeListener('error', onError);
                socket.removeListener('listening', onListening);
            };

            const onError = (err: Error) => {
                cleanup();
                reject(err);
            };

            const onListening = () => {
                cleanup();
                this.#logger.warn(`Bound ${label} socket to ephemeral port ${socket.address().port}`);
                resolve(socket);
            };

            socket.once('error', onError);
            socket.once('listening', onListening);
            socket.bind(0);
        });
    }

    /**
     * Sends a Sync on the event port and the matching FollowUp on the general
     * port. In two-step PTP, the FollowUp carries the time the Sync went out.
     */
    #sendSyncAndFollowUp(): void {
        if (!this.#eventSocket || !this.#generalSocket) {
            return;
        }

        const sequenceId = this.#syncSequenceId = (this.#syncSequenceId + 1) & 0xFFFF;
        const sync = encodeSync(sequenceId, this.#clockIdentity);

        this.#eventSocket.send(sync, EVENT_PORT, this.#peerAddress, err => {
            if (err) {
                this.#logger.warn(`Sync send failed`, err);

                return;
            }

            this.#syncsSent++;

            const t1 = ptpNow();
            const followUp = encodeFollowUp(sequenceId, this.#clockIdentity, t1);

            this.#generalSocket?.send(followUp, GENERAL_PORT, this.#peerAddress, followUpErr => {
                if (!followUpErr) {
                    return;
                }

                this.#logger.warn(`FollowUp send failed`, followUpErr);
            });
        });
    }

    #sendAnnounce(): void {
        if (!this.#generalSocket) {
            return;
        }

        const sequenceId = this.#announceSequenceId = (this.#announceSequenceId + 1) & 0xFFFF;
        const announce = encodeAnnounce(sequenceId, this.#clockIdentity);

        this.#generalSocket.send(announce, GENERAL_PORT, this.#peerAddress, err => {
            if (err) {
                this.#logger.warn(`Announce send failed`, err);

                return;
            }

            this.#announcesSent++;
        });
    }

    /**
     * Sends a DelayReq to the grandmaster and notes when it left. A grandmaster
     * that stopped announcing is gone, and we lead again.
     */
    #sendDelayReq(): void {
        if (!this.#eventSocket || !this.#grandmasterAddress) {
            return;
        }

        if (performance.now() - this.#lastAnnounceAt > ANNOUNCE_TIMEOUT_MS) {
            this.#logger.info(`Grandmaster ${this.#grandmasterAddress} stopped announcing, leading again`);
            this.#lead();

            return;
        }

        const sequenceId = this.#delayReqSequenceId = (this.#delayReqSequenceId + 1) & 0xFFFF;
        const request = encodeDelayReq(sequenceId, this.#clockIdentity);

        this.#pendingDelayReq = {sequenceId, sentNs: ptpNowNs()};

        this.#eventSocket.send(request, EVENT_PORT, this.#grandmasterAddress, err => {
            if (err) {
                this.#logger.warn(`DelayReq send failed`, err);
            }
        });
    }
}

/** Converts a PTP correction field, nanoseconds times 2^16, to whole nanoseconds. */
function scaledToNanoseconds(correction: bigint): bigint {
    return correction >> 16n;
}
