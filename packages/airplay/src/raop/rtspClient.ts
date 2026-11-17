import { createHash, randomBytes } from 'node:crypto';
import { InvalidResponseError } from '@apple-protocols/core';
import { DAAP, Plist } from '@apple-protocols/core/encoding';
import type { Context } from '@apple-protocols/core/transport';
import { AUDIO_FRAMES_PER_PACKET } from '../const';
import { generateActiveRemoteId, generateDacpId, generateSessionId } from '../identifiers';
import { type ExchangeOptions, type Method, RtspClient } from '../rtsp';
import { udpTypeFor, uriHost, withoutZone } from '../utils';
import type { MediaMetadata } from './types';

const USER_AGENT = 'AirPlay/550.10';

/** The audio of a RAOP stream as ANNOUNCE describes it. */
export type AnnounceFormat = {
    /** Sends ALAC frames instead of L16 samples. */
    readonly alac: boolean;

    readonly bitsPerChannel: number;
    readonly channels: number;

    /** Sample rate in Hz. */
    readonly sampleRate: number;

    /** Extra SDP attributes, such as the encrypted AES key and IV. */
    readonly attributes: readonly string[];
};

type AnnouncePayloadOptions = AnnounceFormat & {
    readonly sessionId: number;
    readonly localIp: string;
    readonly remoteIp: string;
};

/** HTTP Digest credentials for the challenge of a 401 WWW-Authenticate response. */
type DigestInfo = {
    readonly username: string;
    readonly realm: string;
    readonly password: string;
    readonly nonce: string;
    readonly opaque?: string;

    /** Set when the challenge offers `qop=auth`; the response then carries `nc` and `cnonce`. */
    readonly qop?: 'auth';
};

/**
 * Reads realm, nonce, opaque and qop from a `WWW-Authenticate: Digest ...`
 * header, in any order.
 *
 * @returns The parameters, or null when the header is no Digest challenge
 *          with a realm and a nonce.
 */
function parseDigestChallenge(header: string): Pick<DigestInfo, 'realm' | 'nonce' | 'opaque' | 'qop'> | null {
    const match = header.match(/^\s*Digest\s+(.*)$/is);

    if (!match) {
        return null;
    }

    const params: Record<string, string> = {};

    for (const [, name, quoted, token] of match[1].matchAll(/([\w-]+)\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^\s,]+))/g)) {
        params[name.toLowerCase()] = quoted?.replace(/\\(.)/g, '$1') ?? token;
    }

    if (params.realm === undefined || params.nonce === undefined) {
        return null;
    }

    const qops = params.qop?.split(',').map((qop) => qop.trim().toLowerCase()) ?? [];

    return {
        realm: params.realm,
        nonce: params.nonce,
        opaque: params.opaque,
        qop: qops.includes('auth') ? 'auth' : undefined
    };
}

/**
 * Computes an MD5 HTTP Digest authorization header value (RFC 2617).
 *
 * @param uri - The request-URI exactly as it goes on the request line.
 * @param nonceCount - Requests sent with this nonce so far, this one included; only used with qop.
 */
function getDigestPayload(method: string, uri: string, info: DigestInfo, nonceCount: number): string {
    const md5 = (value: string) => createHash('md5').update(value).digest('hex');
    const ha1 = md5(`${info.username}:${info.realm}:${info.password}`);
    const ha2 = md5(`${method}:${uri}`);

    const fields = [
        `username="${info.username}"`,
        `realm="${info.realm}"`,
        `nonce="${info.nonce}"`,
        `uri="${uri}"`
    ];

    if (info.qop) {
        const nc = nonceCount.toString(16).padStart(8, '0');
        const cnonce = randomBytes(8).toString('hex');

        fields.push(
            `response="${md5(`${ha1}:${info.nonce}:${nc}:${cnonce}:${info.qop}:${ha2}`)}"`,
            `qop=${info.qop}`,
            `nc=${nc}`,
            `cnonce="${cnonce}"`
        );
    } else {
        fields.push(`response="${md5(`${ha1}:${info.nonce}:${ha2}`)}"`);
    }

    if (info.opaque !== undefined) {
        fields.push(`opaque="${info.opaque}"`);
    }

    return `Digest ${fields.join(', ')}`;
}

/** The address type and address of an SDP `o=` or `c=` line, without an IPv6 zone. */
function sdpAddress(address: string): string {
    return udpTypeFor(address) === 'udp6' ? `IP6 ${withoutZone(address)}` : `IP4 ${address}`;
}

