import type { CallResult, ProtocolName } from './contract';

export type PairRequest = {
    readonly deviceId: string;
    readonly protocol: ProtocolName;
};

export type PairStage = 'idle' | 'started' | 'awaitingPin' | 'verifying' | 'done' | 'failed';

export type PairStatus = {
    readonly deviceId: string;
    readonly protocol: ProtocolName;
    readonly stage: PairStage;
    readonly error: string | null;

    /** The service id the credentials are stored under, once pairing reached that point. */
    readonly serviceId: string | null;

    readonly updatedAt: number;
};

/** Serializable source specifications; main constructs the Node-only audio source classes. */
export type AudioSourceSpec =
    | { readonly kind: 'url'; readonly url: string }
    | { readonly kind: 'file'; readonly path: string }
    | { readonly kind: 'wav'; readonly from: 'url' | 'file'; readonly url?: string; readonly path?: string }
    | { readonly kind: 'mp3'; readonly from: 'url' | 'file'; readonly url?: string; readonly path?: string }
    | { readonly kind: 'ogg'; readonly from: 'url' | 'file'; readonly url?: string; readonly path?: string }
    | { readonly kind: 'pcm'; readonly path: string; readonly sampleRate?: number }
    | { readonly kind: 'sineWave'; readonly frequency: number; readonly duration: number }
    | { readonly kind: 'ffmpeg'; readonly path: string; readonly duration: number }
    | { readonly kind: 'live'; readonly frequency: number; readonly duration: number; readonly bufferDuration?: number };

export type AudioSourceKind = AudioSourceSpec['kind'];

export const AUDIO_SOURCE_KINDS: readonly AudioSourceKind[] = ['url', 'file', 'wav', 'mp3', 'ogg', 'pcm', 'sineWave', 'ffmpeg', 'live'];

export type PlayUrlRequest = {
    readonly deviceId: string;
    readonly url: string;

    /** Start position in seconds. */
    readonly position?: number;
};

export type StreamRequest = {
    readonly deviceId: string;
    readonly source: AudioSourceSpec;

    /** -144 mutes, 0 is the loudest the receiver accepts. */
    readonly volumeDb?: number;

    /** Earlier packets sent again after each new one, 0 to 7; 0 when omitted. A buffered stream ignores it. */
    readonly redundancy?: number;

    /** How the stream travels; `realtime` when omitted. `buffered` is experimental and needs PTP. */
    readonly engine?: AudioEngine;

    /** The `clientID` a buffered stream names in its SETUP, such as `com.apple.Music`; left out when omitted. */
    readonly clientId?: string;
};

/** `realtime` RTP over UDP (type 96) or a `buffered` stream over TCP (type 103). */
export type AudioEngine = 'realtime' | 'buffered';

/** The play state of a buffered stream. */
export type BufferedAudioState = {
    readonly paused: boolean;

    /** The play position in seconds of the source. */
    readonly position: number;

    readonly canSeek: boolean;
};

/** The source buffer of a running PCM stream. */
export type AudioTelemetry = {
    readonly sourceBuffer: {readonly bufferedBytes: number; readonly peakBufferedBytes: number; readonly bufferLimit: number; readonly paused: boolean} | null;
};

/** The PTP clock toward the device, as the shared PTP node keeps it. */
export type PtpClockInfo = {
    readonly role: 'master' | 'slave';

    /** Clock identity of the grandmaster in hex. */
    readonly grandmaster: string;

    /** Path delay of the best sample in nanoseconds; null as master or before the first sample. */
    readonly delayNs: number | null;
    readonly samples: number;
    readonly sessions: number;
};

export type AudioMode = 'idle' | 'url' | 'stream';

export type AudioStatus = {
    readonly deviceId: string;
    readonly mode: AudioMode;
    readonly playing: boolean;
    readonly source: string | null;
    readonly volumeDb: number | null;
    readonly startedAt: number | null;
    readonly error: string | null;
    readonly telemetry: AudioTelemetry | null;

    /** The engine of the running stream; null without one. */
    readonly engine: AudioEngine | null;

    /** Null unless a buffered stream runs. */
    readonly buffered: BufferedAudioState | null;

    /** The last command the device passed on during the stream, such as `pause` after a tap on a HomePod. */
    readonly lastCommand: string | null;

    /** The timing the device's AirPlay session announces; null while it has none. */
    readonly timing: 'ptp' | 'ntp' | 'none' | null;

    /** Null while no AirPlay session uses the device's clock. */
    readonly ptp: PtpClockInfo | null;
};

