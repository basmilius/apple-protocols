import type { AirPlaySession, AuthPlan, PtpNode, ReceiverCommand, StreamAudioMode, TimingServer } from '@apple-protocols/airplay';
import type { MediaRemote } from '@apple-protocols/airplay/mrp';
import type { CompanionLinkSession } from '@apple-protocols/companion-link';
import type { Credentials } from './credentials/credentials';
import type { DeviceFamily, DeviceModel } from './deviceModels/types';

export type { AudioSource, AuthPlan, ReceiverCommand, StreamAudioMode } from '@apple-protocols/airplay';

/** Where a device is. Only the address is required. */
export type DeviceTarget = {
    readonly address: string;

    /** The AirPlay RTSP port, 7000 when omitted. */
    readonly port?: number;

    /** The AirPlay TXT record, when known. Supplies the model and the MAC (`deviceid`) for re-resolving. */
    readonly txt?: Readonly<Record<string, string>>;

    /** The mDNS host id, e.g. `Woonkamer-TV.local`. It tags the logs and defaults to the address. */
    readonly id?: string;
};

/** One service of a receiver, as discovery found it. */
export type ServiceEndpoint = {
    readonly port?: number;
    readonly txt?: Readonly<Record<string, string>>;
};

export type ReceiverTransport = 'airplay' | 'raop';

/** Where a `Receiver` is, with the services it has. Only the address is required. */
export type ReceiverTarget = {
    readonly address: string;

    /** The mDNS host id. It tags the logs and defaults to the address. */
    readonly id?: string;

    /** The AirPlay service; port 7000 when its port is omitted. */
    readonly airplay?: ServiceEndpoint;

    /** The RAOP service. A target with only this one streams over RAOP. */
    readonly raop?: ServiceEndpoint;
};

export type LogLevel ='debug' | 'error' | 'info' | 'net' | 'raw' | 'warn';

export type LogEntry = {
    readonly level: LogLevel;
    readonly device: string;
    readonly message: string;
    readonly args: readonly unknown[];
    readonly timestamp: number;
};

/** Overrides of the identity this client presents to the device. */
export type ClientIdentity = Partial<{
    /**
     * The name this client presents, `Apple Protocols` when omitted: the name the Apple TV lists after a
     * PIN pairing, and the name in the AirPlay SETUP, URL playback, MRP device info and Companion
     * Link system info.
     */
    readonly name: string;
    readonly model: string;
    readonly osName: string;
    readonly osVersion: string;
    readonly osBuildVersion: string;
    readonly sourceVersion: string;
}>;

export type DeviceOptions = {
    /**
     * The credentials from a PIN pairing. Without them AirPlay pairs transiently, which a receiver
     * that wants a PIN refuses with a `CredentialsError`; on an Apple TV Companion Link stays off.
     */
    readonly credentials?: Credentials;

    /**
     * Receives the log entries of this device at {@link logLevels}. The global reporter in core
     * still gets them too.
     */
    log?(entry: LogEntry): void;

    /** The log levels that reach `log`, `['error', 'warn']` when omitted. */
    readonly logLevels?: readonly LogLevel[];

    /**
     * The timing AirPlay announces in SETUP. PTP is the default and NTP the fallback, chosen per
     * receiver: NTP serves a receiver without `SupportsPTP`, and every receiver when ports 319 and
     * 320 cannot be bound. When omitted, all devices share one `PtpNode` and one NTP
     * `TimingServer`, which start at the first connect of a device that uses them and close after
     * the last disconnect. A `PtpNode` is used with the shared timing server as fallback. A
     * `TimingServer` gives NTP only. With `false`, SETUP announces no timing and the device cannot
     * stream audio.
     */
    readonly timing?: PtpNode | TimingServer | false;

    /**
     * Looks the device up before a recovery attempt when the unicast query at the last address
     * found nothing. A device with this option never scans with multicast; the consumer owns
     * discovery. The signal aborts after 15 seconds or when a disconnect cancels the attempt; the
     * attempt then goes on with the last known address, or stops.
     */
    resolve?(last: DeviceTarget, signal: AbortSignal): Promise<DeviceTarget | null>;

    readonly identity?: ClientIdentity;
};