/** Builds the SDP body of the RTSP ANNOUNCE request, with CRLF line endings. */
function buildAnnouncePayload(options: AnnouncePayloadOptions): string {
    return [
        'v=0',
        `o=iTunes ${options.sessionId} 0 IN ${sdpAddress(options.localIp)}`,
        's=iTunes',
        `c=IN ${sdpAddress(options.remoteIp)}`,
        't=0 0',
        'm=audio 0 RTP/AVP 96',
        options.alac ? 'a=rtpmap:96 AppleLossless' : `a=rtpmap:96 L16/${options.sampleRate}/${options.channels}`,
        `a=fmtp:96 ${AUDIO_FRAMES_PER_PACKET} 0 ${options.bitsPerChannel} 40 10 14 ${options.channels} 255 0 0 ${options.sampleRate}`,
        ...options.attributes
    ].join('\r\n') + '\r\n';
}

/**
 * RTSP client for the RAOP commands: ANNOUNCE, SETUP, RECORD, SET_PARAMETER,
 * FLUSH and TEARDOWN, plus auth-setup, digest authentication, metadata and
 * artwork.
 */
export class RaopRtspClient extends RtspClient {
    /** Active-Remote identifier for DACP remote control. */
    get activeRemoteId(): string {
        return this.#activeRemoteId;
    }

    /** DACP identifier for remote control discovery. */
    get dacpId(): string {
        return this.#dacpId;
    }

    /** RTSP session identifier for session-scoped requests. */
    get rtspSessionId(): string {
        return this.#rtspSessionId;
    }

    /** Numeric session identifier in the RTSP URI path. */
    get sessionId(): number {
        return this.#sessionId;
    }

    /** RTSP URI of this session, in the form `rtsp://<localIp>/<sessionId>`. */
    get uri(): string {
        return `rtsp://${uriHost(this.connection.localIp)}/${this.#sessionId}`;
    }

    get connection(): { localIp: string; remoteIp: string } {
        return {
            localIp: this.localAddress,
            remoteIp: this.address
        };
    }

    readonly #activeRemoteId: string;
    readonly #dacpId: string;
    readonly #rtspSessionId: string;
    readonly #sessionId: number;

    /** Digest credentials, set after a 401 challenge. */
    #digestInfo?: DigestInfo;
    #digestNonceCount: number = 0;

    constructor(context: Context, address: string, port: number) {
        super(context, address, port);

        this.#activeRemoteId = generateActiveRemoteId();
        this.#dacpId = generateDacpId();
        this.#rtspSessionId = generateSessionId();
        this.#sessionId = Math.floor(Math.random() * 0xFFFFFFFF);
    }

    /** Headers on every request: the DACP identifiers and User-Agent. */
    protected override getDefaultHeaders(): Record<string, string | number> {
        return {
            'DACP-ID': this.#dacpId,
            'Active-Remote': this.#activeRemoteId,
            'Client-Instance': this.#dacpId,
            'User-Agent': USER_AGENT
        };
    }

    /**
     * Adds digest authorization after a challenge, computed over the method and path of this request.
     * A receiver lets its nonce expire; a 401 with a new nonce gets one retry with that nonce.
     */
    protected override async exchange(method: Method, path: string, options: ExchangeOptions = {}): Promise<Response> {
        if (!this.#digestInfo) {
            return await super.exchange(method, path, options);
        }

        const response = await super.exchange(method, path, this.#authorize(this.#digestInfo, method, path, {...options, allowError: true}));

        if (response.status === 401 && this.#renewNonce(response)) {
            this.context.logger.debug('[raop-rtsp]', `The digest nonce expired, retrying ${method} ${path} with a new one.`);

            return await super.exchange(method, path, this.#authorize(this.#digestInfo, method, path, options));
        }

        if (!response.ok && !options.allowError) {
            throw new InvalidResponseError(`RTSP error: ${response.status} ${response.statusText}`);
        }

        return response;
    }

    #authorize(info: DigestInfo, method: Method, path: string, options: ExchangeOptions): ExchangeOptions {
        return {
            ...options,
            headers: {
                'Authorization': getDigestPayload(method, path, info, ++this.#digestNonceCount),
                ...options.headers
            }
        };
    }

    /**
     * Takes the nonce of a fresh challenge.
     *
     * @returns False when the response carries no challenge, or the nonce we already used.
     */
    #renewNonce(response: Response): boolean {
        const challenge = parseDigestChallenge(response.headers.get('www-authenticate') ?? '');

        if (!challenge || !this.#digestInfo || challenge.nonce === this.#digestInfo.nonce) {
            return false;
        }

        this.#digestInfo = {...this.#digestInfo, ...challenge};
        this.#digestNonceCount = 0;

        return true;
    }

    /**
     * Fetches the device info plist from `/info`.
     *
     * @returns The info dictionary, or an empty object on failure.
     */
    async info(): Promise<Record<string, unknown>> {
        try {
            const response = await this.exchange('GET', '/info', {
                allowError: true
            });

            if (!response.ok) {
                return {};
            }

            const buffer = Buffer.from(await response.arrayBuffer());

            if (buffer.length === 0) {
                return {};
            }

            try {
                return Plist.parse(buffer.buffer) as Record<string, unknown>;
            } catch (err) {
                this.context.logger.warn('[raop-rtsp]', 'Failed to parse info plist', err);

                return {};
            }
        } catch (err) {
            this.context.logger.warn('[raop-rtsp]', 'Failed to get device info', err);

            return {};
        }
    }

    /**
     * Sends ANNOUNCE with an SDP body for the audio format. On a 401
     * challenge with a password given, it retries with HTTP Digest
     * authentication.
     */
    async announce(format: AnnounceFormat, password?: string): Promise<Response> {
        const body = buildAnnouncePayload({
            ...format,
            sessionId: this.#sessionId,
            localIp: this.connection.localIp,
            remoteIp: this.connection.remoteIp
        });

        let response = await this.exchange('ANNOUNCE', this.uri, {
            contentType: 'application/sdp',
            body,
            allowError: !!password
        });

        if (response.status === 401 && password) {
            const challenge = parseDigestChallenge(response.headers.get('www-authenticate') ?? '');

            if (challenge) {
                this.#digestInfo = {
                    username: 'apple-protocols',
                    password,
                    ...challenge
                };
                this.#digestNonceCount = 0;

                response = await this.exchange('ANNOUNCE', this.uri, {
                    contentType: 'application/sdp',
                    body
                });
            }
        }

        return response;
    }

