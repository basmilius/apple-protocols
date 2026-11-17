import { ConnectionClosedError, CredentialsError, PairingError } from '@apple-protocols/core';
import { type AccessoryCredentials, type AccessoryKeys, deriveControlKeys, PairSetup, type PairingTransport, PairVerify } from '@apple-protocols/core/pairing';
import { Context } from '@apple-protocols/core/transport';
import { ControlChannel } from './channels/control';
import { DEFAULT_PORT } from './const';
import { resolveIdentity } from './identity';
import { fetchInfo } from './info';
import type { RtspClient } from './rtsp';
import type { AirPlayTarget, PairOptions } from './types';

/** `X-Apple-HKP` is 3 for a PIN pairing and pair-verify, 4 for a transient pairing. */
type HkpMode = 3 | 4;

const AUTHORIZATION_REQUIRED = 470;

/**
 * The headers of every pairing request. The receiver shows the client name in its pairing prompt,
 * and the name in M5 arrives after that prompt.
 */
function pairingHeaders(context: Context, hkp: HkpMode): Record<string, string> {
    return {
        'Content-Type': 'application/octet-stream',
        'X-Apple-Client-Name': resolveIdentity(context).name,
        'X-Apple-HKP': hkp.toString()
    };
}

/**
 * A receiver that wants a PIN pairing answers a transient one with 470 Connection Authorization
 * Required. A Mac answers the same when nobody accepts its prompt within about five seconds.
 *
 * @throws {CredentialsError} On that answer to a transient pairing.
 */
function assertAuthorized(response: Response, hkp: HkpMode): void {
    if (hkp === 4 && response.status === AUTHORIZATION_REQUIRED) {
        throw new CredentialsError('The receiver did not authorize a transient pairing; it needs credentials from a PIN pairing, or someone to accept the request on the receiver.');
    }
}

/**
 * Posts each pairing message as an octet-stream body. Apart from a refused transient pairing the
 * HTTP status is not checked, the TLV carries errors.
 */
function rtspTransport(control: RtspClient, context: Context, path: string, hkp: HkpMode): PairingTransport {
    return async (payload) => {
        const response = await control.post(path, payload, pairingHeaders(context, hkp));

        assertAuthorized(response, hkp);

        return Buffer.from(await response.arrayBuffer());
    };
}

/** Posts an admin pairing request (list, remove) as an octet-stream body on the encrypted control connection. */
export function adminTransport(control: RtspClient, path: '/pair-list' | '/pair-remove'): PairingTransport {
    return async (payload) => {
        const response = await control.post(path, payload, {'Content-Type': 'application/octet-stream'});

        if (response.status !== 200) {
            throw new PairingError(`POST ${path} answered ${response.status} ${response.statusText}.`);
        }

        return Buffer.from(await response.arrayBuffer());
    };
}

/** `/pair-pin-start` goes first for both a PIN and a transient pairing. */
async function pinStart(control: RtspClient, context: Context, hkp: HkpMode): Promise<void> {
    const response = await control.post('/pair-pin-start', null, pairingHeaders(context, hkp));

    assertAuthorized(response, hkp);

    if (response.status !== 200) {
        throw new PairingError(`Cannot start pairing session. ${response.status} ${response.statusText} ${await response.text()}`);
    }
}

/** Pair-verify over `/pair-verify`, followed by the control keys. */
export async function verifyPairing(control: RtspClient, context: Context, credentials: AccessoryCredentials): Promise<AccessoryKeys> {
    const verify = new PairVerify(context, rtspTransport(control, context, '/pair-verify', 3));
    const keys = await verify.start(credentials);

    return {
        ...deriveControlKeys(keys.sharedSecret),
        pairingId: keys.pairingId,
        sharedSecret: keys.sharedSecret
    };
}

/** Pair-setup M1 to M4 with the transient flag, for receivers that need no PIN (HomePod). */
export async function transientPairing(control: RtspClient, context: Context): Promise<AccessoryKeys> {
    const setup = new PairSetup(context, rtspTransport(control, context, '/pair-setup', 4));

    await setup.start();
    await pinStart(control, context, 4);

    return await setup.transient();
}

/** Sends `/auth-setup`; a refusal or failure is logged, because the session may still work without it. */
export async function authSetup(control: RtspClient, context: Context): Promise<void> {
    try {
        const response = await control.authSetup();

        if (response.status !== 200) {
            context.logger.warn('[protocol]', `POST /auth-setup answered ${response.status}, continuing without MFi authentication.`);
        }
    } catch (err) {
        context.logger.warn('[protocol]', 'POST /auth-setup failed, continuing without MFi authentication.', err);
    }
}

/**
 * Starts a PIN pairing: connects, fetches `/info` and asks the receiver to show its PIN. Finish
 * with {@link PinPairing.pin}, which runs pair-setup M1 to M6 and returns the long-term credentials.
 *
 * @throws {PairingError} When the receiver refuses to start pairing.
 */
export async function pair(target: AirPlayTarget, options: PairOptions = {}): Promise<PinPairing> {
    // The abort listener below misses an abort that already happened.
    if (options.signal?.aborted) {
        throw new ConnectionClosedError('Pairing was interrupted.');
    }

    const context = options.context ?? new Context(target.id ?? target.address, options.identity);
    const control = new ControlChannel(context, target.address, target.port ?? DEFAULT_PORT);
    const interrupt = (): void => control.destroy();

    options.signal?.addEventListener('abort', interrupt, {once: true, signal: control.signal});

    try {
        await control.connect();
        await fetchInfo(control, context);

        const setup = new PairSetup(context, rtspTransport(control, context, '/pair-setup', 3));

        await setup.start();
        await pinStart(control, context, 3);

        return new PinPairing(control, setup);
    } catch (err) {
        control.destroy();

        throw options.signal?.aborted ? new ConnectionClosedError('Pairing was interrupted.') : err;
    }
}

/** A PIN pairing whose PIN the receiver shows now. One connection, used once. */
export class PinPairing {
    /** Aborts when the pairing connection closes. */
    get signal(): AbortSignal {
        return this.#control.signal;
    }

    readonly #control: ControlChannel;
    readonly #setup: PairSetup;

    constructor(control: ControlChannel, setup: PairSetup) {
        this.#control = control;
        this.#setup = setup;
    }

    /**
     * Runs pair-setup M1 to M6 with the PIN from the screen. A wrong PIN leaves the connection
     * open; call {@link close} when giving up.
     *
     * @throws {PairingError} When a step fails or the PIN is wrong.
     */
    async pin(code: string): Promise<AccessoryCredentials> {
        const m1 = await this.#setup.m1();
        const m2 = await this.#setup.m2(m1, code);
        const m3 = await this.#setup.m3(m2);
        const m4 = await this.#setup.m4(m3);
        const m5 = await this.#setup.m5(m4);
        const credentials = await this.#setup.m6(m4, m5);

        if (!credentials) {
            throw new PairingError('Pairing failed: could not obtain credentials.');
        }

        return credentials;
    }

    /** Closes the pairing connection. */
    close(): void {
        this.#control.destroy();
    }
}