export type DeviceState = 'disconnected' | 'connecting' | 'connected' | 'degraded' | 'recovering' | 'offline';

export type StatusReason =
    | 'requested'
    | 'established'
    | 'remote'
    | 'timeout'
    | 'error'
    | 'failed'
    | 'scheduled';

export type LinkState = 'off' | 'connecting' | 'connected' | 'waiting';

export type RetryPhase = 'quick' | 'slow' | 'rare';

export type ProtocolStatus = {
    readonly state: LinkState;

    /**
     * The number of the retry that is scheduled or running since the protocol was last connected;
     * 0 for the first connect.
     */
    readonly attempt: number;

    /** The retry phase; null unless the protocol waits for, or runs, a retry. */
    readonly phase: RetryPhase | null;

    /** The time of the next attempt in epoch milliseconds, or null when none is scheduled. */
    readonly nextAttemptAt: number | null;

    /** The last failure or close error; null once connected. */
    readonly error: Error | null;
};

export type Status = {
    readonly state: DeviceState;
    readonly reason: StatusReason;
    readonly error: Error | null;
    readonly airplay: ProtocolStatus;

    /** The Companion Link status, on an Apple TV only. */
    readonly companionLink?: ProtocolStatus;
};

export type Capability = 'remote' | 'nowPlaying' | 'playback' | 'queue' | 'volume' | 'artwork' | 'multiroom' | 'streamAudio' | 'playUrl';
export type HomePodCapability = Capability;
export type AppleTVCapability = Capability | 'text' | 'power' | 'apps' | 'accounts' | 'system' | 'touch' | 'gamepad';

/** The protocol sessions in use now; a field is undefined while its protocol is down. */
export type DeviceSessions = {
    readonly airplay?: AirPlaySession;
    readonly mediaRemote?: MediaRemote;
    readonly companionLink?: CompanionLinkSession;
};

export type PlaybackState = 'playing' | 'paused' | 'stopped' | 'interrupted' | 'seeking' | 'unknown';
export type RepeatMode = 'off' | 'one' | 'all';
export type ShuffleMode = 'off' | 'albums' | 'songs';
export type MediaKind = 'audio' | 'video' | 'unknown';

/** The caption mode of an Apple TV; `forcedOnly` shows only the subtitles a video forces. */
export type CaptionMode = 'automatic' | 'alwaysOn' | 'forcedOnly';

/** When a sleep timer pauses playback: after a number of seconds, at the end of the chapter, or at the end of the item. */
export type SleepTimer = number | 'endOfChapter' | 'endOfItem';

export type NowPlayingSeries = {
    readonly name: string;
    readonly season: number;
    readonly episode: number;
    readonly episodeTitle: string;
};

export type NowPlaying = {
    readonly app: {readonly bundleId: string; readonly name: string};
    readonly player: string;
    readonly state: PlaybackState;
    readonly title: string;
    readonly artist: string;

    /** The `trackArtistName` of the item metadata, for apps that leave `artist` empty. */
    readonly trackArtist: string;

    readonly album: string;
    readonly albumArtist: string;
    readonly composer: string;
    readonly genre: string;

    /** The track number on its disc, 0 when unknown. */
    readonly trackNumber: number;

    /** The disc number in its album, 0 when unknown. */
    readonly discNumber: number;

    /** Whether the app marks the item as explicit. */
    readonly isExplicit: boolean;

    /** The duration in seconds, 0 when unknown. */
    readonly duration: number;

    readonly rate: number;
    readonly repeat: RepeatMode;
    readonly shuffle: ShuffleMode;
    readonly kind: MediaKind;
    readonly series: NowPlayingSeries | null;
    readonly contentRating: string;
    readonly contentIdentifier: string;
    readonly artworkId: string | null;

    /** The iTunes Store album id; null when absent or 0. */
    readonly storeAlbumId: string | null;

    /** The Apple Music song id for lyrics; null when absent. */
    readonly lyricsId: string | null;

    readonly isAlwaysLive: boolean;
    readonly isAdvertisement: boolean;

    /** A second line under the title, such as a podcast or a show; empty when the app sends none. */
    readonly subtitle: string;

    /** The year of the album as the app writes it; empty when unknown. */
    readonly albumYear: string;

    /** The release date in epoch milliseconds, or null when the app sends none. */
    readonly releaseDate: number | null;

    /** The number of tracks on the disc, 0 when unknown. */
    readonly trackCount: number;

    /** The number of discs in the album, 0 when unknown. */
    readonly discCount: number;

    /** The number of chapters of the item, 0 when it has none or the app does not say. */
    readonly chapterCount: number;

    /** Whether the user marked the item as liked in the app. */
    readonly isLiked: boolean;

    /** Whether the app is moving from this item to the next. */
    readonly isInTransition: boolean;

    /** The radio station that plays, or null outside a station. */
    readonly radioStation: RadioStation | null;
};

