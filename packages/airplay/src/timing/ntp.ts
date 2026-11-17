import { createSocket, RemoteInfo, Socket } from 'node:dgram';
import { Logger } from '@apple-protocols/core';
import { NTP } from '@apple-protocols/core/encoding';

/**
 * NTP timing server for AirPlay audio synchronization.
 *
 * During audio streaming, Apple devices send NTP timing requests to sync their
 * clock with the controller. The server answers with the current wall-clock
 * time, from which the device derives the playback offset for multiroom audio.
 * It uses `Date.now()`, not the monotonic `process.hrtime`, because NTP
 * timestamps are anchored to the Unix epoch.
 */
export class TimingServer {
    /** The UDP port the timing server is listening on, or 0 if not yet bound. */
    get port(): number {
        return this.#port;
    }

    readonly #logger: Logger;
    readonly #socket: Socket;
    readonly #socket6: Socket;
    #port: number = 0;

    /** @param options.logger - Receives the errors of the server; a `timing-server` logger when omitted. */
    constructor(options: {readonly logger?: Logger} = {}) {
        this.#logger = options.logger ?? new Logger('timing-server');
        this.#socket = createSocket('udp4');
        this.#socket6 = createSocket({type: 'udp6', ipv6Only: true});

        this.onError = this.onError.bind(this);
        this.onMessage = this.onMessage.bind(this);

        this.#socket.on('error', this.onError);
        this.#socket.on('message', this.onMessage);
        this.#socket6.on('message', this.onMessage);
    }

    /** Closes the UDP sockets and resets the port. */
    close(): void {
        for (const socket of [this.#socket, this.#socket6]) {
            try {
                socket.close();
            } catch {
                // Socket may not be bound yet.
            }
        }

        this.#port = 0;
    }

    /**
     * Binds the UDP socket to a random free port and starts answering NTP
     * timing requests. Rejects when the socket fails to bind. An IPv6 socket
     * on the same port answers receivers on IPv6; without it IPv4 still works.
     */
    async listen(): Promise<void> {
        this.#port = await bind(this.#socket, 0);

        try {
            await bind(this.#socket6, this.#port);
            this.#socket6.on('error', this.onError);
        } catch (err) {
            this.#logger.debug(`Timing server has no IPv6 socket on port ${this.#port}`, err);
        }
    }

    onError(err: Error): void {
        this.#logger.error('Timing server error', err);
    }

    /**
     * Answers an NTP timing request. The reference timestamp echoes the send
     * time of the request; receive and send time are both now.
     */
    onMessage(data: Buffer, info: RemoteInfo): void {
        try {
            const request = NTP.decode(data);
            const ntp = NTP.now();
            const [receivedSeconds, receivedFraction] = NTP.parts(ntp);

            this.#logger.info(`Timing server ntp=${ntp} receivedSeconds=${receivedSeconds} receivedFraction=${receivedFraction}`);

            const response = NTP.encode({
                proto: request.proto,
                type: 0x53 | 0x80,
                seqno: request.seqno,
                padding: 0,
                reftime_sec: request.sendtime_sec,
                reftime_frac: request.sendtime_frac,
                recvtime_sec: receivedSeconds,
                recvtime_frac: receivedFraction,
                sendtime_sec: receivedSeconds,
                sendtime_frac: receivedFraction
            });

            const socket = info.family === 'IPv6' ? this.#socket6 : this.#socket;

            socket.send(response, info.port, info.address, err => {
                if (!err) {
                    return;
                }

                this.#logger.warn(`Timing server failed to send response to ${info.address}:${info.port}`, err);
            });
        } catch (err) {
            this.#logger.warn(`Timing server received malformed packet (${data.length} bytes) from ${info.address}:${info.port}`, err);
        }
    }
}

function bind(socket: Socket, port: number): Promise<number> {
    return new Promise<number>((resolve, reject) => {
        const onError = (err: Error) => {
            socket.removeListener('listening', onListening);
            reject(err);
        };

        const onListening = () => {
            socket.removeListener('error', onError);
            resolve(socket.address().port);
        };

        socket.once('error', onError);
        socket.once('listening', onListening);
        socket.bind(port);
    });
}