export type GroupMemberRequest = {
    readonly deviceId: string;

    /** -144 mutes, 0 is the loudest the receiver accepts; -20 when omitted. */
    readonly volumeDb?: number;
};

export type GroupStartRequest = {
    readonly source: AudioSourceSpec;
    readonly members: readonly GroupMemberRequest[];

    /** Streams to every member over a connection of its own with NTP timing, to hear how a host without PTP sounds. */
    readonly forceNtp?: boolean;
};

/** `ended` after a removal or a stream of the device's own, `failed` when the member dropped out with an error. */
export type GroupMemberState = 'joining' | 'playing' | 'ended' | 'failed';

export type GroupMemberStatus = {
    readonly deviceId: string;
    readonly name: string;
    readonly state: GroupMemberState;

    /** The timing toward this member while it plays; null once it left. */
    readonly timing: 'ptp' | 'ntp' | null;
    readonly volumeDb: number;
    readonly error: string | null;
};

export type GroupStatus = {
    readonly playing: boolean;
    readonly source: string | null;
    readonly startedAt: number | null;
    readonly error: string | null;

    /** Whether the running or the last group was started with NTP forced. */
    readonly forceNtp: boolean;

    /** The members of the running or the last group, those that left included. */
    readonly members: readonly GroupMemberStatus[];
};

export type RaopServiceInfo = {
    readonly id: string;
    readonly fqdn: string;
    readonly address: string;
    readonly port: number;
    readonly modelName: string;
};

export type RaopMetadata = {
    readonly title?: string;
    readonly artist?: string;
    readonly album?: string;
    readonly duration?: number;
};

export type RaopConnectRequest = {
    readonly deviceId: string;

    /** A service from `raop:services`. Left out to pick the one on the device address. */
    readonly serviceId?: string;
};

export type RaopStreamRequest = {
    readonly deviceId: string;
    readonly source: AudioSourceSpec;
    readonly metadata?: RaopMetadata;

    /** 0 to 100. */
    readonly volume?: number;
};

export type RaopStatus = {
    readonly deviceId: string;
    readonly connected: boolean;
    readonly streaming: boolean;
    readonly serviceId: string | null;
    readonly address: string | null;
    readonly modelName: string | null;
    readonly info: Record<string, unknown> | null;
    readonly source: string | null;
    readonly lastEvent: string | null;
    readonly error: string | null;
    readonly updatedAt: number;
};

export type RawTransport = 'dataStream' | 'companionLink' | 'controlStream';

export type RawParamType = 'string' | 'number' | 'boolean' | 'enum' | 'json' | 'stringList';

export type RawParamOption = {
    readonly label: string;
    readonly value: number | string;
};

export type RawParam = {
    readonly name: string;
    readonly label: string;
    readonly type: RawParamType;
    readonly options?: readonly RawParamOption[];
    readonly defaultValue?: unknown;
    readonly optional?: boolean;
    readonly hint?: string;
};

export type RawBuilderInfo = {
    readonly id: string;
    readonly title: string;
    readonly transport: RawTransport;

    /** Groups the picker, for example `Playback` or `Volume`. */
    readonly category: string;

    readonly description: string;
    readonly supportsExchange: boolean;
    readonly params: readonly RawParam[];
};

export type RawMessageRequest = {
    readonly deviceId: string;
    readonly transport: RawTransport;
    readonly id: string;
    readonly args: Readonly<Record<string, unknown>>;

    /** Wait for a reply instead of firing and forgetting. */
    readonly exchange?: boolean;
};

/** One protocol link of the device, as `Status` of `@apple-protocols/devices` reports it. */
export type RecoveryLink = {
    readonly state: 'off' | 'connecting' | 'connected' | 'waiting';

    /** Failed attempts since the link was last connected. */
    readonly attempt: number;

    readonly phase: 'quick' | 'slow' | 'rare' | null;

    /** Epoch milliseconds. */
    readonly nextAttemptAt: number | null;

    readonly error: string | null;
};

/** The recovery the device runs by itself; diagnostics only reports it. */
export type RecoveryStatus = {
    readonly deviceId: string;

    /** `disconnected`, `connecting`, `connected`, `degraded`, `recovering` or `offline`; null without a session. */
    readonly state: string | null;

    readonly reason: string | null;
    readonly error: string | null;
    readonly airplay: RecoveryLink | null;

    /** Null on a HomePod. */
    readonly companionLink: RecoveryLink | null;

    readonly lastEvent: string | null;
    readonly updatedAt: number;
};

export type RecoveryDropTarget = 'control' | 'data' | 'event' | 'companionLink';