/** Someone in the shared playback session of the now-playing app, such as a SharePlay call. */
export type Participant = {
    readonly id: string;

    /** The name the device shows; empty when it has none. */
    readonly name: string;
};

export type RadioStation = {
    readonly name: string;

    /** The station id of the app; null when it sends only a name. */
    readonly id: string | null;
};

/** `audio` is a spoken or sung language, `subtitles` any text track, captions included. */
export type LanguageKind = 'audio' | 'subtitles' | 'unknown';

/** An audio track or a subtitle track of the current item. */
export type LanguageOption = {
    /** The identifier the app gives the track. */
    readonly id: string;

    readonly kind: LanguageKind;

    /** The BCP 47 language tag, such as `en` or `nl-NL`; empty when the track has none. */
    readonly language: string;

    /** The name the app shows for the track. */
    readonly name: string;

    /** The media characteristics of the track, such as `public.accessibility.describes-video`. */
    readonly characteristics: readonly string[];
};

/** The tracks of one kind the item offers, of which one plays at a time. */
export type LanguageGroup = {
    readonly kind: LanguageKind;
    readonly options: readonly LanguageOption[];

    /** The track the item starts with, or null when the app names none. */
    readonly defaultOption: LanguageOption | null;

    /** Whether the group may play without any of its tracks, as subtitles may be off. */
    readonly allowsNone: boolean;
};

export type Languages = {
    readonly groups: readonly LanguageGroup[];

    /** The tracks the item plays with now. */
    readonly current: readonly LanguageOption[];
};

export type NowPlayingCommand =
    | 'play'
    | 'pause'
    | 'togglePlayPause'
    | 'stop'
    | 'next'
    | 'previous'
    | 'skipForward'
    | 'skipBackward'
    | 'seek'
    | 'repeat'
    | 'shuffle'
    | 'rate'
    | 'sleepTimer'
    | 'language';

/** One item of the playback queue of the now-playing app. */
export type QueueItem = {
    /** The content item identifier the queue commands take. */
    readonly id: string;

    readonly title: string;
    readonly artist: string;
    readonly album: string;
    readonly albumArtist: string;

    /** The duration in seconds, 0 when unknown. */
    readonly duration: number;

    readonly kind: MediaKind;
    readonly isExplicit: boolean;

    /** The store or app id of the item; empty when the app sends none. */
    readonly contentIdentifier: string;

    /** Whether this is the item that plays now. */
    readonly isCurrent: boolean;
};

/** The part of the queue `refresh()` asks for, in items around the current one. */
export type QueueRange = {
    /** Items before the current one, 0 when omitted. */
    readonly before?: number;

    /** Items after the current one, 10 when omitted. */
    readonly after?: number;
};

/** Where `move()` puts an item, next to another item of the queue. */
export type QueuePosition = {readonly after: string} | {readonly before: string};

/** What the app does once the queue runs out. */
export type QueueEndAction = 'clear' | 'none' | 'reset' | 'autoplay';

export type QueueCommand = 'play' | 'remove' | 'move' | 'clearUpNext' | 'endAction';

export type Lyrics = {
    readonly identifier: string;
    readonly text: string | null;
    readonly available: boolean | null;
    readonly url: string | null;
    readonly catalogId: string | null;
};

/** How the device takes a volume change. The capabilities Absolute and Both map to `absolute`. */
export type VolumeMode = 'absolute' | 'relative' | 'none';

