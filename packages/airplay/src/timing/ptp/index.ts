import { randomUUID } from 'node:crypto';
import { createSocket, type RemoteInfo, type Socket } from 'node:dgram';
import { ConnectionClosedError, Logger, SetupError } from '@apple-protocols/core';
import { clockIdentityFor } from './clockIdentity';
import { decodeMessage, encodeDelayResp, portIdentity, PtpMessageType } from './messages';
import { PtpPeer, type PtpPeerHost, type PtpPeerStatus, type PtpSettleResult } from './peer';
import type { PtpTimeline } from './timeline';
import { fromNanoseconds, ptpNowNs } from './timestamp';

export type { PtpPeerStatus, PtpRole, PtpSettleResult } from './peer';

/** IANA event port for PTP (Sync, DelayReq). */
const EVENT_PORT = 319;

/** IANA general port for PTP (FollowUp, DelayResp, Announce, Signaling). */
const GENERAL_PORT = 320;

/** What a session and its audio stream get from the node: the peer's timeline, the SETUP peer info and a wait until it settled. */
export type PtpClockLink = {
    readonly timeline: PtpTimeline;

    /** Our `timingPeerInfo`, the same in every SETUP of this node. */
    readonly peerInfo: Readonly<Record<string, unknown>>;

    settled(signal?: AbortSignal): Promise<PtpSettleResult>;
};

/** Package-internal: how a session attaches to a node without a public method for it. */
const attachers = new WeakMap<PtpNode, (address: string, localAddress: string, signal: AbortSignal) => Promise<PtpClockLink>>();

/**
 * Adds the receiver at `address` as a peer of the node, or counts one more session for it, and
 * removes it again once `signal` aborts and no other session uses it. Binds the node's sockets on
 * first use.
 *
 * @param localAddress - Our address toward the receiver; the clock identity comes from its interface.
 * @throws {ConnectionClosedError} When the signal aborted or the node was closed.
 */
export async function attachPtpPeer(node: PtpNode, address: string, localAddress: string, signal: AbortSignal): Promise<PtpClockLink> {
    return await attachers.get(node)(address, localAddress, signal);
}

/**
 * The IEEE 1588 (PTPv2) node of this process for AirPlay 2. It owns the two PTP sockets, which a
 * host can bind once, and keeps a clock per receiver, because every receiver is a clock of its own.
 * Toward each peer it starts as grandmaster and announces the clock a Mac announces, so a receiver
 * with a better clock, such as a Sonos, wins the best master selection; then it follows that
 * receiver and measures the offset to its clock. Audio timestamps go out on the clock of the
 * receiver they are for. Packets reach the peer by their sender address.
 *
 * Pass one node to every `connect()`; each session that uses PTP adds its receiver as a peer while
 * it lives. A session falls back on NTP when the node cannot bind its ports.
 */
export class PtpNode {
    /** UDP port for PTP event messages: 319, or 0 while not bound. */
    get eventPort(): number {
        return this.#eventPort;
    }

    /** UDP port for PTP general messages: 320, or 0 while not bound. */
    get generalPort(): number {
        return this.#generalPort;
    }

    /** Whether the node holds ports 319 and 320, so a session can use it. */
    get listening(): boolean {
        return this.#eventSocket !== undefined && this.#generalSocket !== undefined;
    }

    /** Our 8-byte EUI-64 clock identity; null until the first peer, whose interface it comes from. */
    get clockIdentity(): Buffer | null {
        return this.#host?.clockIdentity ?? null;
    }

