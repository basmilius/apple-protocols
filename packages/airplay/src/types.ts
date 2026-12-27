import type { AccessoryCredentials } from '@apple-protocols/core/pairing';
import type { CloseReason, Context, DeviceIdentity } from '@apple-protocols/core/transport';
import type { DataChannel } from './channels/data';
import type { EventChannel } from './channels/event';
import type { ReceiverCommand } from './channels/receiverCommand';
import type { PtpNode, TimingServer } from './timing';

/** Where an AirPlay receiver listens. Only the address is required. */
export type AirPlayTarget = {
    readonly address: string;

    /** RTSP port of the receiver; 7000 when omitted. */
    readonly port?: number;

    /** Tags the logs of every connection to this receiver, usually the mDNS name. Defaults to the address. */
    readonly id?: string;

    /** The TXT record from discovery, when known. */
    readonly txt?: Readonly<Record<string, string>>;

    /** The feature mask from discovery, when known. The session itself reads the one from `/info`. */
    readonly features?: bigint;
};

/** How {@link connect} reaches and authenticates with the receiver. */
export type ConnectOptions = {
    /** Long-term credentials from a PIN pairing, for pair-verify. Without them the session pairs transiently. */
    readonly credentials?: AccessoryCredentials;

    /** Logger and identity to use. Built from {@link AirPlayTarget.id} and {@link identity} when omitted. */
    readonly context?: Context;

    /** Overrides of the identity this client presents; ignored when a context is passed. */
    readonly identity?: DeviceIdentity;

    /**
     * The PTP node of this process. The session uses it when the node holds ports 319 and 320
     * (it tries to bind them when it does not yet) and the receiver advertises `SupportsPTP`; it
     * then adds the receiver as a peer of the node and announces PTP in every SETUP.
     */
    readonly ptp?: PtpNode;

    /**
     * The NTP timing server, the fallback when PTP cannot serve the receiver. SETUP then announces
     * NTP with the port of this server, which must be listening.
     */
    readonly timing?: TimingServer;

    /** Ends the session, or interrupts the handshake, when aborted. */
    readonly signal?: AbortSignal;
};

/**
 * The timing a session announces in SETUP: PTP, the NTP fallback, or none. Without timing the
 * session cannot stream audio.
 */
export type TimingProtocol = 'ptp' | 'ntp' | 'none';

/** How a PIN pairing is set up. */
export type PairOptions = Pick<ConnectOptions, 'context' | 'identity' | 'signal'>;

/**
 * Why a session ended: this side ended it, or gave up on a setup step (`local`), the receiver
 * dropped it (`remote`), the keepalive went unanswered (`timeout`), or a socket or frame broke (`error`).
 */
export type SessionCloseReason = CloseReason;

/** The two channels of remote control. The session owns them and ends when either one does. */
export type RemoteControlChannels = {
    /** MRP messages. */
    readonly data: DataChannel;

    /** Requests the receiver sends us. */
    readonly events: EventChannel;
};

export type RemoteControlOptions = {
    /**
     * Runs after the data channel exists and before it connects, so a listener misses no message
     * the receiver sends right away, such as DEVICE_INFO.
     */
    subscribe?(data: DataChannel): void;
};

export type PlayUrlOptions = {
    /** Start position in seconds; 0 when omitted. */
    readonly position?: number;

    /** Cancels the setup, or ends the playback, when aborted. */
    readonly signal?: AbortSignal;
};

/** How an audio stream travels: realtime RTP (type 96) or a buffered stream (type 103). */
export type StreamAudioMode = 'realtime' | 'buffered';

export type StreamAudioOptions = {
    /** Stream volume in dB, -144 (silent) to 0. A fresh audio session starts silent, so -20 when omitted. */
    readonly volumeDb?: number;

    /**
     * How many earlier packets go out again after each new packet, 0 to 7; 0 when omitted. Each
     * packet then reaches the receiver `redundancy + 1` times, and the receiver no longer asks for
     * retransmissions. It costs `redundancy + 1` times the bandwidth. Realtime streams only; a
     * buffered stream runs over TCP and ignores it.
     */
    readonly redundancy?: number;

    /**
     * `realtime` (default) sends RTP over UDP at the pace of playback. `buffered` (experimental)
     * sends ALAC over TCP well ahead and returns a playback that pauses, resumes and seeks; it
     * needs a session on PTP.
     */
    readonly mode?: StreamAudioMode;

    /**
     * The bundle identifier of the app the audio comes from, such as `com.apple.Music`. A buffered
     * stream names it as `clientID` in its SETUP, as a native sender does when it knows the app;
     * without it the key stays out. A realtime stream ignores it.
     */
    readonly clientId?: string;

    /**
     * Runs when the receiver passes on a command, such as a tap on a HomePod or "pause" by voice.
     * The stream itself does not react; stop or pause it here.
     */
    onCommand?(command: ReceiverCommand): void;

    /** Cancels the setup, or ends the stream, when aborted. */
    readonly signal?: AbortSignal;
};