export type VolumeState = {
    /** The volume from 0 to 1, 0 until the device reports one. */
    readonly level: number;

    readonly muted: boolean;
    readonly available: boolean;
    readonly mode: VolumeMode;
};

/** A speaker or TV in the multi-room group. */
export type OutputDevice = {
    /** Identifies the device in the multiroom calls. */
    readonly uid: string;

    readonly name: string;

    /** The model identifier, e.g. `AudioAccessory5,1`; empty when unknown. */
    readonly model: string;

    readonly groupId: string | null;

    /** Whether this is the device the session runs on. */
    readonly isLocal: boolean;

    readonly isGroupLeader: boolean;
    readonly hasVolumeControl: boolean;

    /**
     * The battery level as the device reports it, a 32-bit float; null when the report has none.
     * Which outputs fill it, and on what scale, is not measured.
     */
    readonly batteryLevel: number | null;
};

export type RemoteKey =
    | 'up'
    | 'down'
    | 'left'
    | 'right'
    | 'select'
    | 'menu'
    | 'home'
    | 'playPause'
    | 'volumeUp'
    | 'volumeDown'
    | 'mute'
    | 'channelUp'
    | 'channelDown'
    | 'wake'
    | 'suspend'
    | 'topMenu'
    | 'play'
    | 'pause'
    | 'stop'
    | 'next'
    | 'previous'
    | 'siri'
    | 'screensaver'
    | 'guide'
    | 'pageUp'
    | 'pageDown'
    | 'power';

export type PressMode = 'tap' | 'double' | 'hold';

export type PressOptions = {
    readonly mode?: PressMode;

    /** How long a hold lasts; 500 over Companion Link and 1000 over AirPlay when omitted. */
    readonly holdMs?: number;
};

export type PowerState = 'unknown' | 'asleep' | 'screensaver' | 'awake' | 'idle';

/** The keyboard a text field asks for. */
export type KeyboardType =
    | 'default'
    | 'asciiCapable'
    | 'numbersAndPunctuation'
    | 'url'
    | 'numberPad'
    | 'phonePad'
    | 'namePhonePad'
    | 'emailAddress'
    | 'decimalPad'
    | 'twitter'
    | 'webSearch'
    | 'alphabet'
    | 'passcodePad';

/** The label of the return key of a text field. */
export type ReturnKeyType =
    | 'default'
    | 'go'
    | 'google'
    | 'join'
    | 'next'
    | 'route'
    | 'search'
    | 'send'
    | 'yahoo'
    | 'done'
    | 'emergencyCall'
    | 'continue';

export type TextState = {
    readonly active: boolean;
    readonly text: string;

    /** The title of the field, or null when it has none. */
    readonly title: string | null;

    /** The prompt above the field, or null when it has none. */
    readonly prompt: string | null;

    readonly secure: boolean;
    readonly keyboardType: KeyboardType;
    readonly returnKeyType: ReturnKeyType;
    readonly autocorrection: boolean;
    readonly autocapitalization: boolean;
};

export type App = {
    readonly bundleId: string;
    readonly name: string;
};

export type Account = {
    readonly id: string;
    readonly name: string;
};

export type SwipeDirection = 'up' | 'down' | 'left' | 'right';

export type TouchPhase = 'began' | 'moved' | 'stationary' | 'ended' | 'cancelled';

/**
 * One sample of a finger on the touch surface. `x` runs from 0 (left) to 1 (right), `y` from 0
 * (top) to 1 (bottom).
 */
export type TouchSample = {
    readonly phase: TouchPhase;
    readonly x: number;
    readonly y: number;

    /** The finger, from 1; 1 when omitted. */
    readonly finger?: number;
};

/** One thumbstick of the gamepad. `x` runs from -1 (left) to 1 (right), `y` from -1 (down) to 1 (up). */
export type GamepadThumbstick = {
    readonly x: number;
    readonly y: number;

    /** The click of the stick itself. */
    readonly pressed?: boolean;
};

/**
 * The full state of the gamepad. Analog values run from 0 (released) to 1; a missing field counts
 * as released or centered.
 */
