import { connect, createServer, type Server, type Socket } from 'node:net';
import { generateActiveRemoteId, generateDacpId, generateSessionId } from '@apple-protocols/airplay';
import { buildResponse } from '@apple-protocols/airplay/rtsp';
import { HKDF } from '@apple-protocols/core/crypto';
import { type DiscoveryResult, MdnsResponder } from '@apple-protocols/core/discovery';
import { Plist } from '@apple-protocols/core/encoding';
import { type AccessoryCredentials, type AccessoryIdentity, PairSetupServer, PairVerify, PairVerifyServer } from '@apple-protocols/core/pairing';
import type { Context } from '@apple-protocols/core/transport';
import { listen, type ProtocolProxy } from '../core/protocolProxy';
import type { ProxyTap } from '../core/tap';
import type { ProxyStore } from '../store';
import { DataChannelServer, EventChannelServer } from './channelServer';
import { ControlConnection, type ControlMessage } from './controlConnection';
import { proxyIdentity, proxyInfo, proxyTxt, toArrayBuffer, type ProxyIdentity } from './identity';

const SERVICE_TYPE = '_airplay._tcp.local';

/** The proxy answers these itself and never relays them. */
const PAIRING_PATHS = ['/pair-pin-start', '/pair-setup', '/pair-verify'];

export type AirPlayProxyOptions = {
    /** Tags the logs and the tapped traffic, normally with the id of the device relayed to. */
    readonly context: Context;
    readonly device: DiscoveryResult;
    readonly credentials: AccessoryCredentials;
    readonly store: ProxyStore;
    readonly tap: ProxyTap;
    readonly pin: string;
    readonly listenPort: number;
    readonly instanceName: string;
};

/**
 * Man-in-the-middle proxy for AirPlay. It advertises itself as a receiver, answers the HAP pairing of
 * the controller on the `/pair-*` endpoints and connects to the device with the stored credentials. It
 * relays and logs the decrypted RTSP traffic, plus the event and data channels from SETUP. Audio and
 * timing are not relayed.
 */
export class AirPlayProxy implements ProtocolProxy {
    readonly name = 'airplay';

    readonly #context: Context;
    readonly #options: AirPlayProxyOptions;
    #responder?: MdnsResponder;
    #server?: Server;

    constructor(options: AirPlayProxyOptions) {
        this.#context = options.context;
        this.#options = options;
    }

    /** @throws {Error} When the port cannot be bound, such as `EADDRINUSE`. */
    async start(): Promise<void> {
        const identity = this.#options.store.accessoryIdentity(`airplay:${this.#options.device.id}`);
        const proxy = proxyIdentity(identity, this.#options.instanceName);
        const host = `${sanitize(this.#options.instanceName)}.local`;

        this.#server = createServer(socket => {
            this.#context.logger.info('[proxy]', `Controller connected from ${socket.remoteAddress}`);
            new AirPlaySession(this.#context, this.#options, identity, proxy).start(socket);
        });

        await listen(this.#server, this.#options.listenPort);

        this.#responder = new MdnsResponder(this.#context.logger, {
            instance: this.#options.instanceName,
            type: SERVICE_TYPE,
            host,
            port: this.#options.listenPort,
            txt: proxyTxt(proxy, this.#options.device.txt ?? {})
        });
        this.#responder.start();

        this.#context.logger.info('[proxy]', `Listening for AirPlay controllers on port ${this.#options.listenPort}. Pair with PIN ${this.#options.pin}.`);
    }

    async stop(): Promise<void> {
        this.#responder?.stop();
        this.#server?.close();
    }
}

/** Relays the control channel of one controller to the device. */
class AirPlaySession {
    readonly #context: Context;
    readonly #options: AirPlayProxyOptions;
    readonly #proxy: ProxyIdentity;
    readonly #pairServer: PairSetupServer;
    readonly #verifyServer: PairVerifyServer;
    readonly #deviceHeaders: Record<string, string>;

    #controller?: ControlConnection;
    #device?: ControlConnection;
    #deviceReady: Promise<void>;
    #resolveDeviceReady: () => void;
    #rejectDeviceReady: (reason: Error) => void;
    #deviceQueue: Promise<unknown> = Promise.resolve();
    #deviceCSeq = 0;
    #controllerSharedSecret?: Buffer;
    #deviceSharedSecret?: Buffer;
    #devicePending?: (message: ControlMessage) => void;
    #channels: (EventChannelServer | DataChannelServer)[] = [];