export type CatalogLyricsRequest = {
    readonly deviceId: string;
    readonly bearerToken: string;
    readonly musicUserToken: string;
    readonly storefront: string;
};

/** Lyrics of the current item from the catalog, in the shape `nowPlaying.lyrics()` returns. */
export type CatalogLyrics = {
    readonly identifier: string;
    readonly catalogId: string;
    readonly text: string | null;
    readonly available: boolean | null;
    readonly url: null;
};

export type CatalogAnimatedArtwork = {
    readonly format: string;
    readonly url: string | null;
    readonly source?: 'device' | 'apple-music';
};

export type MediaInvokeMap = {
    'pair:start': [PairRequest, PairStatus];
    'pair:pin': [{ readonly deviceId: string; readonly pin: string }, PairStatus];
    'pair:cancel': [{ readonly deviceId: string }, void];
    'pair:status': [{ readonly deviceId: string }, PairStatus | null];
    'pair:forget': [PairRequest, void];

    'audio:playUrl': [PlayUrlRequest, void];
    'audio:stopUrl': [{ readonly deviceId: string }, void];
    'audio:waitForEnd': [{ readonly deviceId: string }, void];
    'audio:stream': [StreamRequest, void];
    'audio:stopStream': [{ readonly deviceId: string }, void];
    'audio:pause': [{ readonly deviceId: string }, void];
    'audio:resume': [{ readonly deviceId: string }, void];
    'audio:seek': [{ readonly deviceId: string; readonly seconds: number }, void];
    'audio:status': [{ readonly deviceId: string }, AudioStatus | null];
    'audio:pickFile': [{ readonly kind: AudioSourceKind }, string | null];

    'group:start': [GroupStartRequest, GroupStatus];
    'group:add': [GroupMemberRequest, GroupStatus];
    'group:remove': [{ readonly deviceId: string }, GroupStatus];
    'group:setVolume': [{ readonly deviceId: string; readonly volumeDb: number }, void];
    'group:stop': [void, void];
    'group:status': [void, GroupStatus];

    'raop:services': [{ readonly rescan?: boolean }, readonly RaopServiceInfo[]];
    'raop:connect': [RaopConnectRequest, RaopStatus];
    'raop:stream': [RaopStreamRequest, void];
    'raop:setVolume': [{ readonly deviceId: string; readonly volume: number }, void];
    'raop:stop': [{ readonly deviceId: string }, void];
    'raop:close': [{ readonly deviceId: string }, void];
    'raop:status': [{ readonly deviceId: string }, RaopStatus | null];

    'raw:builders': [void, readonly RawBuilderInfo[]];
    'raw:send': [RawMessageRequest, CallResult];

    'recovery:status': [{ readonly deviceId: string }, RecoveryStatus];
    'recovery:simulateDrop': [{ readonly deviceId: string; readonly stream?: RecoveryDropTarget }, void];
    'recovery:wake': [{ readonly deviceId: string }, void];

    'catalog:lyrics': [CatalogLyricsRequest, CatalogLyrics | null];
    'catalog:animatedArtwork': [{ readonly deviceId: string; readonly storefront?: string }, readonly CatalogAnimatedArtwork[]];
};

export type MediaEventMap = {
    'pair:status': PairStatus;
    'audio:status': AudioStatus;
    'group:status': GroupStatus;
    'raop:status': RaopStatus;
    'recovery:status': RecoveryStatus;
};

export const MEDIA_INVOKE_CHANNELS: readonly (keyof MediaInvokeMap)[] = [
    'pair:start',
    'pair:pin',
    'pair:cancel',
    'pair:status',
    'pair:forget',
    'audio:playUrl',
    'audio:stopUrl',
    'audio:waitForEnd',
    'audio:stream',
    'audio:stopStream',
    'audio:pause',
    'audio:resume',
    'audio:seek',
    'audio:status',
    'audio:pickFile',
    'group:start',
    'group:add',
    'group:remove',
    'group:setVolume',
    'group:stop',
    'group:status',
    'raop:services',
    'raop:connect',
    'raop:stream',
    'raop:setVolume',
    'raop:stop',
    'raop:close',
    'raop:status',
    'raw:builders',
    'raw:send',
    'recovery:status',
    'recovery:simulateDrop',
    'recovery:wake',
    'catalog:lyrics',
    'catalog:animatedArtwork'
];

export const MEDIA_EVENT_CHANNELS: readonly (keyof MediaEventMap)[] = ['pair:status', 'audio:status', 'group:status', 'raop:status', 'recovery:status'];
