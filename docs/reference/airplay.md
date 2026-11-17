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
| `command(streamId: number, payload: Record<string, unknown> \| ArrayBuffer, sessionUUID: string): Promise<Response>` | A play queue command as `POST /command` |
| `feedback(stats?: Record<string, unknown>): Promise<Response>` | The keepalive |
| `flush(uri: string, headers: Record<string, string>): Promise<Response>` | |
| `flushBuffered(uri: string, headers?: Record<string, string>): Promise<Response>` | |
| `get(path, headers?, timeout?)`, `post(path, body?, headers?, timeout?)`, `put(path, body?, headers?, timeout?)`, `record(path, headers?, timeout?)`, `setup(path, body?, headers?, timeout?)`: `Promise<Response>` | Plain requests |
| `getProperty(property: string): Promise<Response>` | Reads a receiver property such as `Volume` or `ClusterUUID` |
| `setProperty(property: string, body?): Promise<Response>` | Writes a receiver property |
| `scrub(position: number): Promise<Response>` | Seeks URL playback |
| `setAudioMode(mode: string): Promise<Response>` | Such as `default`, `moviePlayback` or `spoken` |
| `setParameter(parameter: string, value: string): Promise<Response>` | `SET_PARAMETER` with a `text/parameters` body |
| `setPeers(path: string, addresses: readonly string[]): Promise<Response>` | `SETPEERS` with our addresses as a plist array, so the receiver knows where to send its PTP messages |
| `setVolume(volume: number): Promise<Response>` | |
| `stop(): Promise<Response>` | Stops URL playback |
| `teardown(path: string, headers?, timeout?): Promise<Response \| undefined>` | Ends the session on the receiver; undefined when the receiver closed the connection first |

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
| `stop(): void` | Stops playback and closes the connection, without TEARDOWN |

### AudioPlayback

`AirPlaySession.streamAudio()` creates it. The constructor takes internal parts.

| Member | Description |
| --- | --- |
| `ended: Promise<void>` | Resolves when the source ran out and TEARDOWN went out; rejects when the stream failed or was stopped halfway |
| `signal: AbortSignal` | |
| `stats: AudioStreamStats` | |
| `stop(): void` | Stops the source and closes the connection, without TEARDOWN |

## Timing

### TimingServer

The NTP timing server. RAOP always uses it. An AirPlay 2 session uses it as the fallback when PTP cannot serve the receiver; pass it as the `timing` option of `connect()`, after `listen()`.

| Member | Description |
| --- | --- |
| `constructor(options?: {logger?: Logger})` | Errors of the socket go to `logger` |
| `port: number` | The UDP port; 0 until bound |
| `listen(): Promise<void>` | Binds a random port |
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
| `StreamAudioOptions` | `{volumeDb?: number; signal?: AbortSignal}` |
| `PtpRole` | `'master' \| 'slave'`; `slave` once the node follows the receiver's clock |
| `PtpPeerStatus` | `{address: string; role: PtpRole; grandmaster: string; delayNs: number \| null; samples: number; sessions: number}`. `grandmaster` is the clock identity in hex, `delayNs` the path delay of the best sample, `samples` the samples in the offset filter (known from 12), `sessions` the sessions that use the peer |
| `PlaybackInfo` | `{duration?; position?; rate?; readyToPlay?; error?: {code; domain}; state?: PlayQueueState}` |
| `PlayQueueCommand` | `Record<string, unknown>` |
| `PlayQueueState` | `'loading' \| 'playing' \| 'paused' \| 'stopped'` |
| `AudioSource` | `{duration: number; readFrames(count: number): Promise<Buffer \| null>; reset(); start(); stop()}`; 44100 Hz stereo signed 16-bit big-endian PCM |
| `AudioStreamStats` | `{packetsSent; retransmitRequests; retransmitsFulfilled; retransmitsFailed; packetLossRate; totalBytesSent}` |
| `DataChannelEventMap` | `rawMessage` plus one entry per `MrpMessageName` |
| `EventChannelEventMap` | `command`, `playQueue`, `duckAudio`, `unduckAudio`, `sessionDied` |
| `AirPlayDiscoveryResult` | `DiscoveryResult & {features?: bigint}` |
| `AirPlayFeatureFlagName` | `string` |
| `AuthPlan` | `{pairing: 'transient' \| 'pin'; password: boolean; homeAccessControl: boolean}`. `pairing` is `pin` when the status flags ask for a PIN or a one-time pairing. `password` is one an AirPlay 2 session cannot answer; RAOP can. `homeAccessControl` says a home manages access, not which pairing a client needs |

## Client identity

`identity` in `ConnectOptions` and `PairOptions` overrides what the client presents. A field you leave out keeps its default. The defaults are name `Apple Protocols` (`DEFAULT_CLIENT_NAME` of `@apple-protocols/core/transport`), model `iPhone17,3`, OS `iPhone OS` 26.3 (`25D63`), source version `935.7.1`, bundle `com.apple.TVRemote` version `700`. The name goes into the SETUP body, the URL playback body, the MRP device info and the pair-setup M5 message.