    /**
     * Sends SETUP to negotiate the transport (ports, protocol).
     *
     * @param headers - Extra headers, for example Transport.
     * @returns The response, with the receiver's ports in its Transport header.
     */
    async setup(headers?: Record<string, string>, body?: Buffer | string | Record<string, unknown>): Promise<Response> {
        return await this.exchange('SETUP', this.uri, {headers, body});
    }

    /**
     * Sends RECORD to start playback on the receiver.
     *
     * @param headers - Usually Range, Session and RTP-Info.
     */
    async record(headers?: Record<string, string>): Promise<void> {
        await this.exchange('RECORD', this.uri, {headers});
    }

    /**
     * Sends FLUSH to clear the receiver's audio buffer and move playback to
     * the RTP position in the headers.
     *
     * @param options - Headers with Session and RTP-Info.
     */
    async flush(options: { headers: Record<string, string> }): Promise<void> {
        await this.exchange('FLUSH', this.uri, {headers: options.headers});
    }

    /**
     * Sends a `text/parameters` SET_PARAMETER, for volume, progress and other
     * scalar values.
     *
     * @param name - For example `volume` or `progress`.
     */
    async setParameter(name: string, value: string): Promise<void> {
        await this.exchange('SET_PARAMETER', this.uri, {
            contentType: 'text/parameters',
            body: `${name}: ${value}`
        });
    }

    /**
     * Sends title, artist, album and duration as DAAP-tagged SET_PARAMETER.
     *
     * @param rtpseq - RTP sequence number for the RTP-Info header.
     * @param rtptime - RTP timestamp for the RTP-Info header.
     */
    async setMetadata(session: string, rtpseq: number, rtptime: number, metadata: MediaMetadata): Promise<void> {
        const daapData = DAAP.encodeTrackMetadata({
            title: metadata.title,
            artist: metadata.artist,
            album: metadata.album,
            duration: metadata.duration
        });

        await this.exchange('SET_PARAMETER', this.uri, {
            contentType: 'application/x-dmap-tagged',
            headers: {
                'Session': session,
                'RTP-Info': `seq=${rtpseq};rtptime=${rtptime}`
            },
            body: daapData
        });
    }

    /**
     * Sends album artwork as SET_PARAMETER. The magic bytes tell PNG apart;
     * anything else goes as JPEG.
     *
     * @param rtpseq - RTP sequence number for the RTP-Info header.
     * @param rtptime - RTP timestamp for the RTP-Info header.
     */
    async setArtwork(session: string, rtpseq: number, rtptime: number, artwork: Buffer): Promise<void> {
        let contentType = 'image/jpeg';

        if (artwork[0] === 0x89 && artwork[1] === 0x50) {
            contentType = 'image/png';
        }

        await this.exchange('SET_PARAMETER', this.uri, {
            contentType,
            headers: {
                'Session': session,
                'RTP-Info': `seq=${rtpseq};rtptime=${rtptime}`
            },
            body: artwork
        });
    }

    /**
     * Posts to `/feedback`, which keeps the session alive during streaming.
     *
     * @param allowError - Resolves on an HTTP error status instead of throwing.
     */
    async feedback(allowError: boolean = false): Promise<Response> {
        return await this.exchange('POST', '/feedback', {allowError});
    }

    /** Sends TEARDOWN to end the streaming session. */
    async teardown(session: string): Promise<void> {
        await this.exchange('TEARDOWN', this.uri, {
            headers: {'Session': session}
        });
    }
}