export type GamepadState = {
    readonly dpadUp?: number;
    readonly dpadDown?: number;
    readonly dpadLeft?: number;
    readonly dpadRight?: number;
    readonly buttonA?: number;
    readonly buttonB?: number;
    readonly buttonX?: number;
    readonly buttonY?: number;
    readonly leftShoulder?: number;
    readonly leftTrigger?: number;
    readonly rightShoulder?: number;
    readonly rightTrigger?: number;
    readonly leftThumbstick?: GamepadThumbstick;
    readonly rightThumbstick?: GamepadThumbstick;
    readonly buttonHome?: boolean;
    readonly buttonMenu?: boolean;
    readonly buttonOptions?: boolean;
};

export type Artwork = {
    readonly url: string | null;
    readonly data: Uint8Array | null;

    /** The MIME type, such as `image/jpeg`. */
    readonly mimeType: string;

    /** The artwork identifier of the item, for change detection. */
    readonly identifier: string | null;

    /** The width in pixels, 0 when unknown. */
    readonly width: number;

    /** The height in pixels, 0 when unknown. */
    readonly height: number;
};

export type AnimatedArtwork = {
    readonly format: string;
    readonly url: string | null;
    readonly source?: 'device' | 'apple-music';
};

export type PlayUrlOptions = {
    /** The start position in seconds, 0 when omitted. */
    readonly position?: number;

    readonly signal?: AbortSignal;
};

export type StreamAudioOptions = {
    /**
     * The start volume from 0 to 1, sent as `20 * log10(volume)` dB with -144 dB for 0. The stream
     * starts at -20 dB when omitted.
     */
    readonly volume?: number;

    /**
     * How many earlier packets go out again after each new packet, 0 to 7; 0 when omitted. Each
     * packet then reaches the device `redundancy + 1` times, and the device no longer asks for
     * retransmissions. It costs `redundancy + 1` times the bandwidth. A RAOP stream and a
     * buffered stream ignore it.
     */
    readonly redundancy?: number;

    /**
     * `realtime` (default) streams RTP at the pace of playback. `buffered` (experimental) sends
     * ALAC well ahead over TCP and returns a `BufferedPlayback` that pauses, resumes and
     * seeks. It needs AirPlay on PTP and a receiver that takes ALAC at 44100 Hz for buffered audio; RAOP has no
     * buffered stream.
     */
    readonly mode?: StreamAudioMode;

    /**
     * The bundle identifier of the app the audio comes from, such as `com.apple.Music`. A buffered
     * stream names it as `clientID` in its SETUP; without it the key stays out. A realtime stream
     * ignores it.
     */
    readonly clientId?: string;

    /**
     * Runs when the device passes on a command, such as a tap on a HomePod or "pause" by voice.
     * The stream itself does not react; stop or pause it here. A RAOP receiver
     * sends none.
     */
    onCommand?(command: ReceiverCommand): void;

    readonly signal?: AbortSignal;
};

export type ServiceRecord = {
    readonly name: string;
    readonly port: number;
    readonly txt: Readonly<Record<string, string>>;
};

export type DiscoveredDevice = {
    readonly id: string;
    readonly name: string;

    /** The preferred address, IPv4 when the host has one. */
    readonly address: string;

    /** Every address of the host, IPv4 first; a link-local IPv6 address carries its `%zone`. */
    readonly addresses: readonly string[];

    readonly model: DeviceModel;
    readonly modelName: string;
    readonly family: DeviceFamily;

    /** The TXT `deviceid`, normalized to `AA:BB:CC:DD:EE:FF`; null when the record has no MAC. */
    readonly mac: string | null;

    /**
     * How the AirPlay service wants a client to authenticate, from its status flags; undefined
     * without an AirPlay service. With `pairing: 'pin'`, pair first and pass the credentials.
     */
    readonly auth?: AuthPlan;

    /**
     * Whether an AirPlay sender streamed to the device or played a URL on it at the time of the
     * scan. Some receivers never announce it, so false does not prove that the device is free.
     */
    readonly isReceiving: boolean;

    /** The AirPlay target to construct an `AppleTV` or `HomePod` with. */
    readonly target: DeviceTarget;

    readonly services: {
        readonly airplay?: ServiceRecord;
        readonly companionLink?: ServiceRecord;
        readonly raop?: ServiceRecord;
    };
};
