# @apple-protocols/devices

```ts
import { AppleTV, HomePod } from '@apple-protocols/devices';
```

## Devices

### AppleDevice

`abstract class AppleDevice<TCapability extends AppleTVCapability = Capability> extends EventEmitter<{status: [status: Status]}>`

The base of `AppleTV`, `HomePod`, `HomeView` and `Mac`. Its constructor is protected. See [Devices](/guide/devices).

| Member | Description |
| --- | --- |
| `address: string` | The current address |
| `id: string` | The target id, or the address |
| `model: DeviceModel` | From `modelName` |
| `modelName: string` | The model identifier, such as `AudioAccessory5,1`; empty until known |
| `name: string` | From the TXT record or `/info`; the id until known |
| `sessions: DeviceSessions` | The protocol sessions in use now |
| `status: Status` | The current status |
| `artwork: ArtworkControl` | [Artwork](/guide/now-playing#artwork) |
| `media: MediaControl` | [URLs and audio streams](/guide/media) |
| `multiroom: MultiroomControl` | [Multiroom](/guide/multiroom) |
| `nowPlaying: NowPlayingControl` | [Now playing](/guide/now-playing) |
| `playback: PlaybackControl` | [Playback](/guide/playback) |
| `queue: QueueControl` | [Playback queue](/guide/playback#the-playback-queue) |
| `remote: RemoteControl` | [Remote](/guide/remote) |
| `volume: VolumeControl` | [Volume](/guide/volume) |
| `connect(): Promise<void>` | Keeps the device connected until `disconnect()`. Resolves the first time it is connected or degraded; rejects when the first attempt and the quick retries failed. Works right after a `disconnect()` you did not await |
| `disconnect(): Promise<void>` | Stops every retry, clears the announced values and emits `disconnected` at once, then resolves once every session closed. Idempotent |
| `supports(capability: TCapability): boolean` | Whether the capability works now |
| `static pair(target: DeviceTarget, options: PairOptions = {}): Promise<Pairing>` | Starts a PIN pairing so the receiver can show the PIN. All four device classes inherit it |
| event `status` | Fires on every change of the status |
| protected `reset(): void` | Clears the announced values at the start of `disconnect()`; `AppleTV` overrides it to reset power |
| protected `mediaRemoteState`, `companionLinkState` | The protocol models of the device |

### AppleTV

`class AppleTV extends AppleDevice<AppleTVCapability>`

| Member | Description |
| --- | --- |
| `constructor(target: DeviceTarget, options: AppleTVOptions = {})` | |
| `accounts: AccountsControl` | User accounts |
| `apps: AppsControl` | Apps |
| `gamepad: GamepadControl` | Virtual game controller |
| `power: PowerControl` | Power state, wake and sleep |
| `system: SystemControl` | System settings and Siri |
| `text: TextControl` | Text input |
| `touch: TouchControl` | Touch surface |

### HomePod

`class HomePod extends AppleDevice<HomePodCapability>`

| Member | Description |
| --- | --- |
| `constructor(target: DeviceTarget, options: DeviceOptions = {})` | A HomePod, HomePod mini or second generation HomePod |

### HomeView and Mac

`class HomeView extends AppleDevice` and `class Mac extends AppleDevice` both take `(target: DeviceTarget, options: DeviceOptions = {})`. Both maintain an AirPlay connection and accept PIN credentials. `HomeView` opens the Media Remote tunnel. `Mac` uses the session for media and reports URL playback support from AirPlay feature flags. Both leave `sessions.companionLink` undefined.

### Receiver

`class Receiver`

An audio receiver such as a speaker, a TV or an AirPort Express. Each stream opens its own connection and closes it when the stream ends.

| Member | Description |
| --- | --- |
| `constructor(target: ReceiverTarget, options: ReceiverOptions = {})` | |
| `address: string`, `id: string` | The address, and the target id or the address |
| `model: DeviceModel`, `modelName: string` | From the TXT record; `modelName` is empty when unknown |
| `transport: ReceiverTransport` | The transport a stream uses: the `transport` option, otherwise AirPlay when the target has that service and RAOP when it has only RAOP |
| `streamAudio(source: AudioSource, options?: StreamAudioOptions): Promise<MediaPlayback>` | Resolves once the stream is set up. A new stream stops the previous one. Throws `CredentialsError` when an AirPlay receiver needs a PIN pairing, `SetupError` when a given `PtpNode` cannot serve an AirPlay receiver and there is no timing server to fall back on, `UnavailableError` when there is no timing (`timing: false`, or the shared timing could not start), `PlaybackError` when the receiver takes neither PCM nor ALAC at 44100 Hz, 16-bit stereo. With `mode: 'buffered'` (experimental) it resolves a `BufferedPlayback`; it throws `UnavailableError` (`unsupported`) over RAOP and `PlaybackError` when the session is not on PTP or the receiver takes no ALAC at 44100 Hz (16 or 24-bit) for buffered audio |
| `static pair(target: ReceiverTarget, options: PairOptions = {}): Promise<Pairing>` | Starts a PIN pairing over AirPlay |

## Group streams

### streamAudioGroup

`streamAudioGroup(source: AudioSource, devices: readonly GroupDevice[], options: StreamAudioGroupOptions = {}): Promise<GroupPlayback>`

Streams one source to several devices in sync. An `AppleDevice` uses its live AirPlay session, and a `Receiver` uses a connection the group opens with timing of its own. A sleeping Apple TV wakes first. It resolves once at least one device plays. A device that failed to join is reported through `memberEnded` right after. A member that starts a stream of its own (`media.streamAudio()` or `Receiver.streamAudio()`) leaves the group, and joining a group stops the device's own stream.

It throws `UnavailableError` when no device can join because AirPlay is down, the receiver streams over RAOP, or there is no timing. It throws `SetupError` when the list is empty or holds a device twice.

### GroupPlayback

`interface GroupPlayback extends MediaPlayback, EventEmitter<GroupPlaybackEventMap>`. An interface, so `instanceof` does not work on it.

| Member | Description |
| --- | --- |
| `kind: 'audio'` | |
| `members: readonly GroupDevice[]` | The members that play or join, in the order they joined |
| `ended: Promise<void>` | Resolves once the source ran out and every member got its TEARDOWN, or the last member was removed. Rejects on `stop()`, on the signal, or with the error of the last member that failed |
| `add(device: GroupDevice, options?: GroupMemberOptions): Promise<void>` | Joins a device at the running position. Throws `UnavailableError` when the device cannot join, `ConnectionClosedError` when the group ended |
| `remove(device: GroupDevice): Promise<void>` | Sends TEARDOWN to one member; the others keep playing |
| `setVolume(device: GroupDevice, level: number): Promise<void>` | The stream volume of one member, 0 to 1 as in `streamAudio()`. Throws `PlaybackError` when the device is not a member |
| `stop(): void` | Stops the source and closes every member's connection |
| event `change: [members: readonly GroupDevice[]]` | A member joined or left, or the group ended with an empty list |
| event `memberEnded: [device: GroupDevice, error?: Error]` | A member left: without an error after `remove()` or a stream of its own, with one when it failed |
| event `command: [device: GroupDevice, command: ReceiverCommand]` | A member passed on a command, such as a tap on a HomePod. The group itself does not react |

## Discovery

| Export | Description |
| --- | --- |
| `discover(options: DiscoverOptions = {}): Promise<DiscoveredDevice[]>` | One multicast scan for AirPlay, Companion Link and RAOP; services of one host merge by address |
| `createDevice(found: DiscoveredDevice, options: AppleTVOptions = {}): AppleTV \| HomePod \| HomeView \| Mac \| Receiver` | Returns the device for the Apple TV or HomePod family, or for a HomeView or Mac that advertises AirPlay. Other results get a `Receiver` |
| `WAKE_PORTS: readonly number[]` | Ports knocked on to wake a device: `[7000, 3689, 49152, 32498]` |

## Credentials and pairing

### Credentials

`class Credentials`

| Member | Description |
| --- | --- |
| `static from(credentials: AccessoryCredentials): Credentials` | Wraps credentials from a protocol `pair()` |
| `static parse(value: string \| Readonly<Record<string, unknown>>): Credentials` | Reads the string form, an object with the five fields (hex or base64), or JSON of such an object. Throws `CredentialsError` |
| `toString(): string` | `cw1.` and five base64url fields |
| `toFields(): {accessoryIdentifier; accessoryLongTermPublicKey; pairingId; publicKey; secretKey}` | The five fields as strings, the binary ones as hex: the object form `parse()` reads. For storage an older release has to keep reading |
| `toJSON(): string` | The same as `toString()` |

The constructor is private.

### Pairing

`class Pairing`

| Member | Description |
| --- | --- |
| `static start(target: DeviceTarget, options?: PairOptions): Promise<Pairing>` | What the `pair()` of a device class calls |
| `pin(code: string): Promise<Credentials>` | Runs pair-setup with the PIN. Closes the connection on success; a wrong PIN keeps it open |
| `close(): void` | Closes the connection without credentials |

Start one with `AppleTV.pair()`, `HomePod.pair()` or `Receiver.pair()`. The name the receiver shows and lists for the pairing is `identity.name`, `Apple Protocols` when omitted.

## Errors

The entry point re-exports every error class of `@apple-protocols/core`, so all errors import from `@apple-protocols/devices`. These are `AppleProtocolError`, `AuthenticationError`, `CommandError`, `ConnectionClosedError`, `ConnectionError`, `ConnectionTimeoutError`, `CredentialsError`, `DecryptionError`, `DiscoveryError`, `EncryptionError`, `InvalidResponseError`, `PairingError`, `PlaybackError`, `SetupError`, `TimeoutError` and `TLV8PairingError`. See [Logging and errors](/guide/logging-and-errors#errors) for the hierarchy.

### CommandRefusedError

`class CommandRefusedError extends CommandError`

The device refused a playback command, for example because nothing plays or the app does not handle it. Every `playback.*` method throws it.

| Member | Description |
| --- | --- |
| `constructor(reason: string, status: string, description: string \| null = null)` | |
| `static from(error: SendCommandError): CommandRefusedError` | Translates the protocol error of `@apple-protocols/airplay/mrp`; that error becomes the `cause` |
| `reason: string` | The send error in lower camel case, such as `applicationNotFound`, `timedOut` or `noError` |
| `status: string` | The handler status, such as `noActionableNowPlayingItem`, `unsupportedCommand`, `commandFailed` or `success` |
| `description: string \| null` | The device's own explanation, null when it gave none |

### UnavailableError

`class UnavailableError extends AppleProtocolError`

| Member | Description |
| --- | --- |
| `constructor(capability: string, reason: 'disconnected' \| 'unsupported', message?: string)` | |
| `capability: string` | The capability that was called |
| `reason: 'disconnected' \| 'unsupported'` | Its protocol is down, or the device cannot do it |

## Device models

| Export | Description |
| --- | --- |
| `enum DeviceModel` | `Unknown`, `AppleTVGen1`, `AppleTVGen2`, `AppleTVGen3`, `AppleTVHD`, `AppleTV4K`, `AppleTV4KGen2`, `AppleTV4KGen3`, `AppleTV4KGen4`, `HomePod`, `HomePodMini`, `HomePodGen2`, `HomePodMiniGen2`, `AirPortExpress`, `AirPortExpressGen2`, `AirPortExpress80211g`, `HomeView`, `HomeViewWallMounted`, and Intel and Apple silicon Mac models such as `Mac16_5` |
| `enum DeviceFamily` | `Unknown`, `AppleTV`, `HomePod`, `AirPort`, `HomeView`, `Mac` |
| `lookupDeviceModel(identifier: string): DeviceModel` | Looks up a model identifier (`AppleTV6,2`) or board code (`J305AP`). Ignores case and surrounding whitespace. Returns `Unknown` for unknown identifiers or board codes shared by different identifiers |
| `getDeviceModelName(model: DeviceModel): string` | A display name, such as `Apple TV 4K (2nd generation)`. The name may cover multiple revisions when they share an identifier |
| `getDeviceFamily(model: DeviceModel): DeviceFamily` | The family of a model |
| `isAppleTV(model: DeviceModel): boolean` | |
| `isHomePod(model: DeviceModel): boolean` | |
| `isAirPort(model: DeviceModel): boolean` | |

## Capability types

The capabilities are interfaces, and the classes behind them are internal. Reach them through a device. The ones with events extend `EventEmitter` with their own event map: `NowPlayingEventMap`, `VolumeEventMap`, `PowerEventMap`, `TextEventMap`, `MultiroomEventMap` and `QueueEventMap`.

### AccountsControl

| Member | Description |
| --- | --- |
| `list(): Promise<Account[]>` | The user accounts |
| `switch(id: string): Promise<void>` | Makes an account the active user |

### AppsControl

| Member | Description |
| --- | --- |
| `list(): Promise<App[]>` | The launchable apps |
| `launch(bundleId: string): Promise<void>` | Opens an app |
| `openUrl(url: string): Promise<void>` | Opens a universal link or an app URL scheme |

### ArtworkControl

| Member | Description |
| --- | --- |
| `get(width = 600, height = -1): Promise<Artwork \| null>` | The artwork of what plays now; a height of -1 keeps the aspect ratio. Null when the current item has none |
| `getAnimated(width = 600, height = -1): Promise<AnimatedArtwork[]>` | The animated artwork formats the device knows; empty when the current item has none |

Both throw `UnavailableError` while AirPlay is down.

### GamepadControl

A virtual extended game controller on an Apple TV, over Companion Link. A session runs on the Companion Link connection it started on. The controller itself stays on the Apple TV after `stop()`.

| Member | Description |
| --- | --- |
| `active: boolean` | True after `start()`. False after `stop()`, after `disconnect()` and once the Companion Link connection it started on closes |
| `start(): Promise<void>` | Creates the controller on the Apple TV |
| `stop(): Promise<void>` | Releases every button, centers both sticks and ends the session. It does not remove the controller, because the Apple TV closes the Companion Link connection on the stop message. A new `start()` is safe |
| `send(state: GamepadState): void` | Sends the full state; a missing field is released or centered. Throws `UnavailableError` without an active controller |

### MediaControl

| Member | Description |
| --- | --- |
| `playUrl(url: string, options: PlayUrlOptions = {}): Promise<UrlPlayback>` | Has the device fetch and play a URL. Wakes a sleeping Apple TV first, which takes about five seconds. Throws `UnavailableError` (`unsupported`) on a device that cannot, `PlaybackError` when it refuses the URL |
| `streamAudio(source: AudioSource, options: StreamAudioOptions = {}): Promise<MediaPlayback>` | Streams audio to the device. Wakes a sleeping Apple TV first. With `mode: 'buffered'` (experimental) it resolves a `BufferedPlayback`, and throws `PlaybackError` when the AirPlay session is not on PTP or the device takes no ALAC at 44100 Hz for buffered audio |

### MediaPlayback

An interface, so `instanceof` does not work on it.

| Member | Description |
| --- | --- |
| `kind: 'url' \| 'audio'` | |
| `ended: Promise<void>` | Settles when playback ended; for a URL, watching starts at the first read |
| `stop(): void` | Stops playback and closes its connection |

### UrlPlayback

`interface UrlPlayback extends MediaPlayback`. `playUrl()` resolves it. The position is in `device.nowPlaying`. Every method throws `PlaybackError` when playback ended or the device refuses.

| Member | Description |
| --- | --- |
| `kind: 'url'` | |
| `pause(): Promise<void>` | |
| `resume(): Promise<void>` | |
| `seek(seconds: number): Promise<void>` | Jumps to a position in seconds. Resolves when the device accepted it, before it plays there. Throws `RangeError` when the position is negative or not a number |

### BufferedPlayback

`interface BufferedPlayback extends MediaPlayback`. Experimental. `streamAudio()` with `mode: 'buffered'` resolves it.

| Member | Description |
| --- | --- |
| `kind: 'audio'`, `mode: 'buffered'` | |
| `paused: boolean` | True after `pause()`, and until playback started |
| `position: number` | The play position in seconds of the source, estimated from the start the device picked |
| `canSeek: boolean` | Whether the source has `seek()` |
| `pause(): Promise<void>` | The device holds its play position and keeps the audio it holds |
| `resume(): Promise<void>` | Plays on from where the device held |
| `seek(seconds: number): Promise<void>` | The device drops what it holds and plays from `seconds`, or stays paused. Throws `PlaybackError` when the source cannot seek |

### MultiroomControl

`extends EventEmitter<MultiroomEventMap>`

| Member | Description |
| --- | --- |
| `clusterId: string \| null` | The group id |
| `isClusterAware: boolean` | |
| `isLeader: boolean` | |
| `outputs: readonly OutputDevice[]` | The output devices that play along now, as the device last reported them |
| `add(...deviceUids: string[]): Promise<void>` | Adds output devices to the group by `uid` |
| `remove(...deviceUids: string[]): Promise<void>` | Removes output devices |
| `set(...deviceUids: string[]): Promise<void>` | Replaces the whole group |
| `getVolume(deviceUid: string): Promise<number>` | The volume of one output device, 0 to 1 |
| `setVolume(deviceUid: string, level: number): Promise<void>` | Sets the volume of one output device, clamped to 0 to 1 |
| `mute(deviceUid: string): Promise<void>`, `unmute(deviceUid: string): Promise<void>` | Mutes or unmutes one output device |
| event `change: [outputs: readonly OutputDevice[]]` | The list differs from the last one announced |

`outputs` survives a reconnect like the volume does, and `disconnect()` clears it. Every method throws `UnavailableError` while AirPlay is down.

### NowPlayingControl

`extends EventEmitter<NowPlayingEventMap>`

| Member | Description |
| --- | --- |
| `current: NowPlaying \| null` | The current item; the last announced one while a reconnect restores, null after `disconnect()` |
| `elapsed: number` | Elapsed seconds now, extrapolated while playing |
| `rates: readonly number[]` | The speeds `playback.setRate()` takes, sorted; empty when the app lists none |
| `supports(command: NowPlayingCommand): boolean` | Whether the now playing app accepts the command |
| `lyrics(): Promise<Lyrics \| null>` | Lyrics of the current item from the playback queue |
| `languages(): Promise<Languages \| null>` | The audio and subtitle tracks of the current item from the playback queue; null without an item or when the item changed while waiting |
| event `change: [item: NowPlaying \| null]` | The item differs from the last one emitted |
| event `state: [state: PlaybackState, previous: PlaybackState, item: NowPlaying]` | The playback state differs from the last one announced |
| event `artwork: [item: NowPlaying]` | The artwork of the current item changed |
| `participants: readonly Participant[]` | The people in the shared playback session; empty outside one, cleared by `disconnect()` |
| event `participants: [participants: readonly Participant[]]` | The participants differ from the last list announced |

### PlaybackControl

Every method throws `UnavailableError` while AirPlay is down and `CommandRefusedError` when the device refuses the command.

| Member | Description |
| --- | --- |
| `play()`, `pause()`, `togglePlayPause()`, `stop()`: `Promise<void>` | Transport |
| `next(): Promise<void>`, `previous(): Promise<void>` | |
| `skipForward(seconds = 15): Promise<void>`, `skipBackward(seconds = 15): Promise<void>` | |
| `seek(seconds: number): Promise<void>` | Position from the start |
| `setRepeat(mode: RepeatMode): Promise<void>` | |
| `setShuffle(mode: ShuffleMode): Promise<void>` | |
| `setRate(rate: number): Promise<void>` | 1 is normal speed. Throws `RangeError` for a speed that `nowPlaying.rates` leaves out |
| `setSleepTimer(timer: SleepTimer): Promise<void>` | Pauses after a number of seconds, at `'endOfChapter'` or at `'endOfItem'`. Throws `RangeError` for seconds that are not positive. Not every app takes it; check `nowPlaying.supports('sleepTimer')` |
| `cancelSleepTimer(): Promise<void>` | |
| `setLanguage(option: LanguageOption): Promise<void>` | Plays the current item with this audio or subtitle track (EnableLanguageOption). Throws `RangeError` for the kind `unknown`. Check `nowPlaying.supports('language')` |
| `disableLanguage(option: LanguageOption): Promise<void>` | Turns a track off, such as the subtitles (DisableLanguageOption). Throws `RangeError` for the kind `unknown` |

### PowerControl

`extends EventEmitter<PowerEventMap>`

| Member | Description |
| --- | --- |
| `state: PowerState` | The last reported state; `unknown` before Companion Link reported one |
| `wake(): Promise<void>` | The wake key over AirPlay, sent once. An Apple TV ignores it in the first six seconds or so after it fell asleep |
| `sleep(): Promise<void>` | The suspend key over AirPlay |
| event `change: [state: PowerState]` | Every report, including the one each Companion Link connect fetches |

### QueueControl

`extends EventEmitter<QueueEventMap>`

| Member | Description |
| --- | --- |
| `items: readonly QueueItem[]` | The queue as the last refresh returned it; empty before the first one and after `disconnect()` |
| `endAction: QueueEndAction \| null` | What the app does once the queue runs out; null when it does not say |
| `supportedEndActions: readonly QueueEndAction[]` | The end actions the app accepts; empty when it does not say |
| `supports(command: QueueCommand): boolean` | Whether the now playing app lists the command |
| `refresh(range: QueueRange = {}): Promise<readonly QueueItem[]>` | Asks the device for the items around the current one, 0 before and 10 after by default. Throws `RangeError` for a count that is not a whole number of 0 or more |
| `play(id: string): Promise<void>` | Jumps to a queue item |
| `remove(id: string): Promise<void>` | Removes a queue item |
| `move(id: string, position: QueuePosition): Promise<void>` | Moves an item after or before another one. The device takes only an item to place it after, so `before` needs the item in front of the target in `items`; without it, a `RangeError` |
| `clearUpNext(): Promise<void>` | Removes every item after the current one |
| `setEndAction(action: QueueEndAction): Promise<void>` | Sets what the app does once the queue runs out |
| event `change: [items: readonly QueueItem[]]` | The list differs from the last one announced |

Once you called `refresh()`, a new current item refreshes the same range again, and every command refreshes the queue when it succeeded. `items` survives a reconnect. Every method throws `UnavailableError` while AirPlay is down. A command also throws `UnavailableError` (`unsupported`) when the now playing app does not list it, and `CommandRefusedError` when the device refuses it.

### RemoteControl

| Member | Description |
| --- | --- |
| `press(key: RemoteKey, options: PressOptions = {}): Promise<void>` | Presses a key; throws `UnavailableError` when no connected protocol knows it |
| `keyDown(key: RemoteKey): Promise<void>` | Presses a key down and keeps it down until `keyUp()`. Companion Link only; throws `UnavailableError` without it or for a key it does not know |
| `keyUp(key: RemoteKey): Promise<void>` | Releases a key that `keyDown()` pressed |

### SystemControl

| Member | Description |
| --- | --- |
| `setCaptions(enabled: boolean): Promise<void>` | Turns the captions of the current video on or off. A player that offers no captions accepts it and does nothing |
| `toggleCaptions(): Promise<void>` | Flips the captions of the current video; turns them on when the device did not report their state |
| `getCaptionMode(): Promise<CaptionMode>` | Throws `InvalidResponseError` for a mode this package does not know |
| `setCaptionMode(mode: CaptionMode): Promise<void>` | |
| `setAppearance(mode: 'light' \| 'dark'): Promise<void>` | |
| `setReduceLoudSounds(enabled: boolean): Promise<void>` | |
| `setFindingMode(enabled: boolean): Promise<void>` | Find My mode |
| `startSiri(): Promise<void>`, `stopSiri(): Promise<void>` | |

### TextControl

`extends EventEmitter<TextEventMap>`

| Member | Description |
| --- | --- |
| `state: TextState` | The text input state, from Companion Link or else AirPlay. The field traits come from the AirPlay keyboard message when it reports them |
| `set(text: string): Promise<void>` | Replaces the text of the focused field |
| `append(text: string): Promise<void>` | |
| `clear(): Promise<void>` | |
| event `change: [state: TextState]` | Fires when the state differs from the last one announced |

### TouchControl

| Member | Description |
| --- | --- |
| `tap(holdMs?: number): Promise<void>` | Selects what has focus; held when `holdMs` is given |
| `swipe(direction: SwipeDirection, durationMs?: number): Promise<void>` | 200 ms when omitted |
| `send(sample: TouchSample): void` | Sends one touch sample, for a gesture of your own. Throws `RangeError` for an unknown phase or a position that is not a number, `UnavailableError` without Companion Link |

### VolumeControl

`extends EventEmitter<VolumeEventMap>, VolumeState`

| Member | Description |
| --- | --- |
| `level: number`, `muted: boolean`, `available: boolean`, `mode: VolumeMode` | The current values |
| `set(level: number): Promise<void>` | Clamped to 0 to 1; needs mode `absolute` |
| `up(): Promise<void>`, `down(): Promise<void>` | A 0.05 step, or the volume key in mode `relative` |
| `mute()`, `unmute()`, `toggleMute()`: `Promise<void>` | |
| `fade(level: number, durationMs: number): Promise<void>` | |
| event `change: [volume: VolumeState]` | One of the values differs from the last one emitted |

## Types

| Type | Definition |
| --- | --- |
| `DeviceTarget` | `{address: string; port?: number; txt?: Readonly<Record<string, string>>; id?: string}` |
| `DeviceOptions` | `{credentials?: Credentials; log?(entry: LogEntry): void; logLevels?: readonly LogLevel[]; timing?: PtpNode \| TimingServer \| false; resolve?(last: DeviceTarget, signal: AbortSignal): Promise<DeviceTarget \| null>; identity?: ClientIdentity}`. `timing` omitted: the shared `PtpNode` and NTP `TimingServer`, and AirPlay picks PTP or NTP per receiver; when the node cannot bind 319 and 320 it logs one warning and the devices run on NTP. A `PtpNode`: that node, with the shared timing server as fallback. A `TimingServer`: NTP only. `false`: no timing and no audio streams. The `signal` of `resolve` aborts after 15 seconds or when `disconnect()` cancels the attempt |
| `AppleTVOptions` | `DeviceOptions & {activeUserAccount?: string}` |
| `ReceiverOptions` | `Pick<DeviceOptions, 'credentials' \| 'identity' \| 'log' \| 'logLevels' \| 'timing'> & {password?: string; transport?: ReceiverTransport}`. `timing` works as on a device, but the shared timing is held only while a stream runs. A RAOP stream always uses NTP (the given `TimingServer` or the shared one), because AirPlay 1 has no PTP. A RAOP receiver that pairs gets pair-verify with `credentials`, or a transient pairing without. `password` answers a RAOP receiver |
| `ReceiverTarget` | `{address: string; id?: string; airplay?: ServiceEndpoint; raop?: ServiceEndpoint}` |
| `ReceiverTransport` | `'airplay' \| 'raop'` |
| `GroupDevice` | `AppleDevice \| Receiver` |
| `StreamAudioGroupOptions` | `{volume?: number; redundancy?: number; signal?: AbortSignal}`. `volume` is the start volume of every member, 0 to 1; -20 dB when omitted. `redundancy` holds for every member, as in `StreamAudioOptions`. The signal stops the group |
| `GroupMemberOptions` | `{volume?: number}`, the start volume of a member that `add()` joins; the group's start volume when omitted |
| `GroupPlaybackEventMap` | `change`, `memberEnded`, `command` |
| `ServiceEndpoint` | `{port?: number; txt?: Readonly<Record<string, string>>}` |
| `AuthPlan` | `{pairing: 'transient' \| 'pin'; password: boolean; homeAccessControl: boolean}`, read from the AirPlay status flags |
| `PairOptions` | `{identity?: ClientIdentity; signal?: AbortSignal}` |
| `ClientIdentity` | `Partial<{name; model; osName; osVersion; osBuildVersion; sourceVersion}>`, all strings. `name` defaults to `Apple Protocols`: the name the Apple TV lists after a PIN pairing, and the name in the AirPlay SETUP, URL playback, MRP device info and Companion Link system info |
| `LogLevel` | `'debug' \| 'error' \| 'info' \| 'net' \| 'raw' \| 'warn'` |
| `LogEntry` | `{level: LogLevel; device: string; message: string; args: readonly unknown[]; timestamp: number}` |
| `DeviceState` | `'disconnected' \| 'connecting' \| 'connected' \| 'degraded' \| 'recovering' \| 'offline'` |
| `StatusReason` | `'requested' \| 'established' \| 'remote' \| 'timeout' \| 'error' \| 'failed' \| 'scheduled'` |
| `LinkState` | `'off' \| 'connecting' \| 'connected' \| 'waiting'` |
| `RetryPhase` | `'quick' \| 'slow' \| 'rare'` |
| `ProtocolStatus` | `{state: LinkState; attempt: number; phase: RetryPhase \| null; nextAttemptAt: number \| null; error: Error \| null}` |
| `Status` | `{state: DeviceState; reason: StatusReason; error: Error \| null; airplay: ProtocolStatus; companionLink?: ProtocolStatus}` |
| `Capability` | `'remote' \| 'nowPlaying' \| 'playback' \| 'queue' \| 'volume' \| 'artwork' \| 'multiroom' \| 'streamAudio' \| 'playUrl'` |
| `HomePodCapability` | `Capability` |
| `AppleTVCapability` | `Capability \| 'text' \| 'power' \| 'apps' \| 'accounts' \| 'system' \| 'touch' \| 'gamepad'` |
| `DeviceSessions` | `{airplay?: AirPlaySession; mediaRemote?: MediaRemote; companionLink?: CompanionLinkSession}` |
| `PlaybackState` | `'playing' \| 'paused' \| 'stopped' \| 'interrupted' \| 'seeking' \| 'unknown'` |
| `RepeatMode` | `'off' \| 'one' \| 'all'` |
| `ShuffleMode` | `'off' \| 'albums' \| 'songs'` |
| `MediaKind` | `'audio' \| 'video' \| 'unknown'` |
| `CaptionMode` | `'automatic' \| 'alwaysOn' \| 'forcedOnly'`; `forcedOnly` shows only the subtitles a video forces |
| `SleepTimer` | `number \| 'endOfChapter' \| 'endOfItem'`; a number is seconds from now |
| `NowPlaying` | The now playing snapshot; see [the fields](/guide/now-playing#the-nowplaying-snapshot) |
| `NowPlayingSeries` | `{name: string; season: number; episode: number; episodeTitle: string}` |
| `NowPlayingCommand` | `'play' \| 'pause' \| 'togglePlayPause' \| 'stop' \| 'next' \| 'previous' \| 'skipForward' \| 'skipBackward' \| 'seek' \| 'repeat' \| 'shuffle' \| 'rate' \| 'sleepTimer' \| 'language'` |
| `RadioStation` | `{name: string; id: string \| null}` |
| `Participant` | `{id: string; name: string}`; someone in the shared playback session |
| `LanguageKind` | `'audio' \| 'subtitles' \| 'unknown'`; `subtitles` is any text track, captions included |
| `LanguageOption` | `{id: string; kind: LanguageKind; language: string; name: string; characteristics: readonly string[]}`; `language` is a BCP 47 tag |
| `LanguageGroup` | `{kind: LanguageKind; options: readonly LanguageOption[]; defaultOption: LanguageOption \| null; allowsNone: boolean}` |
| `Languages` | `{groups: readonly LanguageGroup[]; current: readonly LanguageOption[]}` |
| `QueueItem` | `{id: string; title: string; artist: string; album: string; albumArtist: string; duration: number; kind: MediaKind; isExplicit: boolean; contentIdentifier: string; isCurrent: boolean}`; `id` is the content item identifier the queue commands take, `duration` is in seconds |
| `QueueRange` | `{before?: number; after?: number}`; items before and after the current one |
| `QueuePosition` | `{after: string} \| {before: string}`, an item id |
| `QueueEndAction` | `'clear' \| 'none' \| 'reset' \| 'autoplay'` |
| `QueueCommand` | `'play' \| 'remove' \| 'move' \| 'clearUpNext' \| 'endAction'` |
| `Lyrics` | `{identifier: string; text: string \| null; available: boolean \| null; url: string \| null; catalogId: string \| null}` |
| `VolumeMode` | `'absolute' \| 'relative' \| 'none'` |
| `VolumeState` | `{level: number; muted: boolean; available: boolean; mode: VolumeMode}` |
| `RemoteKey` | The 27 key names; see [Remote](/guide/remote#which-protocol-sends-the-key) |
| `PressMode` | `'tap' \| 'double' \| 'hold'` |
| `PressOptions` | `{mode?: PressMode; holdMs?: number}` |
| `PowerState` | `'unknown' \| 'asleep' \| 'screensaver' \| 'awake' \| 'idle'` |
| `TextState` | `{active: boolean; text: string; title: string \| null; prompt: string \| null; secure: boolean; keyboardType: KeyboardType; returnKeyType: ReturnKeyType; autocorrection: boolean; autocapitalization: boolean}` |
| `KeyboardType` | `'default' \| 'asciiCapable' \| 'numbersAndPunctuation' \| 'url' \| 'numberPad' \| 'phonePad' \| 'namePhonePad' \| 'emailAddress' \| 'decimalPad' \| 'twitter' \| 'webSearch' \| 'alphabet' \| 'passcodePad'` |
| `ReturnKeyType` | `'default' \| 'go' \| 'google' \| 'join' \| 'next' \| 'route' \| 'search' \| 'send' \| 'yahoo' \| 'done' \| 'emergencyCall' \| 'continue'` |
| `App` | `{bundleId: string; name: string}` |
| `Account` | `{id: string; name: string}` |
| `SwipeDirection` | `'up' \| 'down' \| 'left' \| 'right'` |
| `TouchPhase` | `'began' \| 'moved' \| 'stationary' \| 'ended' \| 'cancelled'` |
| `TouchSample` | `{phase: TouchPhase; x: number; y: number; finger?: number}`. `x` runs from 0 (left) to 1 (right), `y` from 0 (top) to 1 (bottom); values outside are clamped. `finger` starts at 1, 1 when omitted |
| `GamepadState` | `{dpadUp?; dpadDown?; dpadLeft?; dpadRight?; buttonA?; buttonB?; buttonX?; buttonY?; leftShoulder?; leftTrigger?; rightShoulder?; rightTrigger?: number; leftThumbstick?, rightThumbstick?: GamepadThumbstick; buttonHome?, buttonMenu?, buttonOptions?: boolean}`. Buttons and triggers run from 0 (released) to 1 |
| `GamepadThumbstick` | `{x: number; y: number; pressed?: boolean}`. `x` runs from -1 (left) to 1 (right), `y` from -1 (down) to 1 (up). `pressed` is the click of the stick |
| `Artwork` | `{url: string \| null; data: Uint8Array \| null; mimeType: string; identifier: string \| null; width: number; height: number}` |
| `AnimatedArtwork` | `{format: string; url: string \| null; source?: 'device' \| 'apple-music'}` |
| `AudioSource` | The audio source interface of `@apple-protocols/airplay`, re-exported |
| `PlayUrlOptions` | `{position?: number; signal?: AbortSignal}` |
| `StreamAudioMode` | `'realtime' \| 'buffered'`, re-exported from `@apple-protocols/airplay` |
| `ReceiverCommand` | What a device asks the sender of a stream: `{type: 'play' \| 'pause' \| 'togglePlayPause' \| 'stop' \| 'next' \| 'previous'}`, `{type: 'skipForward' \| 'skipBackward'; seconds?: number}` or `{type: 'volume'; level: number}`, the receiver's own volume from 0 to 1 |
| `StreamAudioOptions` | `{volume?: number; redundancy?: number; mode?: StreamAudioMode; clientId?: string; onCommand?(command: ReceiverCommand): void; signal?: AbortSignal}`; `onCommand` runs when the device passes on a command, such as a tap on a HomePod, and the stream itself does not react; volume is 0 to 1. `redundancy` (0 to 7, 0 when omitted) is how many earlier packets go out again after each new packet; the device then sends no retransmission requests. Another value throws a `RangeError`. A RAOP stream of a `Receiver` and a buffered stream ignore it. `mode` is `realtime` when omitted. `clientId` is the bundle identifier of the app the audio comes from; a buffered stream names it as `clientID` in its SETUP, a realtime stream ignores it |
| `ServiceRecord` | `{name: string; port: number; txt: Readonly<Record<string, string>>}` |
| `DiscoveredDevice` | `{id; name; address; addresses: readonly string[]; model: DeviceModel; modelName; family: DeviceFamily; mac: string \| null; auth?: AuthPlan; isReceiving: boolean; target: DeviceTarget; services: {airplay?; companionLink?; raop?: ServiceRecord}}`. `isReceiving` says whether an AirPlay sender used the device at the time of the scan |
| `DiscoverOptions` | `{useCache?: boolean}`; default true. The type of `@apple-protocols/core/discovery`, re-exported |
| `OutputDevice` | `{uid: string; name: string; model: string; groupId: string \| null; isLocal: boolean; isGroupLeader: boolean; hasVolumeControl: boolean; batteryLevel: number \| null}`; a speaker or TV in the multiroom group. `isLocal` marks the device the session runs on. `batteryLevel` is the value the device reports, a 32-bit float, and null when the report has none; which outputs fill it and on what scale is not measured |
| `NowPlayingEventMap` | `{change: [item: NowPlaying \| null]; state: [state: PlaybackState, previous: PlaybackState, item: NowPlaying]; artwork: [item: NowPlaying]}` |
| `VolumeEventMap` | `{change: [volume: VolumeState]}` |
| `PowerEventMap` | `{change: [state: PowerState]}` |
| `TextEventMap` | `{change: [state: TextState]}` |
| `MultiroomEventMap` | `{change: [outputs: readonly OutputDevice[]]}` |
| `QueueEventMap` | `{change: [items: readonly QueueItem[]]}` |

## @apple-protocols/devices/catalog

```ts
import { fetchAnimatedArtwork, fetchLyrics } from '@apple-protocols/devices/catalog';
```

| Export | Description |
| --- | --- |
| `fetchAnimatedArtwork(albumId: string, options: AnimatedArtworkOptions = {}): Promise<AnimatedArtwork[]>` | The animated artwork of an album, from its public Apple Music page |
| `fetchLyrics(catalogId: string, options: AppleMusicLyricsOptions): Promise<string \| null>` | The TTML lyrics of a song from the Apple Music catalog; null when it has none (404) |
| `class CatalogError extends AppleProtocolError` | `constructor(reason: CatalogErrorReason, message: string, status?: number \| null)`; `reason`, and `status`: the HTTP status, or null. Both functions throw it, also for a network failure or a timeout |
| type `CatalogErrorReason` | `'invalidArgument' \| 'unauthorized' \| 'forbidden' \| 'requestFailed' \| 'invalidResponse' \| 'tooLarge'` |
| type `AnimatedArtworkOptions` | `{storefront?: string; signal?: AbortSignal}`; storefront `us` when omitted |
| type `AppleMusicLyricsOptions` | `{bearerToken: string; musicUserToken: string; storefront: string; language?: string; script?: string; signal?: AbortSignal}` |
| type `AnimatedArtwork` | The same type as in the main entry point |

See [Apple Music catalog](/guide/catalog).