    /** The receivers the node keeps a clock for. */
    get peers(): readonly PtpPeerStatus[] {
        return [...this.#peers.values()].map(peer => peer.status);
    }

    readonly #logger: Logger;
    readonly #peerId: string = randomUUID().toUpperCase();
    readonly #peers: Map<string, PtpPeer> = new Map();
    #host?: PtpPeerHost;
    #listening?: Promise<void>;
    #closed: boolean = false;
    #eventSocket?: Socket;
    #generalSocket?: Socket;
    #eventPort: number = 0;
    #generalPort: number = 0;

    /** @param options.logger - Receives the logs of the node; a `ptp` logger when omitted. */
    constructor(options: {readonly logger?: Logger} = {}) {
        this.#logger = options.logger ?? new Logger('ptp');

        this.onEventPacket = this.onEventPacket.bind(this);
        this.onGeneralPacket = this.onGeneralPacket.bind(this);
        this.onSocketError = this.onSocketError.bind(this);

        attachers.set(this, (address, localAddress, signal) => this.#attach(address, localAddress, signal));
    }

    /** The clock toward one receiver, or null when no session uses it. */
    peer(address: string): PtpPeerStatus | null {
        return this.#peers.get(address)?.status ?? null;
    }

    /**
     * Binds both PTP sockets to ports 319 and 320. Receivers send PTP to those ports only, so there
     * is no fallback: when either port cannot be bound, because the process lacks the privilege or
     * another process holds it, the node closes what it opened and the call rejects. A host has
     * one process that can hold them. A second call waits for the first; after a rejection the next
     * call tries again.
     *
     * @throws {SetupError} When port 319 or 320 cannot be bound.
     * @throws {ConnectionClosedError} When the node was closed.
     */
    async listen(): Promise<void> {
        if (this.#closed) {
            throw new ConnectionClosedError('This PTP node has closed.');
        }

        this.#listening ??= this.#bind();

        try {
            await this.#listening;
        } catch (err) {
            this.#listening = undefined;

            throw err;
        }
    }

    /** Stops every peer and closes both sockets. A closed node does not listen again. */
    close(): void {
        this.#closed = true;

        for (const peer of this.#peers.values()) {
            peer.stop();
        }

        this.#peers.clear();

        for (const socket of [this.#eventSocket, this.#generalSocket]) {
            try {
                socket?.close();
            } catch {
                // Socket may already be closed.
            }
        }

        this.#eventSocket = undefined;
        this.#generalSocket = undefined;
        this.#eventPort = 0;
        this.#generalPort = 0;
    }

    /** As grandmaster toward the sender it answers a DelayReq; a Sync goes to the peer that sent it. */
    onEventPacket(buf: Buffer, info: RemoteInfo): void {
        const receivedNs = ptpNowNs();
        const decoded = decodeMessage(buf);

        if (!decoded || !this.#host) {
            return;
        }

        const peer = this.#peers.get(info.address);

        if (decoded.type === PtpMessageType.Sync) {
            peer?.onSync(decoded.header, receivedNs);

            return;
        }

        if (decoded.type !== PtpMessageType.DelayReq || peer?.role === 'slave') {
            return;
        }

        const response = encodeDelayResp(decoded.header.sequenceId, this.#host.clockIdentity, fromNanoseconds(receivedNs), decoded.header.sourcePortIdentity);

        this.#host.sendGeneral(response, info.address, 'DelayResp');
    }

    /** An Announce, a FollowUp and a DelayResp go to the peer that sent it. */
    onGeneralPacket(buf: Buffer, info: RemoteInfo): void {
        const decoded = decodeMessage(buf);
        const peer = this.#peers.get(info.address);

        if (!decoded || !peer) {
            return;
        }

        switch (decoded.type) {
            case PtpMessageType.Announce:
                peer.onAnnounce(decoded.header, decoded.body);
                break;

            case PtpMessageType.FollowUp:
                peer.onFollowUp(decoded.header, decoded.body.preciseOriginTimestamp);
                break;

            case PtpMessageType.DelayResp:
                peer.onDelayResp(decoded.header, decoded.body.receiveTimestamp, decoded.body.requestingPortIdentity);
                break;
        }
    }

    /** Logs the error only; {@link close} owns the socket lifecycle. */
    onSocketError(err: Error): void {
        this.#logger.warn('PTP socket error', err);
    }

    async #attach(address: string, localAddress: string, signal: AbortSignal): Promise<PtpClockLink> {
        await this.listen();

        if (signal.aborted || this.#closed) {
            throw new ConnectionClosedError('AirPlay setup was interrupted.');
        }

        const host = this.#host ??= this.#createHost(clockIdentityFor(localAddress));
        let peer = this.#peers.get(address);

        if (!peer) {
            peer = new PtpPeer(address, host);
            this.#peers.set(address, peer);
            this.#logger.info(`Added peer ${address} on event=${this.#eventPort} general=${this.#generalPort}`);
        }

        const attached = peer;

        attached.retain();
        signal.addEventListener('abort', () => this.#detach(attached), {once: true});

        return {
            timeline: attached.timeline,
            peerInfo: {
                ID: this.#peerId,
                DeviceType: 0,
                SupportsClockPortMatchingOverride: true
            },
            settled: settleSignal => attached.settled(settleSignal)
        };
    }

    #detach(peer: PtpPeer): void {
        if (this.#peers.get(peer.address) !== peer || !peer.release()) {
            return;
        }

        this.#peers.delete(peer.address);
        this.#logger.info(`Removed peer ${peer.address}`);
    }

    async #bind(): Promise<void> {
        const eventSocket = await this.#bindSocket(EVENT_PORT, 'event');
        let generalSocket: Socket;

        try {
            generalSocket = await this.#bindSocket(GENERAL_PORT, 'general');
        } catch (err) {
            eventSocket.close();

            throw err;
        }

        // A close during the bind wins.
        if (this.#closed) {
            eventSocket.close();
            generalSocket.close();

            throw new ConnectionClosedError('This PTP node has closed.');
        }

        this.#eventSocket = eventSocket;
        this.#generalSocket = generalSocket;
        this.#eventPort = eventSocket.address().port;
        this.#generalPort = generalSocket.address().port;

        eventSocket.on('message', this.onEventPacket);
        eventSocket.on('error', this.onSocketError);
        generalSocket.on('message', this.onGeneralPacket);
        generalSocket.on('error', this.onSocketError);
    }

    async #bindSocket(port: number, label: string): Promise<Socket> {
        try {
            return await bindUdp(port);
        } catch (err) {
            const reason = (err as NodeJS.ErrnoException).code ?? (err as Error).message;

            throw new SetupError(`The PTP ${label} port ${port} cannot be bound (${reason}).`);
        }
    }

    #createHost(clockIdentity: Buffer): PtpPeerHost {
        const send = (socket: Socket | undefined, port: number, message: Buffer, address: string, label: string, sent?: () => void): void => {
            socket?.send(message, port, address, err => {
                if (err) {
                    this.#logger.warn(`${label} send failed to ${address}:${port}`, err);

                    return;
                }

                sent?.();
            });
        };

        return {
            clockIdentity,
            portIdentity: portIdentity(clockIdentity),
            logger: this.#logger,
            sendEvent: (message, address, label, sent) => send(this.#eventSocket, EVENT_PORT, message, address, label, sent),
            sendGeneral: (message, address, label) => send(this.#generalSocket, GENERAL_PORT, message, address, label)
        };
    }
}

function bindUdp(port: number): Promise<Socket> {
    return new Promise<Socket>((resolve, reject) => {
        const socket = createSocket('udp4');

        const onError = (err: Error): void => {
            socket.off('listening', onListening);
            reject(err);
        };

        const onListening = (): void => {
            socket.off('error', onError);
            resolve(socket);
        };

        socket.once('error', onError);
        socket.once('listening', onListening);
        socket.bind(port);
    });
}