    /**
     * @param identity - What the proxy pairs with the controller as.
     * @param proxy - What the proxy shows the controller in `/info`, the same as in its TXT record.
     */
    constructor(context: Context, options: AirPlayProxyOptions, identity: AccessoryIdentity, proxy: ProxyIdentity) {
        this.#context = context;
        this.#options = options;
        this.#proxy = proxy;
        this.#pairServer = new PairSetupServer(context, identity, options.pin);
        this.#verifyServer = new PairVerifyServer(context, identity, pairingId => options.store.controller(pairingId));

        this.#deviceHeaders = {
            'Active-Remote': generateActiveRemoteId(),
            'DACP-ID': generateDacpId(),
            'User-Agent': 'AirPlay/779.32.1',
            'X-Apple-ProtocolVersion': '1',
            'X-Apple-Session-ID': generateSessionId()
        };

        this.#deviceReady = new Promise<void>((resolve, reject) => {
            this.#resolveDeviceReady = resolve;
            this.#rejectDeviceReady = reject;
        });

        // A session that never reaches the device must not report an unhandled rejection.
        this.#deviceReady.catch(() => undefined);
    }

    /** Takes the socket of the controller and connects to the device. */
    start(socket: Socket): void {
        const controller = new ControlConnection(this.#context, socket, 'server');
        this.#controller = controller;

        controller.onMessage(message => this.#onControllerMessage(message));
        controller.on('close', () => this.#teardown());
        controller.on('error', error => {
            this.#context.logger.warn('[proxy]', 'Controller connection failed.', error.message);
            this.#teardown();
        });

        this.#connectDevice().catch(error => {
            this.#context.logger.error('[proxy]', 'Could not connect to or pair-verify with the device.', error);
            this.#teardown();
        });
    }

    /** Answers a pairing request itself and relays everything else to the device. */
    async #onControllerMessage(message: ControlMessage): Promise<void> {
        if (message.kind !== 'request') {
            return;
        }

        const {request, raw} = message;
        const basePath = request.path.split('?')[0];

        if (PAIRING_PATHS.includes(basePath)) {
            await this.#handlePairing(message);

            return;
        }

        this.#options.tap.record('controller->device', 0, {method: request.method, path: request.path, headers: request.headers, body: describeBody(request.body)}, raw, Date.now());

        const response = await this.#relayToDevice(raw);

        if (response) {
            let outRaw = response.raw;

            if (request.method === 'SETUP') {
                outRaw = await this.#interceptSetup(message, response);
            } else if (basePath === '/info') {
                outRaw = this.#interceptInfo(response);
            }

            this.#options.tap.record('device->controller', 0, {status: response.status, statusText: response.statusText, body: describeBody(response.body)}, outRaw, Date.now());
            this.#controller?.send(outRaw);
        }
    }

    /**
     * Starts a local server for each event and data channel the device assigned in its SETUP response
     * and puts the local ports in the response for the controller. Returns the original bytes when the
     * shared secrets are not ready or nothing changed.
     *
     * @param request - Carries the data stream seed.
     */
    async #interceptSetup(request: ControlMessage, response: Extract<ControlMessage, {kind: 'response'}>): Promise<Buffer> {
        const controllerSharedSecret = this.#controllerSharedSecret;

        if (request.kind !== 'request' || !controllerSharedSecret || !this.#deviceSharedSecret || response.body.byteLength === 0) {
            return response.raw;
        }

        const deviceSharedSecret = this.#deviceSharedSecret;

        try {
            const plist = Plist.parse(toArrayBuffer(response.body)) as any;
            let changed = false;

            if (typeof plist.eventPort === 'number' && plist.eventPort !== 0) {
                const server = new EventChannelServer(this.#context, this.#options.device.address, plist.eventPort & 0xFFFF, controllerSharedSecret, deviceSharedSecret, this.#options.tap);

                plist.eventPort = await server.listen();
                this.#channels.push(server);
                changed = true;
            }

            if (Array.isArray(plist.streams)) {
                const requestPlist = request.request.body.byteLength > 0 ? Plist.parse(toArrayBuffer(request.request.body)) as any : undefined;

                for (let index = 0; index < plist.streams.length; index++) {
                    const stream = plist.streams[index];

                    if (stream && typeof stream.dataPort === 'number' && stream.dataPort !== 0) {
                        const seed = requestPlist?.streams?.[index]?.seed ?? requestPlist?.streams?.[0]?.seed;
                        const server = new DataChannelServer(this.#context, this.#options.device.address, stream.dataPort & 0xFFFF, controllerSharedSecret, deviceSharedSecret, seed, this.#options.tap);

                        stream.dataPort = await server.listen();
                        this.#channels.push(server);
                        changed = true;
                    }
                }
            }

            if (!changed) {
                return response.raw;
            }

            this.#context.logger.info('[proxy]', 'Rewrote the SETUP response to relay the event and data channels.');

            const headers = Object.fromEntries(response.headers.entries());
            delete headers['content-length'];

            return buildResponse({
                status: response.status,
                statusText: response.statusText,
                headers,
                body: Buffer.from(Plist.serialize(plist)),
                protocol: requestProtocol(response.raw)
            });
        } catch (error) {
            this.#context.logger.warn('[proxy]', 'Could not rewrite the SETUP response, passing it through as is.', (error as Error).message);

            return response.raw;
        }
    }

    /**
     * Puts the identity of the proxy in the `/info` response, so the controller sees the proxy as its own
     * receiver instead of recognizing the device and streaming to it directly.
     */
    #interceptInfo(response: Extract<ControlMessage, {kind: 'response'}>): Buffer {
        if (response.status !== 200 || response.body.byteLength === 0) {
            return response.raw;
        }

        try {
            const plist = Plist.parse(toArrayBuffer(response.body));

            if (!plist || typeof plist !== 'object' || Array.isArray(plist) || plist instanceof ArrayBuffer || plist instanceof Date) {
                throw new Error('The body is not a dictionary.');
            }

            const headers = Object.fromEntries(response.headers.entries());
            delete headers['content-length'];

            return buildResponse({
                status: response.status,
                statusText: response.statusText,
                headers,
                body: Buffer.from(Plist.serialize(proxyInfo(this.#proxy, plist))),
                protocol: requestProtocol(response.raw)
            });
        } catch (error) {
            this.#context.logger.warn('[proxy]', 'Could not rewrite the /info response, passing it through as is.', (error as Error).message);

            return response.raw;
        }
    }

    /** Answers a pairing request of the controller with the server side of HAP pairing. */
    async #handlePairing(message: ControlMessage): Promise<void> {
        if (message.kind !== 'request') {
            return;
        }

        const {request, raw} = message;
        const basePath = request.path.split('?')[0];
        const protocol = requestProtocol(raw);
        const cseq = request.headers['CSeq'];

        if (basePath === '/pair-pin-start') {
            // A transient pairing (`X-Apple-HKP: 4`) also starts here; it uses the fixed code and shows no PIN.
            const notice = request.headers['X-Apple-HKP'] === '4'
                ? 'Controller is starting a transient pairing.'
                : `Controller is pairing. Enter PIN ${this.#options.pin} on the controller.`;

            this.#context.logger.info('[proxy]', notice);
            this.#controller?.send(buildResponse({status: 200, statusText: 'OK', protocol, headers: cseq ? {CSeq: cseq} : {}}));

            return;
        }

        const tlv = basePath === '/pair-setup'
            ? await this.#pairServer.handle(request.body)
            : await this.#verifyServer.handle(request.body);

        if (basePath === '/pair-setup') {
            const controllerInfo = this.#pairServer.controller;

            if (controllerInfo) {
                this.#options.store.rememberController(controllerInfo.identifier, controllerInfo.longTermPublicKey);
            }
        }

        this.#controller?.send(buildResponse({
            status: 200,
            statusText: 'OK',
            protocol,
            headers: {'Content-Type': 'application/octet-stream', ...(cseq ? {CSeq: cseq} : {})},
            body: tlv
        }));

        // The reply above leaves in plaintext; encryption starts with the next message.
        if (basePath === '/pair-setup' && this.#pairServer.transient && this.#pairServer.sharedSecret) {
            this.#encryptController(this.#pairServer.sharedSecret);
            this.#context.logger.info('[proxy]', 'Controller transient pair-setup complete, control channel encrypted.');
        }

        if (basePath === '/pair-verify' && this.#verifyServer.pairingId && this.#verifyServer.sharedSecret) {
            this.#encryptController(this.#verifyServer.sharedSecret);
            this.#context.logger.info('[proxy]', 'Controller pair-verify complete, control channel encrypted.');
        }
    }

    /**
     * Encrypts the control channel of the controller and keeps the secret for the event and data
     * channels. The keys are named from the controller's side, so the proxy reads with the write key.
     */
    #encryptController(sharedSecret: Buffer): void {
        const {readKey, writeKey} = HKDF.deriveEncryptionKeys(sharedSecret, 'Control-Salt', 'Control-Write-Encryption-Key', 'Control-Read-Encryption-Key');

        this.#controllerSharedSecret = sharedSecret;
        this.#controller?.enableEncryption(readKey, writeKey);
    }

    /** Pair-verifies with the device as an AirPlay client, then releases the requests that waited for it. */
    async #connectDevice(): Promise<void> {
        const socket = connect({host: this.#options.device.address, port: this.#options.device.service.port});
        const device = new ControlConnection(this.#context, socket, 'client');
        this.#device = device;

        await new Promise<void>((resolve, reject) => {
            socket.once('connect', resolve);
            socket.once('error', reject);
        });

        device.onMessage(message => {
            const resolve = this.#devicePending;
            this.#devicePending = undefined;
            resolve?.(message);
        });

        device.on('close', () => this.#teardown());
        device.on('error', error => {
            this.#context.logger.warn('[proxy]', 'Device connection failed.', error.message);
            this.#teardown();
        });

        const verify = new PairVerify(this.#context, async tlv => {
            const response = await this.#deviceExchange(this.#buildDeviceRequest('/pair-verify', tlv));

            return response.kind === 'response' ? response.body : Buffer.alloc(0);
        });

        const keys = await verify.start(this.#options.credentials);
        const {readKey, writeKey} = HKDF.deriveEncryptionKeys(keys.sharedSecret, 'Control-Salt', 'Control-Read-Encryption-Key', 'Control-Write-Encryption-Key');

        this.#deviceSharedSecret = keys.sharedSecret;
        device.enableEncryption(readKey, writeKey);

        this.#context.logger.info('[proxy]', 'Device pair-verify complete, relaying the control channel.');
        this.#resolveDeviceReady();
    }

    /**
     * Returns the response of the device, or null when the device never became ready or the session ended.
     * Exchanges run one after another in the order the requests arrived, so each gets its own response.
     */
    async #relayToDevice(raw: Buffer): Promise<Extract<ControlMessage, {kind: 'response'}> | null> {
        const exchange = this.#deviceQueue
            .then(() => this.#deviceReady)
            .then(() => this.#deviceExchange(raw));

        this.#deviceQueue = exchange.catch(() => undefined);

        try {
            const response = await exchange;

            return response.kind === 'response' ? response : null;
        } catch {
            return null;
        }
    }

    /** Resolves with the next message from the device. */
    #deviceExchange(raw: Buffer): Promise<ControlMessage> {
        return new Promise<ControlMessage>((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error('Device control exchange timed out.')), 30000);

            this.#devicePending = message => {
                clearTimeout(timer);
                resolve(message);
            };

            this.#device.send(raw);
        });
    }

    /** Builds an RTSP request for the pair-verify with the device, with a TLV8 body. */
    #buildDeviceRequest(path: string, body: Buffer): Buffer {
        const headers: Record<string, string> = {
            ...this.#deviceHeaders,
            'CSeq': String(this.#deviceCSeq++),
            'Content-Type': 'application/octet-stream',
            'X-Apple-HKP': '3',
            'Content-Length': String(body.byteLength)
        };

        const head = [`POST ${path} RTSP/1.0`, ...Object.entries(headers).map(([key, value]) => `${key}: ${value}`), '', ''].join('\r\n');

        return Buffer.concat([Buffer.from(head), body]);
    }

    #teardown(): void {
        this.#rejectDeviceReady(new Error('The proxy session ended.'));

        for (const channel of this.#channels) {
            channel.stop();
        }

        this.#channels = [];
        this.#controller?.close();
        this.#device?.close();
        this.#controller = undefined;
        this.#device = undefined;
    }
}

/** Printable bodies log as text, the rest as hex. */
function describeBody(body: Buffer): unknown {
    if (body.byteLength === 0) {
        return null;
    }

    const text = body.toString('utf8');

    if (/^[\x09\x0A\x0D\x20-\x7E]*$/.test(text)) {
        return text;
    }

    return {'@bytes': body.toString('hex')};
}

/** Reads the protocol from the first line of a request. */
function requestProtocol(raw: Buffer): 'RTSP/1.0' | 'HTTP/1.1' {
    const lineEnd = raw.indexOf('\r\n');
    const line = raw.toString('latin1', 0, lineEnd < 0 ? raw.byteLength : lineEnd);

    return line.endsWith('HTTP/1.1') ? 'HTTP/1.1' : 'RTSP/1.0';
}

/** Turns a name into a DNS host label. */
function sanitize(name: string): string {
    return name.replace(/[^A-Za-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'apple-protocols-proxy';
}
