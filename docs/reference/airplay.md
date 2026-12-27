# @apple-protocols/airplay

```ts
import { AirPlaySession, connect, pair } from '@apple-protocols/airplay';
```

See [Sessions and channels](/protocols/airplay) and [URLs and audio streams](/protocols/airplay-media).

## Sessions

| Export | Description |
| --- | --- |
| `connect(target: AirPlayTarget, options?: ConnectOptions): Promise<AirPlaySession>` | TCP, `GET /info`, pair-verify or a transient pairing, then encryption. Throws `PairingError`, `ConnectionClosedError`, `CredentialsError` when the receiver refuses a transient pairing (470) and needs a PIN pairing, and `SetupError` when `ptp` cannot serve the receiver (no `SupportsPTP`, or ports 319 and 320 cannot be bound) and there is no `timing` to fall back on |
| `pair(target: AirPlayTarget, options?: PairOptions): Promise<PinPairing>` | Starts a PIN pairing; the receiver shows its PIN once this resolves |

### AirPlaySession

`class AirPlaySession extends EventEmitter<{closed: [reason: SessionCloseReason, error?: Error]}>`

| Member | Description |
| --- | --- |
| `closeReason: SessionCloseReason \| undefined` | Why the session ended; undefined while open |
| `context: Context` | |
| `control` | The encrypted RTSP control channel; see [ControlChannel](#controlchannel) |
| `features: bigint` | The feature mask from `/info` |
| `info: Record<string, any>` | The `/info` plist |
| `isOpen: boolean` | |
| `pairingId: Buffer` | Our pairing identifier |
| `remoteControl: RemoteControlChannels \| undefined` | The data and event channels once remote control is open |
| `sessionUUID: string` | Identifies the session in SETUP bodies |
| `signal: AbortSignal` | Aborts with a `ConnectionClosedError` when the session ends |
| `supportsUrlPlayback: boolean` | Whether the receiver plays a URL itself |
| `target: AirPlayTarget` | |
| `timingProtocol: TimingProtocol` | The timing every SETUP of the session announces, chosen after `/info` |
| `hasFeature(feature: bigint): boolean` | |
| `close(): Promise<void>` | Ends the session and every connection on it, without TEARDOWN |
| `openRemoteControl(options?: RemoteControlOptions): Promise<RemoteControlChannels>` | SETUP, event channel, RECORD, data channel and keepalive. Throws `SetupError`, `ConnectionClosedError` |
| `playUrl(url: string, options?: PlayUrlOptions): Promise<UrlPlayback>` | URL playback on a connection of its own. Throws `PlaybackError`, `SetupError` |
| `streamAudio(source: AudioSource, options?: StreamAudioOptions): Promise<AudioPlayback>` | An audio stream on a connection of its own, in PCM or ALAC, timed with PTP or NTP. Throws `PlaybackError`, and `SetupError` when a SETUP fails or the session has no timing (`timingProtocol` is `none`) |
| `streamAudio(source: AudioSource, options: StreamAudioOptions & {mode: 'buffered'}): Promise<BufferedAudioPlayback>` | Experimental. A buffered stream (type 103) in ALAC over TCP. Throws `PlaybackError` when the session is not on PTP, the receiver does not advertise `SupportsBufferedAudio` or names buffered formats without ALAC at 44100 Hz. It sends 16 bits when the receiver lists them, otherwise 24 bits; 48000 Hz is not supported |
| event `closed` | Fires once, with the reason and an optional error |

The constructor takes the parts of a finished handshake. Use `connect()`.

### PinPairing

| Member | Description |
| --- | --- |
| `signal: AbortSignal` | Aborts when the pairing connection closes |
| `pin(code: string): Promise<AccessoryCredentials>` | Runs pair-setup M1 to M6. A wrong PIN rejects with `PairingError` and leaves the connection open |
| `close(): void` | Closes the pairing connection |

## Channels

### ControlChannel

`class ControlChannel extends RtspClient`, the type of `AirPlaySession.control`. The entry point does not export the class. Reach it through a session.

| Member | Description |
| --- | --- |
| `activeRemoteId: string`, `dacpId: string`, `sessionId: string` | The session headers |
| `isEncrypted: boolean` | |
| `pendingTeardown: Promise<void> \| undefined` | Settles once the TEARDOWN in flight is answered, times out or loses its connection |
| `enableEncryption(readKey: Buffer, writeKey: Buffer): void` | Switches to encrypted frames |
| `authSetup(): Promise<Response>` | `POST /auth-setup` with a fresh Curve25519 public key, for an MFi receiver |
| `command(streamId: number \| bigint, payload: Record<string, unknown> \| ArrayBuffer, sessionUUID: string): Promise<Response>` | A play queue command as `POST /command` |
| `feedback(stats?: Record<string, unknown>): Promise<Response>` | The keepalive |
| `flush(uri: string, headers: Record<string, string>): Promise<Response>` | |
| `flushBuffered(uri: string, body: Record<string, unknown>): Promise<Response>` | `FLUSHBUFFERED` with a plist body: `flushUntilSeq` plus `flushUntilTS` or `flushUntilMediaTimeValue`/`flushUntilMediaTimeScale`, optionally the same keys with `flushFrom` |
| `get(path, headers?, timeout?)`, `post(path, body?, headers?, timeout?)`, `put(path, body?, headers?, timeout?)`, `record(path, headers?, timeout?)`, `setup(path, body?, headers?, timeout?)`: `Promise<Response>` | Plain requests |
| `getProperty(property: string): Promise<Response>` | Reads a receiver property such as `Volume` or `ClusterUUID` |
| `setProperty(property: string, body?): Promise<Response>` | Writes a receiver property |
| `scrub(position: number): Promise<Response>` | Seeks URL playback |
| `setAudioMode(mode: string): Promise<Response>` | Such as `default`, `moviePlayback` or `spoken` |
| `setParameter(parameter: string, value: string): Promise<Response>` | `SET_PARAMETER` with a `text/parameters` body |
| `setMagicCookie(path: string, body: Record<string, unknown>): Promise<Response>` | `SETMAGICCOOKIE` with `magicCookie` and `magicCookieID`, the decoder configuration of a buffered stream |
| `setPeers(path: string, addresses: readonly string[]): Promise<Response>` | `SETPEERS` with our addresses as a plist array, so the receiver knows where to send its PTP messages |
| `setRate(path: string, body: Record<string, unknown>): Promise<Response>` | `SETRATE`: `rate` 1 from `mediaTimeValue`/`mediaTimeScale`; the answer names the network time the receiver renders that media time at |
| `setRateAnchorTime(path: string, body: Record<string, unknown>): Promise<Response>` | `SETRATEANCHORTIME`; `{rate: 0}` pauses a buffered stream |
| `setVolume(volume: number): Promise<Response>` | |
| `stop(): Promise<Response>` | Stops URL playback |
| `teardown(path: string, headers?, timeout?): Promise<Response \| undefined>` | Ends the session on the receiver; undefined when the receiver closed the connection first |
| `teardownStreams(path: string, streams: readonly Record<string, unknown>[]): Promise<Response>` | `TEARDOWN` with `{streams}`, such as `[{streamID, type: 103}]`; the session stays |

Requests resolve with any status. The caller checks it.

### DataChannel

`class DataChannel extends EncryptedChannel<DataChannelEventMap>`

| Member | Description |
| --- | --- |
| `constructor(context: Context, address: string, port: number, sharedSecret: Buffer, seed: bigint)` | |
| `exchange(message: ProtocolMessage \| [ProtocolMessage, DescExtension], timeout?: number): Promise<ProtocolMessage>` | Resolves with the reply with the same identifier. Throws `TimeoutError`, `ConnectionClosedError` |
| `send(message: ProtocolMessage \| [ProtocolMessage, DescExtension]): void` | Sends without waiting. Throws `ConnectionClosedError` |
| events | `rawMessage` for every message, then one event per MRP message name with the decoded extension |

### EventChannel

`class EventChannel extends EncryptedChannel<EventChannelEventMap>`

| Member | Description |
| --- | --- |
| `constructor(context: Context, address: string, port: number, sharedSecret: Buffer)` | |
| `respond(status: number, statusText: string, headers?, body?: Buffer): void` | Answers a request of the receiver |
| event `command: [data: Record<string, unknown>]` | Any `POST /command` |
| event `playQueue: [event: PlayQueueCommand]` | A decoded play queue command |
| event `duckAudio`, `unduckAudio: [data: Record<string, unknown>]` | |
| event `sessionDied: []` | The receiver ended the session |


## Playback

`UrlPlayback` and `AudioPlayback` share one shape for waiting until playback is done: `ended: Promise<void>`. RAOP and `@apple-protocols/devices` use the same shape.

### UrlPlayback

| Member | Description |
| --- | --- |
| `signal: AbortSignal` | Aborts when the playback's connection closes |
| `static start(channels, url: string, position: number): Promise<UrlPlayback>` | Used by `AirPlaySession.playUrl()`; the constructor is private |
| `ended: Promise<void>` | Resolves when playback ends, then closes the connection; rejects with `PlaybackError` when the receiver reports an error. Lazy: the first read starts watching the play queue, or polling `/playback-info` on a receiver without one |
| `getPlaybackInfo(): Promise<PlaybackInfo \| null>` | Empty when nothing plays, null when the receiver did not answer |
| `pause(): Promise<void>`, `resume(): Promise<void>` | Rate 0 and rate 1. Throws `PlaybackError` when playback ended or the receiver refuses |
| `seek(seconds: number): Promise<void>` | Jumps to a position. Resolves when the receiver accepted it, before it plays there. Throws `RangeError` on a negative position, `PlaybackError` when playback ended or the receiver refuses |
| `stop(): void` | Stops playback and closes the connection, without TEARDOWN |

### AudioPlayback

`AirPlaySession.streamAudio()` creates it. The constructor takes internal parts.

| Member | Description |
| --- | --- |
| `mode: 'realtime'` | |
| `ended: Promise<void>` | Resolves when the source ran out and TEARDOWN went out; rejects when the stream failed or was stopped halfway |
| `signal: AbortSignal` | |
| `stats: AudioStreamStats` | |
| `stop(): void` | Stops the source and closes the connection, without TEARDOWN |

### BufferedAudioPlayback

Experimental. `AirPlaySession.streamAudio()` with `mode: 'buffered'` creates it. The constructor takes internal parts. The receiver holds seconds of audio ahead, so the stream pauses, resumes and seeks without a new stream.

| Member | Description |
| --- | --- |
| `mode: 'buffered'` | |
| `ended: Promise<void>` | Resolves when the source ran out, played out and TEARDOWN went out; rejects when the stream failed or was stopped halfway |
| `signal: AbortSignal` | |
| `stats: BufferedAudioStats` | |
| `paused: boolean` | True after `pause()`, and until playback started |
| `position: number` | The play position in seconds of the source, estimated from the anchor the receiver picked |
| `canSeek: boolean` | Whether the source has `seek()` |
| `pause(): Promise<void>` | `SETRATEANCHORTIME` at rate 0; the receiver keeps what it holds |
| `resume(): Promise<void>` | `SETRATE` at rate 1 from the held position |
| `seek(seconds: number): Promise<void>` | Rate 0, `FLUSHBUFFERED` of everything sent, the source from `seconds`, and rate 1 again when it was playing. Throws `PlaybackError` when the source cannot seek |
| `stop(): void` | Stops the source and closes the connection, without TEARDOWN |

### streamAudioGroup

`streamAudioGroup(source: AudioSource, members: readonly GroupAudioMemberOptions[], options: GroupAudioOptions = {}): Promise<GroupAudioPlayback>`

Streams one source to several receivers in sync. Every member gets a connection of its own with its own format (PCM or ALAC), encryption and retransmissions. The group reads the source once per packet and sends it to every member with the same RTP timestamps. One anchor and one latency (11025 frames) hold for the whole group, so the sync packets of all members describe the same local moment, each on the clock of its own receiver: PTP through that receiver's timeline, NTP through the shared timing server. A group may mix PTP and NTP sessions.

It resolves once at least one member plays. A member that failed to join is reported through `memberEnded` right after. It throws `SetupError` when a session has no timing (`timingProtocol` is `none`), the list is empty or a session appears twice, and `ConnectionClosedError` when the signal aborted before a member joined. The source is stopped in every case.

```ts
import { streamAudioGroup } from '@apple-protocols/airplay';

const group = await streamAudioGroup(source, [
    {session: kitchen, volumeDb: -20},
    {session: living}
]);

group.on('memberEnded', (session, error) => console.warn(session.target.address, 'left', error));

await group.add({session: office});
await group.setVolume(living, -15);
await group.ended;
```

### GroupAudioPlayback

`class GroupAudioPlayback extends EventEmitter<GroupAudioEventMap>`. `streamAudioGroup()` creates it; the constructor takes internal parts.

| Member | Description |
| --- | --- |
| `members: readonly GroupAudioMember[]` | The members in the order they joined |
| `ended: Promise<void>` | Resolves once the source ran out and every member got its padding and TEARDOWN, or the last member was removed. Rejects on `stop()`, on the signal, when the source failed, or with the error of the last member that failed |
| `signal: AbortSignal` | Aborts when the group ended |
| `add(member: GroupAudioMemberOptions): Promise<void>` | Joins a receiver at the running RTP position with the group's anchor: FLUSH with that position, the marker bit on its first packet. Throws `SetupError` when the session has no timing or is a member already, `ConnectionClosedError` when the group ended |
| `remove(session: AirPlaySession): Promise<void>` | Sends TEARDOWN to one member and closes its connection; the others keep playing |
| `setVolume(session: AirPlaySession, volumeDb: number): Promise<void>` | The stream volume of one member, -144 to 0. Throws `PlaybackError` when the session is not a member |
| `stop(): void` | Stops the source and closes every member's connection, without TEARDOWN |
| event `memberEnded: [session: AirPlaySession, error?: Error]` | A member left: without an error after `remove()`, with one when its connection closed or its stream failed. The group ends after its last member |
| event `command: [session: AirPlaySession, command: ReceiverCommand]` | A member passed on a command, such as a tap on a HomePod. The group itself does not react |

## Timing

### TimingServer

The NTP timing server. RAOP always uses it. An AirPlay 2 session uses it as the fallback when PTP cannot serve the receiver; pass it as the `timing` option of `connect()`, after `listen()`.

| Member | Description |
| --- | --- |
| `constructor(options?: {logger?: Logger})` | Errors of the sockets go to `logger` |
| `port: number` | The UDP port; 0 until bound |
| `listen(): Promise<void>` | Binds a random IPv4 port, plus an IPv6 socket on the same port when that port is free there too |
| `close(): void` | |
| `onMessage(data: Buffer, info: RemoteInfo): void`, `onError(err: Error): void` | Socket handlers |

### PtpNode

The IEEE 1588 (PTP) node of a process. It owns the two PTP sockets on UDP 319 and 320 and keeps a clock (a `PtpPeer`, internal) per receiver. Receivers send PTP to those ports only, and one process per host can hold them. Pass one node as the `ptp` option of every `connect()`. Each session that uses PTP adds its receiver as a peer and removes it when it closes. Toward each peer the node starts as grandmaster and follows a receiver that announces a better clock.

| Member | Description |
| --- | --- |
| `constructor(options?: {logger?: Logger})` | The node logs to `logger` |
| `listen(): Promise<void>` | Binds 319 and 320. There is no fallback port: when either cannot be bound (no permission, or another process holds it), it closes what it opened and throws a `SetupError`; the next call tries again. A session calls it too. Throws `ConnectionClosedError` after `close()` |
| `close(): void` | Stops every peer and closes the sockets. A closed node does not listen again |
| `listening: boolean` | Whether the node holds 319 and 320 |
| `eventPort: number`, `generalPort: number` | The bound ports (319 and 320); 0 while not bound |
| `clockIdentity: Buffer \| null` | Our EUI-64 clock identity, from the MAC of the interface the first session connects from. Random when that interface has no usable MAC. Null before the first session |
| `peers: readonly PtpPeerStatus[]` | The clock per receiver |
| `peer(address: string): PtpPeerStatus \| null` | The clock toward one receiver, or null when no session uses it |
| `onEventPacket()`, `onGeneralPacket()`, `onSocketError()` | Socket handlers |

## Discovery and features

| Export | Description |
| --- | --- |
| `AIRPLAY_SERVICE` | `'_airplay._tcp.local'` |
| `discover(options?: DiscoverOptions): Promise<AirPlayDiscoveryResult[]>` | The AirPlay receivers on the network; `DiscoverOptions` comes from `@apple-protocols/core/discovery` |
| `toTarget(result: DiscoveryResult): AirPlayTarget` | The connect target for a result |
| `withFeatures(result: DiscoveryResult): AirPlayDiscoveryResult` | Adds the parsed feature mask |
| `parseFeatures(features: string): bigint` | Reads a `features` TXT value: one hex value or `low,high` |
| `AirPlayFeatureFlags: Record<string, bigint>` | Feature flags by name |
| `hasFeatureFlag(features: bigint, flag: bigint): boolean` | |
| `describeFlags(features: bigint): AirPlayFeatureFlagName[]` | The names of the flags that are set |
| `getProtocolVersion(txt: Record<string, string>): 1 \| 2` | |
| `getAuthPlan(txt: Record<string, string>): AuthPlan` | How the receiver wants a client to authenticate, from its status flags. A forecast; the receiver decides at connect time |
| `isPasswordRequired(txt: Record<string, string>): boolean` | |
| `isReceiving(txt: Record<string, string>): boolean` | Whether a sender streams to the receiver or plays a URL on it, also while paused. Some receivers never announce it |
| `isRemoteControlSupported(txt: Record<string, string>): boolean` | |
| `generateActiveRemoteId(): string`, `generateDacpId(): string`, `generateSessionId(): string` | Random identifiers for RTSP headers |
| `AUDIO_SAMPLE_RATE` (44100), `AUDIO_CHANNELS` (2), `AUDIO_BYTES_PER_CHANNEL` (2) | The audio format |

## Types

| Type | Definition |
| --- | --- |
| `AirPlayTarget` | `{address: string; port?: number; id?: string; txt?: Readonly<Record<string, string>>; features?: bigint}` |
| `ConnectOptions` | `{credentials?: AccessoryCredentials; context?: Context; identity?: DeviceIdentity; ptp?: PtpNode; timing?: TimingServer; signal?: AbortSignal}`. After `/info` the session picks PTP when `ptp` can bind its ports and the receiver advertises `SupportsPTP`, otherwise NTP when `timing` is set, otherwise no timing |
| `TimingProtocol` | `'ptp' \| 'ntp' \| 'none'` |
| `PairOptions` | `Pick<ConnectOptions, 'context' \| 'identity' \| 'signal'>` |
| `SessionCloseReason` | `'local' \| 'remote' \| 'timeout' \| 'error'` |
| `RemoteControlChannels` | `{data: DataChannel; events: EventChannel}` |
| `RemoteControlOptions` | `{subscribe?(data: DataChannel): void}` |
| `PlayUrlOptions` | `{position?: number; signal?: AbortSignal}` |
| `StreamAudioMode` | `'realtime' \| 'buffered'` |
| `ReceiverCommand` | What a receiver asks the sender of a stream: `{type: 'play' \| 'pause' \| 'togglePlayPause' \| 'stop' \| 'next' \| 'previous'}`, `{type: 'skipForward' \| 'skipBackward'; seconds?: number}` or `{type: 'volume'; level: number}`, the receiver's own volume from 0 to 1 |
| `StreamAudioOptions` | `{volumeDb?: number; redundancy?: number; mode?: StreamAudioMode; clientId?: string; onCommand?(command: ReceiverCommand): void; signal?: AbortSignal}`. `onCommand` runs when the receiver passes on a command, such as a tap on a HomePod; the stream itself does not react. `redundancy` (0 to 7, 0 when omitted) is how many earlier packets go out again after each new packet; SETUP announces it as `redundantAudio` and the receiver then sends no NACKs. Another value throws a `RangeError`. A buffered stream ignores it. `mode` is `realtime` when omitted. `clientId` is the bundle identifier of the app the audio comes from; a buffered stream names it as `clientID` in its SETUP, a realtime stream ignores it |
| `BufferedAudioStats` | `{packetsSent; totalBytesSent; bufferedSeconds}`; `bufferedSeconds` is the audio the receiver holds ahead of its play position |
| `GroupAudioMemberOptions` | `{session: AirPlaySession; volumeDb?: number}`; -20 dB when `volumeDb` is omitted |
| `GroupAudioOptions` | `{redundancy?: number; signal?: AbortSignal}`; `redundancy` holds for every member, as in `StreamAudioOptions`. The signal stops the group |
| `GroupAudioMemberState` | `'joining' \| 'playing'` |
| `GroupAudioMember` | `{session: AirPlaySession; state: GroupAudioMemberState; stats: AudioStreamStats \| null}`; `stats` is null while the member joins |
| `GroupAudioEventMap` | `memberEnded`, `command` |
| `PtpRole` | `'master' \| 'slave'`; `slave` once the node follows the receiver's clock |
| `PtpPeerStatus` | `{address: string; role: PtpRole; grandmaster: string; delayNs: number \| null; samples: number; sessions: number}`. `grandmaster` is the clock identity in hex, `delayNs` the path delay of the best sample, `samples` the samples in the offset filter (known from 12), `sessions` the sessions that use the peer |
| `PlaybackInfo` | `{duration?; position?; rate?; readyToPlay?; error?: {code; domain}; state?: PlayQueueState}` |
| `PlayQueueCommand` | `Record<string, unknown>` |
| `PlayQueueState` | `'loading' \| 'playing' \| 'paused' \| 'stopped'` |
| `AudioSource` | `{duration: number; readFrames(count: number): Promise<Buffer \| null>; reset(); start(); stop(); seek?(seconds: number)}`; 44100 Hz stereo signed 16-bit big-endian PCM. `seek()` is optional; a buffered stream seeks only a source that has it |
| `AudioStreamStats` | `{packetsSent; retransmitRequests; retransmitsFulfilled; retransmitsFailed; packetLossRate; totalBytesSent}` |
| `DataChannelEventMap` | `rawMessage` plus one entry per `MrpMessageName` |
| `EventChannelEventMap` | `command`, `playQueue`, `duckAudio`, `unduckAudio`, `sessionDied` |
| `AirPlayDiscoveryResult` | `DiscoveryResult & {features?: bigint}` |
| `AirPlayFeatureFlagName` | `string` |
| `AuthPlan` | `{pairing: 'transient' \| 'pin'; password: boolean; homeAccessControl: boolean}`. `pairing` is `pin` when the status flags ask for a PIN or a one-time pairing. `password` is one an AirPlay 2 session cannot answer; RAOP can. `homeAccessControl` says a home manages access, not which pairing a client needs |

## Client identity

`identity` in `ConnectOptions` and `PairOptions` overrides what the client presents. A field you leave out keeps its default. The defaults are name `Apple Protocols` (`DEFAULT_CLIENT_NAME` of `@apple-protocols/core/transport`), model `iPhone17,3`, OS `iPhone OS` 26.3 (`25D63`), source version `935.7.1`, bundle `com.apple.TVRemote` version `700`. The name goes into the SETUP body, the URL playback body, the MRP device info and the pair-setup M5 message.
