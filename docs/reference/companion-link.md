# @apple-protocols/companion-link

```ts
import { CompanionLinkSession, connect, pair } from '@apple-protocols/companion-link';
```

See [Companion Link](/protocols/companion-link).

## Sessions

| Export | Description |
| --- | --- |
| `connect(target: CompanionLinkTarget, options: ConnectOptions): Promise<CompanionLinkSession>` | Pair-verify, encryption and the startup. Throws `CredentialsError`, `PairingError`, `ConnectionClosedError` |
| `pair(target: CompanionLinkTarget, options?: PairOptions): Promise<PinPairing>` | Sends pair-setup M1; the Apple TV shows its PIN |
| `discover(options?: DiscoverOptions): Promise<DiscoveryResult[]>` | The devices that accept Companion Link; `DiscoverOptions` comes from `@apple-protocols/core/discovery` |
| `toTarget(result: DiscoveryResult): CompanionLinkTarget` | |
| `COMPANION_LINK_SERVICE` | `'_companion-link._tcp.local'` |

### CompanionLinkSession

`class CompanionLinkSession extends EventEmitter<{closed: [reason: SessionCloseReason, error?: Error]}>`

| Member | Description |
| --- | --- |
| `closeReason: SessionCloseReason \| undefined` | |
| `context: Context` | |
| `isOpen: boolean` | |
| `signal: AbortSignal` | Aborts when the session ends |
| `sourceVersion: string` | The source version the device reported, such as `715.2`; `0` when it sent none |
| `stream: Stream` | The encrypted OPack stream, for raw frames |
| `supportsMediaControl: boolean` | Source version 250.3 or later |
| `supportsSiriPTT: boolean` | Siri push-to-talk; source version 600.20 or later |
| `supportsTextInput: boolean` | Source version 340.15 or later |
| `target: CompanionLinkTarget` | |
| `accounts: Accounts`, `apps: Apps`, `hid: Hid`, `interests: Interests`, `media: Media`, `power: Power`, `system: System`, `text: Text`, `touch: Touch` | The groups |
| `state: CompanionLinkState` | |
| `close(): Promise<void>` | Ends the session. Resolves also when closing the socket fails; that logs a warning |
| `noOp(): void` | Sends a NoOp frame, which stays plaintext |
| event `closed` | Fires once |

### PinPairing

| Member | Description |
| --- | --- |
| `signal: AbortSignal` | |
| `pin(code: string): Promise<AccessoryCredentials>` | Finishes pair-setup |
| `close(): void` | |

### SetupClosedError

`class SetupClosedError extends ConnectionClosedError` with `reason: SessionCloseReason`. The device or the socket ended the connection after it opened and before the session was ready.

## Groups

| Class | Members |
| --- | --- |
| `Accounts` | `list(): Promise<UserAccount[]>`, `switch(accountId)`, `switchActive(iCloudAltDSID)` |
| `Apps` | `list(): Promise<LaunchableApp[]>`, `launch(bundleId)`, `openUrl(url)`, `topShelf()` |
| `Hid` | `command(command: HidCommandKey, down?)`, `press(command: HidCommandKey, type?: ButtonPressType, holdDelayMs?)`, `gameControllerStart()`, `gameControllerStop()`, `sendGameControllerEvent(state: GameControllerState)`. `gameControllerStart()` creates the virtual controller; send events after it. `gameControllerStop()` removes it, but the Apple TV closes the connection on it while a controller exists |
| `Interests` | `register(events)`, `deregister(events)`, `subscribe(event, listener)`, `unsubscribe(event, listener?)` |
| `Media` | `capabilities`, `flags`, `nowPlayingInfo`, `supportedActions`, `volumeAvailable`, `command(command: MediaControlCommandKey, content?)`, `skipBy(seconds)`, `fetchControlStatus()`, `fetchNowPlayingInfo()`, `fetchSupportedActions()`, `play(item)` |
| `Power` | `attentionState`, `fetch(): Promise<AttentionState>`, `isAwake()`, `wake()`, `sleep()` |
| `System` | `setCaptions(enabled)` for the current video, `getCaptionSetting(): Promise<number>` (the `CaptionSetting` value of the reply), `setCaptionSetting(setting: CaptionSettingKey)`, `setAppearance(light: boolean)`, `setReduceLoudSounds(enabled)`, `setFindingMode(enabled)`, `siriStart()`, `siriStop()`, `siriRemoteInfo()`, `fetchUpNext(paginationToken?)`, `addToUpNext(identifier, kind)`, `removeFromUpNext(identifier, kind)`, `markAsWatched(identifier, kind)` |
| `Text` | `state: TextInputState`, `set(text)`, `append(text)`, `clear()`, `command(text, clearPreviousInput)`, `start()` (the legacy `_tiStart`), `startTvrc()` (the text input of the TV remote layer, which then carries every write), `stop()`. `connect()` calls one of the two start methods, by the TV remote protocol version of the device |
| `Touch` | `tap(holdMs?)`, `swipe(direction: SwipeDirection, duration?)`, `send(finger, phase, x, y)`, `sendHid(finger, phase, x, y)` |

