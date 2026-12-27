/// <reference types="node" preserve="true" />
export {
    AppleDevice,
    AppleTV,
    type AppleTVOptions,
    HomePod,
    HomeView,
    Mac,
    Receiver,
    type ReceiverOptions
} from './device';

export {
    Credentials
} from './credentials/credentials';

export {
    Pairing,
    type PairOptions
} from './pairing/pairing';

export {
    CommandRefusedError,
    UnavailableError
} from './errors';

export {
    AppleProtocolError,
    AuthenticationError,
    CommandError,
    ConnectionClosedError,
    ConnectionError,
    ConnectionTimeoutError,
    CredentialsError,
    DecryptionError,
    DiscoveryError,
    EncryptionError,
    InvalidResponseError,
    PairingError,
    PlaybackError,
    SetupError,
    TimeoutError,
    TLV8PairingError
} from '@apple-protocols/core';

export {
    createDevice,
    discover
} from './discovery/discover';

export type {
    DiscoverOptions
} from '@apple-protocols/core/discovery';

export {
    WAKE_PORTS
} from './lifecycle/resolve';

export {
    streamAudioGroup,
    type GroupDevice,
    type GroupMemberOptions,
    type GroupPlayback,
    type GroupPlaybackEventMap,
    type StreamAudioGroupOptions
} from './media/group';

export {
    getDeviceFamily,
    getDeviceModelName,
    isAirPort,
    isAppleTV,
    isHomePod,
    lookupDeviceModel
} from './deviceModel';

export { DeviceFamily, DeviceModel } from './deviceModels/types';

export type { AccountsControl } from './accounts/accounts';
export type { AppsControl } from './apps/apps';
export type { ArtworkControl } from './artwork/artwork';
export type { GamepadControl } from './gamepad/gamepad';
export type { BufferedPlayback, MediaControl, MediaPlayback, UrlPlayback } from './media/media';
export type { MultiroomControl, MultiroomEventMap } from './multiroom/multiroom';
export type { NowPlayingControl, NowPlayingEventMap } from './nowPlaying/nowPlaying';
export type { PlaybackControl } from './playback/playback';
export type { PowerControl, PowerEventMap } from './power/power';
export type { QueueControl, QueueEventMap } from './queue/queue';
export type { RemoteControl } from './remote/remote';
export type { SystemControl } from './system/system';
export type { TextControl, TextEventMap } from './text/text';
export type { TouchControl } from './touch/touch';
export type { VolumeControl, VolumeEventMap } from './volume/volume';

export type {
    Account,
    AnimatedArtwork,
    App,
    AppleTVCapability,
    Artwork,
    AudioSource,
    AuthPlan,
    Capability,
    CaptionMode,
    ClientIdentity,
    DeviceOptions,
    DeviceSessions,
    DeviceState,
    DeviceTarget,
    DiscoveredDevice,
    GamepadState,
    GamepadThumbstick,
    HomePodCapability,
    KeyboardType,
    LanguageGroup,
    LanguageKind,
    LanguageOption,
    Languages,
    LinkState,
    LogEntry,
    LogLevel,
    Lyrics,
    MediaKind,
    NowPlaying,
    NowPlayingCommand,
    NowPlayingSeries,
    OutputDevice,
    Participant,
    PlaybackState,
    PlayUrlOptions,
    PowerState,
    PressMode,
    PressOptions,
    ProtocolStatus,
    QueueCommand,
    QueueEndAction,
    QueueItem,
    QueuePosition,
    QueueRange,
    RadioStation,
    ReceiverCommand,
    ReceiverTarget,
    ReceiverTransport,
    RemoteKey,
    RepeatMode,
    RetryPhase,
    ReturnKeyType,
    ServiceEndpoint,
    ServiceRecord,
    ShuffleMode,
    SleepTimer,
    Status,
    StatusReason,
    StreamAudioMode,
    StreamAudioOptions,
    SwipeDirection,
    TextState,
    TouchPhase,
    TouchSample,
    VolumeMode,
    VolumeState
} from './types';