## State

`class CompanionLinkState extends EventEmitter<CompanionLinkStateEventMap>`

| Member | Description |
| --- | --- |
| `attentionState: AttentionState` | |
| `mediaCapabilities: MediaCapabilities`, `mediaControlFlags: number` | |
| `nowPlayingInfo: Record<string, unknown> \| null` | |
| `supportedActions: Record<string, unknown> \| null` | |
| `textInputState: TextInputState` | |
| `volumeAvailable: boolean` | |
| `apply(name: string, content: unknown): void` | Applies one event |
| `clear(): void` | |

Events: `attentionStateChanged: [AttentionState]`, `mediaControlFlagsChanged: [flags, capabilities]`, `nowPlayingInfoChanged: [info]`, `supportedActionsChanged: [actions]`, `textInputChanged: [TextInputState]`, `volumeAvailabilityChanged: [available]`.

## Transport

| Export | Description |
| --- | --- |
| `Stream` | The encrypted Companion Link connection: `exchange(type, message, timeout?)`, `sendOPack(type, message)`, `send(type, payload)`, event `event: [name, content]` |
| `Channel` | Requests and events on a stream: `exchange(message)`, `send(message)`, `listen(name, listener)`, `unlisten(name, listener)`, `signal`, `isConnected` |
| `Messages` | Builders for the OPack messages the groups send |
| `FrameType`, `MessageType`, `OPackFrameTypes`, `PairingFrameTypes` | Frame and message type constants |
| `HidCommand`, `MediaControlCommand`, `MediaControlFlag` | Command and flag constants |
| `CaptionSetting` | The caption modes of `_mcs`: `Automatic` 1, `AlwaysOn` 2, `ForcedOnly` 3, and `Toggle` 4, which only goes out and flips between always on and forced only |
| `HidTouchPhase`, `TouchPhase` | Touch phases for HID touch events (1-based) and touch events (0-based) |
| `convertAttentionState(state: number): AttentionState` | |

## Types

| Type | Definition |
| --- | --- |
| `CompanionLinkTarget` | `{address: string; port: number; id?: string; txt?: Readonly<Record<string, string>>}` |
| `ConnectOptions` | `{credentials: AccessoryCredentials; context?: Context; identity?: DeviceIdentity; activeUserAccount?: string; state?: CompanionLinkState; signal?: AbortSignal}`. `identity.name` is the name in `_systemInfo` and in the pair-setup M5 message, `Apple Protocols` when omitted |
| `PairOptions` | `Pick<ConnectOptions, 'context' \| 'identity' \| 'signal'>` |
| `SessionCloseReason` | `'local' \| 'remote' \| 'timeout' \| 'error'` |
| `AttentionState` | `'unknown' \| 'asleep' \| 'screensaver' \| 'awake' \| 'idle'` |
| `ButtonPressType` | `'DoubleTap' \| 'Hold' \| 'SingleTap'` |
| `LaunchableApp` | `{bundleId: string; name: string}` |
| `UserAccount` | `{accountId: string; name: string}` |
| `MediaCapabilities` | Booleans `play`, `pause`, `nextTrack`, `previousTrack`, `fastForward`, `rewind`, `volume`, `skipForward`, `skipBackward` |
| `TextInputState` | `{isActive; documentText; title; prompt; isSecure; keyboardType; autocorrection; autocapitalization}`. `title` and `prompt` are the strings of the field's document traits, or null |
| `SwipeDirection` | `'up' \| 'down' \| 'left' \| 'right'` |
| `GameControllerState` | Analog values from 0 to 1: `dpadUp`, `dpadDown`, `dpadLeft`, `dpadRight`, `buttonA`, `buttonB`, `buttonX`, `buttonY`, `leftShoulder`, `leftTrigger`, `rightShoulder`, `rightTrigger`. Thumbsticks `leftThumbstick` and `rightThumbstick`. Booleans `buttonHome`, `buttonMenu`, `buttonOptions`. All optional; a missing analog value counts as released, a missing Home, Menu or Options button as unchanged |
| `GameControllerThumbstick` | `{x: number; y: number; pressed?: boolean}`. `x` runs from -1 (left) to 1 (right), `y` from -1 (down) to 1 (up) |
| `CaptionSettingKey`, `HidCommandKey`, `MediaControlCommandKey` | The keys of `CaptionSetting`, `HidCommand` and `MediaControlCommand` |
| `TouchPhaseValue`, `HidTouchPhaseValue` | The values of `TouchPhase` and `HidTouchPhase` |
| `CompanionLinkStateEventMap`, `StreamEventMap` | Event maps |
| `EventListener` | `(content: unknown) => void` |
| `Reply` | `Record<string, any>` |
