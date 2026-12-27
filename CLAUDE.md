# Apple Protocols

Apple Protocols is a TypeScript monorepo for Apple device protocols (AirPlay 2, MRP, RAOP, Companion Link) under the npm scope `@apple-protocols`. It is a Bun workspace. The GitHub repository is `basmilius/apple-protocols`. The packages were briefly published as `@corewire/*` (deprecated).

The brand name is **Apple Protocols** (two words, both capitalized) in prose, titles, the docs site, READMEs, UI text and default names. Package names (`@apple-protocols/*`), import paths, the domain `apple-protocols.dev` and identifiers stay lowercase.

## Build

```bash
bash build.sh        # Builds all packages in dependency order, diagnostics last
```

Every library uses `tsgo --noEmit && tsdown` (type check + bundle). Diagnostics uses `tsgo --noEmit` + `electron-vite build`. `bun run pack` runs electron-builder (macOS arm64/x64, Linux arm64/x64, Windows x64).

`build.sh` builds diagnostics with `bun --cwd packages/diagnostics build:check` into `packages/diagnostics/out-check/` (through the env `DIAGNOSTICS_OUT_DIR`). That way a check never rewrites `out/` under a running dev app, which caused "Cannot find module .../out/main/decode-worker.mjs". `build` and `pack` still write to `out/`.

After a change, run these checks. CI runs them too:

```bash
rm -rf packages/*/dist && bash build.sh
bun run packages/core/test/pairing-server.ts          # pair-setup, pair-verify and pair-resume in memory
bun run packages/diagnostics/test/proxy-smoke.ts      # create the proxy parts without sockets
bun --cwd docs build                                  # the documentation on apple-protocols.dev
```

All published packages have `engines.node` `^18.17.0 || >=20.3.0` (`AbortSignal.any` is the newest API the code uses), a `README.md` and a `LICENSE`.

### Docs

`docs/` is the VitePress site for apple-protocols.dev: guide, protocols and a reference per package. Every export appears in the reference and every name the docs mention exists. After an API change, update the reference, the guides, `README.md` and the README of each affected package. The code examples must type check against the sources with the repo's path aliases.

Deploy: `wrangler.toml` in the root (Cloudflare Workers with static assets from `docs/.vitepress/dist`, custom domain apple-protocols.dev). The release workflow deploys the docs as well. A regular release puts them live. A prerelease only uploads a version tagged `prerelease-<version>`, without traffic. `.github/workflows/docs.yml` deploys manually from `main`, for a fix between two releases. A local deploy works too: `bun --cwd docs build && bunx wrangler@4.141.0 deploy`.

### Generate protobuf

```bash
bun --cwd packages/airplay gen:proto   # buf generate → packages/airplay/src/mrp/proto/
```

155 `.proto` files in `packages/airplay/proto/`. Tooling: `@bufbuild/buf` + `@bufbuild/protoc-gen-es` + `@bufbuild/protobuf`.

## Validation against the Homey app

The Homey app (`~/Development/Projects/homey/com.basmilius.apple`) is the main consumer. It imports only `@apple-protocols/devices` and `@apple-protocols/audio-source`, from npm, pinned to an exact version (see the app's `package.json`). The app must keep building after every change here:

```bash
# 1. Build the libraries
bash build.sh

# 2. Copy the built packages into the app and type check it
bun --cwd ~/Development/Projects/homey/com.basmilius.apple run apple-protocols:local
bun --cwd ~/Development/Projects/homey/com.basmilius.apple run build
```

`apple-protocols:local` copies the built packages into the app's `node_modules` as version `0.0.0-local`. The next `bun install` in the app restores the npm version. If the build fails, the public API has a breaking change. `audio-source` bundles a `decode-worker.mjs` and shared decoder chunks. If the worker cannot load (`MODULE_NOT_FOUND`), `audio-source` decodes on the calling thread instead of failing. `diagnostics` is only a consumer and does not need to be copied.

## Packages (build order)

| Package                    | Path                      | Purpose                                                                                                  |
|----------------------------|---------------------------|----------------------------------------------------------------------------------------------------------|
| `@apple-protocols/core`           | `packages/core`           | Protocol neutral core: codecs, crypto, transport, pairing, mDNS, error classes, logger                   |
| `@apple-protocols/airplay`        | `packages/airplay`        | AirPlay 2 session and channels, URL playback, audio stream, timing; MRP on `/mrp`, RAOP session on `/raop`, RTSP on `/rtsp` |
| `@apple-protocols/companion-link` | `packages/companion-link` | Companion Link session with groups: HID, touch, text, power, apps, accounts, media, system, interests   |
| `@apple-protocols/audio-source`   | `packages/audio-source`   | Audio sources and decoders: `Mp3Source`, `Mp3StreamSource`, `OggSource`, `WavSource`, `PcmSource`, `FileSource`, `UrlSource`, `FfmpegSource`, `LiveSource`, `SineWaveSource` |
| `@apple-protocols/devices`        | `packages/devices`        | `AppleTV`, `HomePod`, `HomeView` and `Mac` with recovery, credentials and discovery, plus `Receiver` for audio destinations and Apple Music on `/catalog` |
| `@apple-protocols/diagnostics`    | `packages/diagnostics`    | Private Electron app for protocol diagnostics, with the proxy and the storage inside (React 19 + Tailwind 4) |

Subpaths of core: `@apple-protocols/core/crypto`, `/discovery`, `/encoding`, `/pairing`, `/transport`. The main entry has the error classes, `reporter`/`Logger` and `waitFor`. AirPlay helpers (`HTTP_TIMEOUT`, `getMacAddress`, `randomInt32/64`, `uint16ToBE`) and the default identity are internal to airplay. `core/crypto` has only namespaces (`AES`, `ChaCha20`, `Curve25519`, `Ed25519`, `HKDF`) plus the types `KeyPair` and `HKDFOptions`. Abbreviations are uppercase: `AES`, `ChaCha20`, `HKDF`, `DAAP`, `NTP`, `OPack`, `RTI`, `TLV8`. `DiscoverOptions` exists once, in `core/discovery`. `DiscoveryResult` has `id`, `fqdn`, `address`, `addresses`, `txt` and `service` (the model comes from `txt.model ?? txt.am`). `addresses` lists A and AAAA, IPv4 first; `address` is its first entry. A link-local IPv6 address needs its `%zone`; a URI takes the literal in brackets without it (`uriHost()` in airplay).

Audio source classes end in `Source`, so none of them shadows a global such as `File` or `URL`. Classes with a factory (`fromPath`, `fromUrl`, `fromBuffer`) have a private constructor. The others take an options object (`new SineWaveSource({duration})`, `new FfmpegSource({path, duration})`, `new LiveSource({bufferDuration})`, `new PcmSource(pcm, {sampleRate})`).

## Dependency graph

```
core              (no internal deps)
airplay           → core
companion-link    → core
audio-source      → core (plus the AudioSource type from airplay, as a devDependency only)
devices           → core, airplay, companion-link
diagnostics       → devices + all protocol packages
```

A protocol package depends only on `core`, never on another protocol. `devices` is the only place where two protocols meet. All internal deps use `workspace:*`. On release, CI replaces it with the release version through `sed`.

## Architecture

```
devices (AppleTV, HomePod, HomeView, Mac)
  ├── lifecycle/                link per protocol, retry schedule, re-resolve, status
  ├── one folder per capability remote, nowPlaying, playback, volume, power, text, apps, multiroom, ...
  ├── @apple-protocols/airplay         connect() → AirPlaySession
  │     ├── ControlChannel (RTSP), EventChannel, DataChannel
  │     ├── /mrp                MediaRemote.open(session), MediaRemoteState (model without I/O)
  │     ├── /raop               connect() → RaopSession (AirPlay 1 audio)
  │     ├── playUrl() / streamAudio()   own connections inside the package
  │     └── timing/             PtpNode (default) with a PtpPeer per receiver, NTP TimingServer (fallback, RAOP)
  └── @apple-protocols/companion-link  connect() → CompanionLinkSession
        └── @apple-protocols/core      pairing, transport, discovery, encoding, crypto
```

- `AppleTV` uses AirPlay and Companion Link. `HomePod` and `HomeView` use AirPlay with Media Remote. `Mac` maintains an AirPlay session for audio streams and URL playback when advertised. Pairing follows the receiver's AirPlay requirements. `createDevice()` uses `Mac` and `HomeView` for discoveries in those families with an AirPlay service. The generic `Receiver` opens one AirPlay or RAOP connection per audio stream, using its `credentials`.
- You create a device from a target (`{address, port?, txt?, id?}`) plus options. Logger, credentials, timing, `resolve` and `identity` are options. There is no `configure()` and there are no setters afterwards.
- Capabilities are interfaces (`NowPlayingControl`, `VolumeControl`, `PowerControl`, `TextControl`, `AppsControl`, `AccountsControl`, `SystemControl`, `TouchControl`, `GamepadControl`, `RemoteControl`, `PlaybackControl`, `ArtworkControl`, `MediaControl`, `MultiroomControl`, `QueueControl`, `MediaPlayback`); the classes behind them are internal. Lifecycle methods (`hold`, `resume`, `reset`) and constructors that take `MediaRemoteState` or sessions are therefore not public. Capabilities with events extend `EventEmitter<...EventMap>`. `AppleDevice` has one protected hook: `reset()`, at the start of `disconnect()`. `AppleTV` overrides it for power. `AppleTV` also registers a wake with `onPrepareMedia()` (`media/prepare.ts`), which `playUrl()`, `streamAudio()` and `streamAudioGroup()` await: a sleeping Apple TV stops a URL right after the start and refuses `SETRATE` of a buffered stream (-71974). A wake takes about 5.5 s to reach `awake`. An Apple TV ignores a wake in the first 6 s or so after it fell asleep (sent at 2 and 4 s: nothing, at 6 s: awake), so `ensureAwake()` repeats it every 2 s while the state is `asleep`, for at most 14 s.
- `devices` is the error boundary. It re-exports all error classes of core, translates `SendCommandError` into `CommandRefusedError` (`reason` and `status` as strings, plus the device's `description`), and `/catalog` throws `CatalogError` (`reason`, `status`). A consumer imports no `Proto` enums or core errors.
- The client name is `Apple Protocols` everywhere (`DEFAULT_CLIENT_NAME` in `core/transport`) unless `identity.name` says otherwise: pair-setup M5, the `X-Apple-Client-Name` header of the AirPlay pairing requests (the name in the receiver's pairing prompt), AirPlay SETUP, URL playback (`clientProcName`), MRP device info and Companion Link `_systemInfo`. The RAOP metadata without stream metadata is `Streaming with Apple Protocols` / `Apple Protocols` / `AirPlay`, configurable with the `metadata` option of RAOP `connect()`. Deliberately unchanged: `clientBundleID` `com.basmilius.apple-protocols`, the RAOP digest username `apple-protocols` and the paths under `~/.config/apple-protocols`.
- Design and deviations: `.research/reports/package-structure.tsx` (approved design) and `.research/parity/devices-api.md` (the devices API, section 0 for what changed). `.research/` is a local folder that git ignores. It holds working notes and exists only on the owner's machine.

## Patterns

### Sessions
`connect(target, options)` in `airplay` and `companion-link` returns a session that is ready: TCP, pair-verify (or transient pairing), encryption and the startup. A session lives once and ends once with `closed(reason, error?)`, reason `local | remote | timeout | error`. Its `signal` (AbortSignal) then fires and takes timers, listeners, open requests and child channels with it. A request on a closed session fails with `ConnectionClosedError`, a request without an answer with `TimeoutError`. RAOP follows the same pattern: `connect(target, {timing, credentials?, metadata?, password?, signal?})` on `/raop` returns a `RaopSession` with `closed`, `signal`, `close()`, `setVolumeDb()` and `stream()`. See "RAOP pairs first on a receiver that pairs" under the protocol pitfalls.

Waiting for something to finish has one shape everywhere: `ended: Promise<void>` (`UrlPlayback`, `AudioPlayback`, `RaopPlayback`, `MediaPlayback` in devices). `UrlPlayback.ended` is lazy. Only the first read starts the `/playback-info` poll or the play queue watch.

Deadlines and timeouts run on `performance.now()` (monotonic): the 30 s keepalive, the discovery cache, play queue extrapolation and the audio glitch window. Wall clock stays only where the value goes on the wire or leaves the process: NTP and PTP timestamps, MRP Cocoa timestamps and `ProtocolStatus.nextAttemptAt`.

### Message sending (MRP over the AirPlay data channel)
`packages/airplay/src/mrp/messages.ts` builds the messages. They go out through `DataChannel.exchange()` (request/response) or `DataChannel.send()` (fire and forget). Every message is a `ProtocolMessage` wrapper with a protobuf extension. If a device does not answer a message type, that message should be a `send()`.

### State tracking
`MediaRemoteState` (`packages/airplay/src/mrp/state.ts`) is a model without I/O. You feed it with `apply(name, message)`, live from the data channel or from recorded messages through `decodeMessage()`. It emits only derived events (`nowPlayingChanged`, `volumeChanged`, `keyboardChanged`, `outputDevicesChanged`, ...). `CompanionLinkState` works the same way. `devices` keeps one long lived model per device and compares public values with what it last announced, so a reconnect does not produce duplicate events.

### Now playing hierarchy
`MediaRemoteState` → `Client` (per bundleIdentifier) → `Player` (per playerPath). Client proxies getters to the active Player. Player extrapolates `elapsedTime` from the Cocoa timestamp + playbackRate. `devices` turns that into a `NowPlaying` snapshot with its own types (`'playing' | 'paused' | ...`, `'off' | 'one' | 'all'`).

### HID events
Remote control uses USB HID usage pages: Generic Desktop (0x01) for navigation, Consumer (0x0c) for media. `MediaRemote.hid` (`packages/airplay/src/mrp/hid.ts`) has the keys and the primitives `press`, `longPress` and `doublePress`. `device.remote.press(key, {mode})` picks the protocol: a tap goes through AirPlay HID if the key exists there, hold and double go through Companion Link if it is connected.

### Pairing
`PairSetup` (M1 to M6, or M1 to M4 transient) and `PairVerify` (Curve25519) live in `packages/core/src/pairing/client.ts`, the accessory side (`PairSetupServer`, `PairVerifyServer`) in `server.ts`. `PairSetupServer` also answers a transient pairing: it sees the transient flag in M1, uses the fixed code, is done after M4 and says so through `transient`; the session keys then come from the SRP secret. A protocol supplies only a `PairingTransport`: a function that sends one message and returns the answer (HTTP body for AirPlay, OPack frame for Companion Link). `pair(target)` in `airplay` and `companion-link` starts a PIN pairing; `AppleTV.pair(target)` returns a `Pairing` that yields `Credentials` (`pair()` is static on `AppleDevice`, so `HomePod` has it too, and `Receiver` has its own). `getAuthPlan(txt)` in `airplay` reads the status flags (`sf`) into `{pairing: 'transient' | 'pin', password, homeAccessControl}`; feature flags are capabilities and never decide the pairing. The plan is a forecast: a receiver that wants a PIN answers a transient pairing with 470, which `connect()` turns into a `CredentialsError`. Every AirPlay pairing request carries `X-Apple-Client-Name`, the name in the receiver's pairing prompt. `Credentials` has one text form. `Credentials.parse()` also reads the hex and base64 objects that Homey and the old storage keep, and `toFields()` writes that hex object for storage that an older release still has to read. M5 sends `{name}` from the identity, `Apple Protocols` by default. Pair-resume (method 6, `PairResumeCache` as an option of `PairVerify` and `PairVerifyServer`) lives only in core: an AirPlay receiver's verify server refuses any method but 2 with an error instead of a fallback, so `connect()` never sends it.

### Connection management
- `Connection<TEventMap>` (`core/transport`): TCP socket wrapper. It connects once without retry, uses `setKeepAlive(true, 10000)` and ends through one `closed` event with a reason.
- `EncryptionAwareConnection`: adds `enableEncryption(readKey, writeKey)` with `EncryptionState` (keys + counters), readable for subclasses through the protected getter `encryption`. `buildNonce(counter, format)` builds the nonce per protocol.
- Recovery lives only in `devices` (`packages/devices/src/lifecycle/`). Each link retries after 1, 2 and 4 s. Apple TV, HomeView and Mac use `quickSlowRare`, with 15 attempts every 2 minutes before retrying every 15 minutes. HomePod uses `quickRare`, with retries every 15 minutes after the quick phase. Every retry first looks up the device again (unicast DNS-SD with a wake knock, then the `resolve(last, signal)` option or a multicast scan). `resolve` gets a signal that fires after 15 s or on `disconnect()`. AirPlay and Companion Link each run their own unicast query (deviation B13 in `.research/parity/devices-api.md`). If one protocol connects while the other waits for a retry, the other tries right away, also in its 2 or 15 minute phase (`retryNow()`, also when AirPlay finds a new address). A failed attempt counts as the attempt it replaced.
- The device reports one `status` event with `disconnected | connecting | connected | degraded | recovering | offline`, a reason and the state per protocol. `degraded`: AirPlay works, Companion Link does not yet. A listener that throws does not stop the other listeners; the error goes to the log.
- `disconnect()` resets the announced values (now playing, volume, power, text, multiroom outputs) and both models right away, reports one `status` `disconnected`, and then waits for the sessions to close (Companion Link up to 10 s). A `connect()` right after it, even without await, starts a new attempt.

### Timing
PTP is the default timing of AirPlay 2 and NTP the fallback, chosen per session after `/info`: `ConnectOptions.ptp` (a `PtpNode`) is used when the node holds UDP 319 and 320 and the receiver has `SupportsPTP`, otherwise `ConnectOptions.timing` (a `TimingServer`, SETUP with `timingProtocol: NTP` + `timingPort`, RTCP 0xD4, no SETPEERS), otherwise no timing. `session.timingProtocol` is `'ptp' | 'ntp' | 'none'`; `streamAudio` refuses with `SetupError` only on `none`, and `connect()` throws `SetupError` only when a node was given that cannot serve and there is no timing server. Receivers send PTP only to ports 319 and 320, so `PtpNode.listen()` has no ephemeral fallback: it rejects when either port cannot be bound (no privilege, as in a Homey app, or another process holds it; one process per host can hold them). `PtpNode` (`timing/ptp/index.ts`) owns the sockets, one per process, and keeps a `PtpPeer` (`peer.ts`) per receiver address. RAOP has no PTP and always uses NTP.

In devices (`lifecycle/timing.ts`) `DeviceOptions.timing` is `PtpNode | TimingServer | false`. Omitted, the devices share one `PtpNode` and one NTP `TimingServer`, which count their users: the first device that connects starts them, the last one to call `disconnect()` closes them, so a Node script exits after `disconnect()`. Each connect passes both to AirPlay `connect()`, which picks per receiver. When the shared node cannot bind 319/320, it logs one warning and the devices run on NTP until the last user releases it. A `PtpNode` from the caller gets the shared `TimingServer` as fallback; a `TimingServer` means NTP only; `false` means no timing. A `Receiver` holds the shared timing only while a stream runs. Logs go to the `log` option of those devices (logger ids `ptp` and `timing-server`).

### Discovery (mDNS)
`Discovery` in `core/discovery` searches for any service type. It has its own DNS encoder/decoder (no deps) and opens several UDP sockets per network interface. `MdnsResponder` advertises (the proxy uses it). Every protocol package has its own `discover()` and service name; `discover()` from `devices` merges AirPlay, Companion Link and RAOP per host. `Discovery.wake(address, ports)` knocks on the ports from `WAKE_PORTS` (devices).

### Multiroom
`device.multiroom` (`packages/devices/src/multiroom/`) has `outputs` (its own type `OutputDevice`: `uid`, `name`, `model`, `groupId`, `isLocal`, `isGroupLeader`, `hasVolumeControl`, `batteryLevel`, no protobuf) with a `change` event, `add/remove/set(...uids)` and volume per output: `getVolume(uid)` (GET_VOLUME), `setVolume(uid, level)` (SET_VOLUME with the output UID), `mute/unmute(uid)` (SET_VOLUME_MUTED). `change` fires only when the list differs from the last announced one. The list survives a reconnect and `disconnect()` clears it. Without AirPlay the methods throw `UnavailableError`. `multiroom` makes the Apple device the sender; `streamAudioGroup()` (devices, package level) makes our process the sender to every member (see "A group stream has one anchor and one latency").

### Playback queue
`device.queue` (`packages/devices/src/queue/`) has `items` (its own type `QueueItem`, with `id` the content item identifier and `isCurrent`), `endAction`, `supportedEndActions`, `supports(command)`, `refresh(range?)` and the commands `play`, `remove`, `move`, `clearUpNext` and `setEndAction`. `refresh()` goes through `PlaybackQueue.requestWindow()`, a PLAYBACK_QUEUE_REQUEST for metadata only, and reads the queue from the reply; the same reply also lands in `MediaRemoteState`. `items` comes from those replies only, because the artwork fetch on every track change narrows the model's queue to one item. After the first `refresh()` a new current item refreshes the same range, and every command refreshes when it succeeded. A command the app does not list throws `UnavailableError` (`unsupported`). `change` fires only when the list differs; `items` survives a reconnect and `disconnect()` clears it. Insert is left out: its payload is a system playback queue with catalog ids that we cannot build or verify.

### Storage
Storage belongs to the app, not to the libraries. Diagnostics has `JsonStorage` in `packages/diagnostics/src/main/storage.ts` and writes to `~/.config/apple-protocols/storage.json`. New pairings are stored in the `Credentials` text form. It reads existing entries as they are.

## Diagnostics app

`packages/diagnostics`: `src/main` (Electron main), `src/preload`, `src/renderer` (React), `src/shared` (IPC contract). The `@apple-protocols/*` deps are in `devDependencies` on purpose: electron-vite externalizes `dependencies`, and then the alias to `../*/src` stops working.

- Several devices at once: `SessionManager` (`src/main/session.ts`) keeps a `DeviceSession` per device, with one shared `PtpNode` (passed as the devices' `timing`, so the shared NTP server of `devices` is the fallback), a `TimingServer` for RAOP and a save queue around `JsonStorage`. The audio panel's Timing section shows the session's `timingProtocol`.
- `device:connect` takes `timing: 'ntp'` to connect a device without PTP, the way a host that cannot bind ports 319 and 320 does: `diag invoke device:connect '{"deviceId":"<id>","timing":"ntp"}'` after a `device:disconnect`. A connect without it goes back to PTP. An Apple TV played a URL for 112 s that way.
- Device type `receiver` is an AirPlay receiver with a model that is neither an Apple TV nor a HomePod (a Sonos, a Mac, a TV). It gets no session: `connect` refuses it, the panels that need remote control hide, and `audio:stream` streams through a `Receiver` without a connect first. `unknown` is a host without a model, such as one with only Companion Link.
- Diagnostics runs only on the public APIs. `device:call { deviceId, root, path, args }` calls a path on one of the roots `device` (the `AppleTV`/`HomePod` object), `airplay`, `mediaRemote` and `companionLink` (the sessions from `device.sessions`). Without `args` it reads a getter. It cannot call setters.
- Contract per domain: `contract.ts` (core), `contract.media.ts` (pair, audio, group, raop, raw, recovery, catalog), `contract.tools.ts` (tool, storage, mdns, proxy). Handlers live in `src/main/channels/<domain>`. To add a channel: map + channel list in the contract file, handler in the channels module.
- The proxy lives in `src/main/proxy/` (AirPlay and Companion Link, with a `ProxyStore` for its identity), with a panel and the channels `proxy:status|start|stop`. The AirPlay proxy presents its own identity in the TXT record and in `/info` (`airplay/identity.ts`), otherwise a controller recognizes the real device and sends the audio there. It answers a PIN pairing and a transient one, and it needs stored credentials for the device; for a receiver without a screen, pair with the code `3939`. It does not relay audio or timing. On macOS port 7000 belongs to the AirPlay receiver, so start it on another port. Its traffic lands in the traffic buffer as protocol `proxy`, under the device it relays to. `src/main/discovery.ts` keeps its own copy of the discovery merge, because the panels show the raw results.
- To add a panel: a folder under `src/renderer/panels/<id>/` plus a line in `registry.sdk.ts`, `registry.media.ts` or `registry.tools.ts`. A device panel also gets a place in `PANEL_SECTIONS` (`registry.ts`): Device, Control, Streaming or Inspect.
- Panels use `Card.Root`, `Card.Header` and `Card.Body` from `@adecore/ui`, with `CardGrid` for card layouts and `StatStrip` for Statistics totals. Shared building blocks live in `src/renderer/ui/` (`KeyValue`, `StatusPill`, `StatusBar`, `ICONS`) and `panels/sdk-shared` (`EventFeed`, `PanelLink`, `NotConnected`, `ResultBlock`).
- Logs come in through `reporter.setSink()` (core) with a `deviceId`, without console patching.
- Statistics live in `src/main/statistics.ts`: counters per device in 2 second intervals, with 30 minutes of history. `statistics:history` delivers the charts and totals. The counters are separate from the bounded log and traffic buffers and keep counting while the panel is closed. A restart of main clears the history.
- Agent bridge in `src/main/agent/` (`server.ts`, `guard.ts`, `resume.ts`, `actions.ts`), CLI in `cli/diag.ts`, shared types in `src/shared/agent.ts`. `handle()` also registers every handler for `invoke()` in `ipc.ts`, so a new channel is available to the agent automatically. The bridge is on in dev, or with `--agent` / `DIAGNOSTICS_AGENT=1`.
- The shell (`src/renderer/shell`) is built on `Workspace` from `@adecore/ui`: device switcher in the top row, sidebar with the panels of the selected device, rail with the log console and tools as a side panel. One panel is visible at a time; `state/layout.ts` remembers which one per device.

## Debugging against a real device (agent loop)

The diagnostics app has an agent bridge: an HTTP server on loopback that offers all invoke channels of the contract, plus the log, event and traffic buffers. `diag` is its CLI. The user starts the app with `bun --cwd packages/diagnostics dev:agent` (`electron-vite dev --watch`). Never start it yourself. If `diag` reports that the bridge is not running, ask the user to start it.

```bash
bun run diag wait-ready                          # wait for the app and for devices to reconnect
bun run diag devices --scan                      # <device> is then an id or part of the name
bun run diag connect woonkamer-tv
bun run diag mark                                # remember the current cursors
bun run diag call woonkamer-tv device remote.press up
bun run diag call woonkamer-tv device remote.press select '{"mode":"hold"}'
bun run diag call woonkamer-tv device status     # without args: read a getter
bun run diag call woonkamer-tv mediaRemote state.volume
bun run diag call woonkamer-tv device multiroom.outputs   # the output UIDs for multiroom.getVolume/setVolume/mute
bun run diag traffic --since-mark --decoded      # what went over the wire
bun run diag events --since-mark --source dataStream
bun run diag logs --since-mark --group error
bun run diag wait events --name volume.change --timeout 10
```

Connecting, step by step:

1. `wait-ready` reads the port and token from `~/.config/apple-protocols/diagnostics-agent.json`. That file exists only while the app runs.
2. `devices --scan` fills the discovery. `connect` works only on a device from the last scan.
3. `<device>` must match exactly one device. "Woonkamer" matches three, so use `Woonkamer-TV` or the id. The error message lists the candidates.
4. `connect` uses the credentials from `storage.json`. An Apple TV without credentials must be paired first (`pair:start`, the user enters the PIN). A HomePod connects without them.
5. `connect` sets up AirPlay and then Companion Link, and returns the snapshot. Check with `status` or `snapshot <device>`.

If it gets stuck, read the traffic before the code. `traffic --limit 60` shows where the handshake stops, `logs --group error` shows the error. Look up an `Exchange timed out for <uuid>` with `traffic --grep <uuid> --decoded`. If only an outgoing message shows up, the device does not answer that message type and it should be a `send()`. Put `timeout 20` in front of a command that may hang.

The recipe: `mark`, perform the action, read `traffic`/`events`/`logs --since-mark`, change the code, `wait-ready`, repeat. A change in `packages/*/src` restarts main automatically. The bridge reconnects the devices that were connected through `connect`. Cursors start at 0 again after a restart; `--since-mark` handles that.

Recovery and proxy:

```bash
bun run diag invoke recovery:status '{"deviceId":"<id>"}'                         # status of the device, per protocol
bun run diag invoke recovery:simulateDrop '{"deviceId":"<id>","stream":"data"}'   # control, data, event or companionLink
bun run diag proxy status                                                          # running proxies, with PIN and counts
bun run diag proxy start woonkamer-tv airplay --confirm                            # only after the user agrees
bun run diag proxy stop airplay
```

- Output is compact. `--decoded` shows the decoded messages, `--json` the whole record, and `--grep`, `--limit` and `--protocol`/`--direction`/`--source`/`--name`/`--group` filter. Binary values are cut off at 64 bytes; `--bytes <n>` or `--full` removes that limit. Always filter first: artwork alone is hundreds of kilobytes.
- Event sources: `device` (the `status` event), `state` (capability events such as `nowPlaying.change`, `volume.change`, `power.change`, `text.change`), `airplayState` (the MRP model), `dataStream`, `eventStream` and `companionLink`.
- Traffic is plaintext (after decryption, before encryption). It comes from `logger.traffic()` in `DataChannel`, `EventChannel`, Companion Link `stream.ts` and `RtspClient` (so also the AirPlay control channel and RAOP), plus the proxy. RTP audio packets are not in it. A new tap point is a `logger.traffic()` call; without a sink (Homey) it does nothing.
- Agent calls use the explicit action list in `src/main/agent/actions.ts`: actions on the root `device` (`remote.press`, `remote.keyDown`, `remote.keyUp`, `volume.*`, `playback.*`, `power.*`, `text.*`, `apps.*`, `accounts.*`, `touch.*`, `gamepad.*`, `nowPlaying.lyrics`, `nowPlaying.languages`, `nowPlaying.supports`, `system.getCaptionMode`, `system.setCaptionMode`, `multiroom.getVolume`, `multiroom.setVolume`, `multiroom.mute`, `multiroom.unmute`, `queue.*`) and a fixed list of getters per root, among them `device multiroom.outputs` for the output UIDs and `device queue.items` for the queue item ids. Direct protocol methods are available only through the app. `raw:send` validates the catalog arguments and requires `--confirm`. SDK volume (also per output) is 0 to 1. In diagnostics RAOP takes 0 to 100 percent and converts that with `pctToDbfs` to `volumeDb`; `raop:stream` returns as soon as the audio runs. Audio streaming uses -144 to 0 dB. Invalid arguments are refused even with confirm.
- The Performance panel and `diag invoke performance:status` show event loop p95/p99/max, the peak since reset, RSS/heap/external and the retention per capture buffer. `performance:reset` clears the measured peak. Audio shows the FFmpeg buffer and the pause state. The pause threshold is one second of PCM, with at most one extra stdout chunk.
- Limits (`src/main/agent/guard.ts`): volume above 0.5 (also `multiroom.setVolume`), `volume.up`, `multiroom.unmute`, `queue.remove`, `queue.clearUpNext`, `proxy:start` and channels that discard credentials (`pair:forget`, `storage:remove*`) are refused until the user agrees, and after that need `--confirm`. `storage:read` with `reveal` and `audio:pickFile` are never allowed. PIN pairing needs the user, who reads the code from the screen.
- The device is in someone's home. Do not run actions in a loop without a reason, and restore what you changed (volume, power, playback).

## Event system

All classes use Node.js `EventEmitter<EventMap>` (typed, no custom wrapper). Pattern:
```ts
type EventMap = {
    eventName: [arg1Type, arg2Type];
};
class Foo extends EventEmitter<EventMap> { ... }
```

Each class defines its EventMap locally. An EventMap that consumers need is exported (`MediaRemoteStateEventMap`, `CompanionLinkStateEventMap`, `DataChannelEventMap`, `EventChannelEventMap`, `RaopEventMap` on `/raop`, and in devices `NowPlayingEventMap`, `VolumeEventMap`, `PowerEventMap`, `TextEventMap`, `MultiroomEventMap` and `QueueEventMap`). An exported EventMap is named after its domain, never a bare `EventMap`. Every layer has its own events: a channel emits messages, a model turns them into state changes, the device emits `status` and its capability events. No layer passes on an event of another layer unchanged.

## Error hierarchy

```
AppleProtocolError                (packages/core/src/errors.ts)
├── ConnectionError
│   ├── ConnectionTimeoutError
│   └── ConnectionClosedError
│       └── SetupClosedError      (packages/companion-link/src/session.ts)
├── PairingError
│   ├── AuthenticationError
│   ├── CredentialsError
│   └── TLV8PairingError          (with `code`)
├── CommandError
│   ├── SendCommandError          (packages/airplay/src/mrp/commands.ts)
│   └── CommandRefusedError       (packages/devices/src/errors.ts)
├── SetupError
├── DiscoveryError
├── EncryptionError
│   └── DecryptionError
├── InvalidResponseError
├── TimeoutError
├── PlaybackError
├── UnavailableError              (packages/devices/src/errors.ts)
└── CatalogError                  (packages/devices/src/catalog/errors.ts)
```

Everything without a path lives in `packages/core/src/errors.ts`. `devices` re-exports all error classes of core. At the devices boundary, `CommandRefusedError` replaces the `SendCommandError` with `Proto` enums by strings (`reason`, `status`). The original error is in `cause`. `CatalogError` has `reason` (`invalidArgument | unauthorized | forbidden | requestFailed | invalidResponse | tooLarge`) and `status` (HTTP or null).

## Logging

A custom two layer system in `packages/core/src/reporter.ts`:
- `Reporter` (singleton `reporter`): manages debug groups (`debug`, `error`, `info`, `net`, `raw`, `warn`), `.all()` / `.none()` / `.enable(group)` / `.disable(group)`, plus `setSink()` and `setTrafficSink()`
- `Logger` (per device through `Context` from `core/transport`): methods `debug()`, `error()`, `info()`, `net()`, `raw()`, `warn()`, `traffic()` with ANSI colors. An optional `LogSink` forwards the entries per device. `devices` uses that for the `log` option.
- Production library code uses only the Logger system, never `console.log` directly

## TypeScript configuration

All packages share these settings:
- `target: esnext`, `module: esnext`, `moduleResolution: bundler`
- `strict: false`, `isolatedModules: true`, `skipLibCheck: true`
- `isolatedDeclarations: true` (except `devices`)
- Path aliases for dev time cross package imports: `@apple-protocols/core/*` → `../core/src/*`, `@apple-protocols/airplay/*` → `../airplay/src/*`, `@apple-protocols/*` → `../*/src`
- Output: ESM (`.mjs` + `.d.mts`) per entry in `dist`. Audio-source also bundles `decode-worker.mjs` and the shared decoder chunks. The decoders run in that worker. If the file is missing (`MODULE_NOT_FOUND`), they decode on the calling thread
- tsdown takes the output target from `engines.node` (`^18.17.0 || >=20.3.0`)

## Code conventions

- See `.editorconfig`: 4 spaces, single quotes, semicolons, LF, no trailing commas
- Private class fields with a `#` prefix
- A top level function and a named component are a `function` declaration. A helper inside a function is an arrow function assigned to a `const`
- A class method is a method, never an arrow function as a property. Bind it where you pass it on
- Write function members of a type or interface as a method signature (`open(signal: AbortSignal): Promise<T>;`), not as a property with an arrow type. `readonly` drops off those members. A callback as a parameter may stay an arrow type.
- Clean up listeners on a session or channel through the session's `AbortSignal`, not with `#bound*` fields and a manual `off()`
- `waitFor(ms)` for delays in HID press/release
- Error classes always set `this.name` in the constructor
- No references to other implementations, projects or external sites in code comments and documentation. Keep the fact and the reason, leave out the source.
- All exports go through `packages/*/src/index.ts` or the `index.ts` of a subpath

## Protocol pitfalls

### The EventChannel key swap is deliberate
`packages/airplay/src/channels/event.ts` derives the keys swapped. The HKDF info strings are named from the Apple TV's perspective:
- `Events-Write-Encryption-Key` = what the Apple TV **writes** to us → we use it as the **read** (decrypt) key
- `Events-Read-Encryption-Key` = what the Apple TV **reads** from us → we use it as the **write** (encrypt) key

The reason: the receiver opens the event connection, so read and write are swapped.

### Nonce formats per protocol
- **Companion Link**: 12 byte LE counter at offset 0 (the counter is 8 bytes, the trailing 4 bytes are zero)
- **AirPlay** (DataChannel/EventChannel): 4 zero bytes + 8 byte LE counter at offset 4

In code, `buildNonce(counter, format)` (`core/transport`) builds them: `counter-at-0` for Companion Link, `counter-at-4` for AirPlay.

### Separate encrypted and plaintext buffers
`EncryptedChannel` (`packages/airplay/src/channels/encrypted.ts`, the base of DataChannel and EventChannel) and `RtspClient` (`packages/airplay/src/rtsp/client.ts`) use a separate `#encryptedBuffer` for incoming TCP data and `#buffer` for plaintext that is already decrypted. With partial TCP frames this keeps new ciphertext from ending up next to plaintext. Otherwise the ChaCha20 decoder would read that plaintext as a frame header, which causes corruption or a deadlock.

### AirPlay receive frames are not limited to 1024 bytes
The encoder sends chunks of 1024 bytes, but receivers also send larger ChaCha20 blocks. On receive, use the 2 byte LE length and the buffer boundary of the stream. A 1024 byte parser limit breaks the connection with Apple TV and HomePod. The length is AAD and the auth tag stays mandatory.

### OPack references follow the device's table
A reference (`0xA0` to `0xC4`) points to the nth value in a table that the encoder and the decoder each build themselves. Both sides must record the same values, or an index points to something else. The table holds strings of at least 1 byte, bytes of at least 2 bytes, floats, dates, UUIDs and integers outside -1 to 39 (also in a fixed width). Arrays and dictionaries never go in. Integers are signed. A plain negative number stays 8 bytes (`0x33`), because devices always received it that way. A UUID encodes from `OPack.uuid()` and decodes to that same `Uuid` type, so it stays apart from 16 bytes of data; `OPack.float32()` writes a single precision float. A device refuses more than 32 nested containers.

### MRP commands have a wire value of their own
The device keeps an internal command enum and translates it for every message. `Command` in `packages/airplay/proto/CommandInfo.proto` holds the wire values. They do not run on after 63: 64 is `LeaveSharedPlaybackSession`, 65 `PostEventNotice`, 124 `SetSleepTimer`, 135 `ChangeQueueEndAction`, 142 to 146 and 149 the newer ones. Take a new value from the device's translation table, never from the order of declaration. In `CommandOptions`, the time fields (`commandTimeout`, `sleepTimerTime`, `referencePosition`, the two assistant timestamps) are doubles. An integer in a fixed64 reads as almost zero on the device. The sleep timer is its own command, `SetSleepTimer` (124), with the duration in seconds and a stop mode: 0 off, 1 after the time, 2 at the end of the chapter, 3 at the end of the item. Only mode 1 carries a time, and mode 0 cancels. An app must list the command in its supported commands; the Music app on tvOS does not, and then the command is accepted and does nothing. The vocals control levels (80 to 82) are floats. Wire 147 (`EnhanceDialogue` in the protobuf enum) has no entry in either translation, so a device never sends or takes it. EnableLanguageOption (53) and DisableLanguageOption (54) carry the option in `languageOption` (field 27) as a keyed archive of an `MRLanguageOption`, which the device unarchives (`archiveLanguageOption()` in `mrp/languageOption.ts`); a raw protobuf does not decode there. Type 0 is audible, 1 legible. The macOS MediaRemote framework decodes our archive and our command options the same way (checked with a small Swift program that loads the framework). `releaseDate` in the content item metadata is seconds since the Unix epoch, not the Cocoa epoch.

### Playback queue positions count from the current item
The `location` of a PLAYBACK_QUEUE_REQUEST counts from the current item: 0 starts there, a negative value starts in the history. A queue window holds its current item at the absolute value of its `location` in `contentItems`; an artwork width or height of 0 leaves the artwork out. RemoveFromPlaybackQueue (56), ReorderPlaybackQueue (55) and PlayItemInPlaybackQueue (57) need `contentItemID` in the options, and a reorder needs `insertAfterContentItemID` too; the receiver drops the command without them. There is no "insert before" for a reorder. ChangeQueueEndAction (135) carries `queueEndAction`: 0 clear, 1 none, 2 reset, 3 autoplay.

A SEND_COMMAND_RESULT carries one handler status per handler (field 2 repeats, one varint each) and a nested `commandResult` with its own `sendError`, `statuses` (each with a code, a dialog and an error), `sendErrorDescription` and `error`. A receiver may fill either level, so `SendCommandError.from()` reads both. The status codes do not run on either: 109 `CannotModifyQueueWithPlaybackTokenItems`, 404 `UnsupportedCommand`, 555 `Timeout`.

### A Companion Link controller needs a device id of its own
`_systemInfo` announces a device id (`_i`) and a Bluetooth address (`_pubID`). An Apple TV delivers its pushed events (`_iMC`, `SupportedActions`, the text input events) to one connection per device id. Two controllers that announce the same id, such as two apps on this library that both talk to one Apple TV, take each other's events: a connection then gets every reply and no event at all, and registering the interests again does not help. Measured with three controllers on one Apple TV: about one connection in three got events, against every connection on an Apple TV with one controller. Both values therefore come from the pairing id, which is the same on every connection of one controller (a random id makes the Apple TV see a new remote each time) and differs between controllers.

### Companion Link ids come from the device
A request or event id that no device binary knows gets no answer, so take every id and key from the device side. The media control command `_mcc` reads `_skpS` (seconds, a double) for skip and `_mcs` for captions (1 automatic, 2 always on, 3 forced only, and 4 toggle, which only goes out; `CaptionSetting` in companion-link). The buttons of `_hidC` run from 1 to 19 and end with 14 play/pause, 15 page up, 16 page down, 17 guide, 18 mute and 19 power (a tap opens Control Center, a hold puts the device to sleep); an Apple TV refuses a higher id with `Unsupported command`. `ToggleCaptions` is no toggle: it carries the new state as the string `YES` or `NO` in `CaptionsEnabled`. The current state is `captionsEnabled` in `NowPlayingInfo`, an event that holds only what changed, so an empty field keeps its value. The screensaver (11) is refused at once while the device sleeps, often gets no reply when it is accepted, and never gets one on the release, so `Hid` waits at most a second and sends no release. The game controller event is `_hidGC` and carries the whole controller in one message. It does nothing before `_gcStart`, and Home, Menu and Options count only with the flag `0x100`. A stick reads up as a positive y, the opposite of a browser's Gamepad API. `_gcStop` makes the Apple TV close the Companion Link connection (seen on two Apple TVs, every time), so `GamepadControl.stop()` in devices releases every control and does not send it; a new `_gcStart` after that is fine. App sign-in, the TV provider and restricted access have no controller request: the Apple TV starts those flows itself, toward an iPhone.

### Companion Link input keeps the `_hidC`, `_hidT` and `_tiStart` ids
A native remote that negotiates TVRC protocol version 1.2 (the `ProtocolVersionKey` in the `TVRCSessionStart` reply) sends input under other ids: `HIDCommand` with `HIDCommand`/`HIDButtonState`, `HIDTouchStart`/`HIDTouch`/`HIDTouchStop` with `TouchFlags`, `Width`, `Height`, `TouchFinger`, `TouchPhase`, `CoordinateX`, `CoordinateY`, `Nanoseconds`, and `TextInputStart`/`TextInputChanged` with `TextInputData`/`TextInputVersion`. The values are the same as those of the older ids: the command codes 1 to 19, button state 1 down and 2 up, touch phases 1 began, 2 moved, 3 stationary, 4 ended, 5 cancelled, coordinates as a position from 0 to 1 times the size from the touch start (1000 by default). Buttons and touch keep the older ids, which an Apple TV still takes. Text input follows the version, and a native remote runs exactly one of the two paths. The session announces version 1.2 in `TVRCSessionStart`; for a device that answers 1.2 it registers an `_interest` in `TextInputStarted`, `TextInputStopped` and `TextInputChanged`, then sends `TextInputStart` with an empty content, once per connection. The reply carries the field that already has focus in `TextInputData`, the events report the changes (the device then pushes `_tiStarted`/`_tiStopped` next to them), and a write goes out as a `TextInputChanged` event on the session it already knows. A `_tiStart` on that connection silences the events: seen on two Apple TVs, with the legacy path alone, with both paths, and with the interests registered afterwards. An older device gets the legacy path (`_tiStart`, a fresh one per write, `_tiC`). The remote keyboard of a native remote has no return key action over Companion Link (its `sendReturnKey` is empty), and RTI document traits keep the keyboard and return key types in a nested `tiTraits` object whose keys the material does not show; `devices` takes those traits from the AirPlay KEYBOARD message.

### The RAOP digest covers the method and the path of each request
`RaopRtspClient` computes the Authorization header per request, over the real RTSP method and the path that goes on the wire. With `qop=auth` in the challenge it adds `nc` and `cnonce`. A receiver lets its nonce expire (about 120 s); a 401 with a new nonce gets one retry with that nonce.

### RAOP pairs first on a receiver that pairs
A RAOP receiver that is also an AirPlay 2 receiver (feature bit 38, 43, 46 or 48 in `ft`) can refuse an unpaired sender: the Sonos Era 100 "Kantoor" (`sf` 0x4) answers ANNOUNCE with 200 and SETUP with 403, while "Eetkamer" (`sf` 0x404, same firmware) accepts the same requests. After a transient pairing on the RTSP connection both accept. RAOP `connect()` therefore pairs whenever the flags say so (pair-verify with `credentials`, transient without), encrypts RTSP the same way as the AirPlay control channel (`RtspClient.enableEncryption`) and sends `/auth-setup` by the AirPlay rule. A paired receiver that is still waiting on NTP does not answer SETUP until the timing server answers it. The codec comes from `/info` when it lists audio formats (the Sonos names PCM in `cn` but lists only ALAC and AAC in `/info`), else from `cn`. The audio goes unencrypted when `et` lists 0, RSA encrypted (AirTunes key, RSA-OAEP SHA-1, AES-CBC per packet) when it lists 1; FairPlay (3, 5) and MFi-SAP (4) are not supported.

### Receivers of other brands want more than an Apple receiver
A Sonos Era 100 shows what an MFi receiver expects. Captures of an iPhone and a Mac that stream to it are the reference:
- `/info` lists the audio formats per stream type. Apple receivers send `supportedFormats` (`audioStream`, `bufferStream`, `screenStream`, `lowLatencyAudioStream`, each a mask of `audioFormat` bits); a sender reads `audioStream` for a realtime stream and fills a missing `supportedFormats` from the feature bits 18 to 21 (PCM, ALAC, AAC-LC, AAC-ELD). The Sonos sends only `supportedAudioFormatsExtended` (lists of bit positions) and takes ALAC and AAC-LC, no PCM. `audio/format.ts` reads `supportedFormats.audioStream`, then `supportedAudioFormatsExtended.audioStream`, then `supportedAudioFormats`, then the feature bits. It picks PCM when the receiver takes it or nothing names a format, otherwise ALAC (`audio/alac.ts` wraps the PCM in uncompressed ALAC frames), and refuses before SETUP when it takes neither.
- After pairing and before the first SETUP a sender posts `0x01` plus a Curve25519 public key to `/auth-setup`, for a receiver with the feature `Authentication8` and without `SupportsUnifiedPairSetupAndMFi`. `connect()` does that; the answer is not verified.
- A Mac sends realtime audio as stream type 96 with ALAC, the same SETUP values we send, but with `timingProtocol: PTP`, `timingPeerInfo`, `timingPeerList` and SETPEERS. An iPhone playing music sends buffered audio: type 103, AAC-LC, 1024 frames per packet, SETMAGICCOOKIE and SETRATE. With NTP the Sonos accepts our stream, reports that it plays, and stays silent.
- A receiver without a screen takes a PIN pairing with the fixed code `3939`, which gives long-term credentials.

### Audio redundancy repeats whole packets
`redundancy` (0 to 7) on `streamAudio()` and the group options sends the N packets before each new one again, as the same datagrams, and announces `redundantAudio: N` (an integer) in the stream SETUP; a receiver with that key stops sending NACKs. A sender only uses RFC 2198 (payload type 97) toward feature bit 61, and its 10-bit block length cannot hold a packet of 352 frames (1408 bytes PCM, 1412 ALAC), so for these packets a sender repeats whole packets as well. The RFC 2198 headers would also sit in the clear before the encrypted audio, not inside it. Feature bit 11 (`AudioRedundant`) is not read.

### PTP: the receiver is usually the clock
How a session picks PTP or NTP is under "Timing" in the patterns. With PTP the sender does not impose its time. A Mac announces itself as master (priority1 250), sees the receiver announce a better clock (a Sonos announces 248) and follows it: it stops its own sync and announce and only sends delay requests, about eight per second. `PtpPeer` does the same, with state `slave`, and falls back to master after 4 s without an announce. The receiver sends PTP only to a peer it knows, so the session SETUP carries `timingPeerInfo`, `timingPeerList` and `asyncPTPClockConfig` instead of a `timingPort`, and SETPEERS follows RECORD with our addresses. The audio then points at that clock: RTCP packet 0xD7 (28 bytes) with the time on the grandmaster's clock and its clock id, where NTP sends 0xD4. Both clocks count uptime, not Unix time. A HomePod can announce a grandmaster that is a third device. A HomePod fills a DelayResp differently from the standard: `receiveTimestamp` holds the origin of its last Sync and `correctionField` the time since then, so the two add up; a Sonos follows IEEE 1588 and they subtract. A `receiveTimestamp` of zero comes before the first Sync and is skipped. The offset filter ignores a sample with a negative delay and needs 12 samples before it settles. With this a Sonos Era 100, a HomePod mini and an Apple TV play with PTP. A HomePod mini stayed silent now and then when streams were started by hand in quick succession; with 13 s between streams it played 16 times out of 16. That cause is open.

### NTP timestamps must be wall clock
`NTP.now()` in `packages/core/src/encoding/ntp.ts` must use `Date.now()` (wall clock ms since the Unix epoch). `process.hrtime.bigint()` is a monotonic clock (nanoseconds since process start) and yields NTP timestamps that are off by ~50 years. The Apple TV compensates with a constant offset, but a process restart changes that offset completely.

### URL playback has its own rate and seek commands
In a play queue session `UrlPlayback` pauses and resumes with `{type: 'setRate', rate}` and jumps with `{type: 'seek', kind: 'request', messageID, item: {uuid}, time}`, where `time` is a CMTime dictionary. The receiver answers a seek later on the event channel with `type: 'seek', kind: 'response'`, the same `messageID` and the `position` it took. Measured on an Apple TV: a seek while paused is accepted, but now playing keeps the old position until playback resumes. A receiver without a play queue gets `POST /rate?value=` and `/scrub`; that path has not run on a device.

### Status flag 0x20000 says that a sender is active
A receiver sets `0x20000` in the TXT `sf`/`flags` when a sender starts a stream or a URL, keeps it during a pause and clears it at the end (`isReceiving()` in airplay, `isReceiving` on a `DiscoveredDevice`). Our own remote control session does not set it. Measured on an Apple TV and a HomePod mini with realtime, buffered and URL playback; a Sonos Era 100 kept `sf=0x0` during both kinds of stream. `0x100000` follows the audio on a HomePod mini and a URL on an Apple TV, but stayed off during a realtime stream to that Apple TV, so the code does not read it.

### A receiver passes its controls on to the sender
During a stream a receiver sends `POST /command` with `type: sendMediaRemoteCommand` over the event channel: `value` is a four character code (`paus`, `play`, `plps`, `stop`, `nitm`, `pitm`, `skpf`, `skpb`, and `dvlc` with the device volume in `params.volume`), `modernMediaRemoteCommand` the MediaRemote number as a string, `params` the command options. A HomePod mini sends them with `senderSupportsRelay: false` in the SETUP, so that key stays false. The receiver does not pause by itself. `parseReceiverCommand()` (`airplay/src/channels/receiverCommand.ts`) turns the body into a `ReceiverCommand` for `onCommand` of a stream and the `command` event of a group. To test it without touching the speaker, send `playback.pause` over Media Remote to the device that plays the stream.

### A group stream has one anchor and one latency
`streamAudioGroup()` (`packages/airplay/src/audio/group.ts`, events in `GroupAudioEventMap`; devices wraps it in `media/group.ts` with `GroupPlaybackEventMap`) sends one source to several receivers. The receivers do not know each other; they play in sync only because every stream describes the same local moment. So the group takes one `AudioAnchor` (`{rtp, ntp, ptpLocalNs}`, `takeAnchor()` in `stream.ts`) right before its pacing loop, and every member's 0xD4/0xD7 packets convert that same anchor to the clock of their own receiver: NTP as is, PTP through that peer's timeline. All members announce the same latency (`GROUP_LATENCY`, 11025 frames) and get every packet with the same RTP timestamp (`sendFrameData(frames, rtpTime, marker)`). An anchor or latency per stream puts each receiver on its own timeline. A member prepared with `join` sends no sync until `sync(anchor)`. A late member FLUSHes with the running position and sets the marker bit on its first packet. A single `session.streamAudio()` still takes its own anchor in `prepare()` and is unchanged on the wire. A mixed group follows two local clocks (`Date.now()` for NTP, the monotonic PTP clock): they agree within about a millisecond. The accuracy is that of our offset measurement per receiver; nobody has measured two receivers side by side yet.

### A buffered stream frames its audio with a length that counts itself
`session.streamAudio(source, {mode: 'buffered'})` (`audio/buffered.ts`, `audio/bufferedPlayback.ts`; devices: `BufferedPlayback` in `media/media.ts`) is experimental and not the default. Facts from a capture of the Music app on a Mac playing to a Sonos Era 100 (control encrypted, audio on TCP port 7104) and from the sender frameworks:
- Stream type 103 sends its audio over a TCP connection of its own, to the port in `streamConnections.streamConnectionTypeAPAP.streamConnectionKeyPort` of the stream SETUP answer. The receiver writes nothing back on it, only TCP ACKs, with an unscaled window of 12 to 15 KB.
- A frame is a 4-byte big-endian length that includes itself, the media time as CMTime (int64 value and int32 timescale, big-endian), a 24-bit sequence number, then the encrypted extension list and audio packet, the 16-byte tag and the 8-byte little-endian nonce counter (0, 1, 2, ...). The AAD is the 12 CMTime bytes, not the sequence number. The key is `shk` (`streamConnectionKeyUseStreamEncryptionKey: true`), the 12-byte nonce four zero bytes and the counter, as in realtime RTP. The capture shows the counter in the clear; key and nonce layout come from the frameworks (an 8-byte nonce cipher, 64x64), and receivers play what we send with it.
- An extension is a varint type, a varint length and the value; type 0 closes the list. Type 2 is the index of the `audioFormat` bit (`02 01 13 00` for ALAC 24-bit). An Apple receiver takes the format of a frame from type 2 alone. Without it a HomePod mini reported that it played and stayed silent. A Sonos Era 100 played frames with an empty list.
- The Mac's AAC frames step the media time by 1024 at timescale 44100 and the sequence number by 1. Media times stay below 2^32. After a seek or a new track the media time jumps and the sequence number skips ahead; a 44-byte frame without audio came right before one jump.
- The Mac sends far ahead of real time: about 9 s of audio in the first second, then about four seconds per second until TCP holds it back. Our engine keeps 8 s ahead of the play position.
- With one receiver the receiver picks the anchor: `SETRATE {rate: 1, mediaTimeValue, mediaTimeScale}` answers with `networkTimeSecs`, a 64-bit `networkTimeFrac`, `networkTimeTimelineID` (the grandmaster's clock id) and `status: 0`. Pause is `SETRATEANCHORTIME {rate: 0}`, resume `SETRATE` again. `FLUSHBUFFERED` takes a plist body (`flushUntilSeq` plus `flushUntilTS` or `flushUntilMediaTimeValue`/`Scale`, optionally `flushFrom*`), not headers; the receiver drops packets below `flushUntilSeq`.
- ALAC over 103: an Apple receiver builds the ALAC cookie itself from `spf` and the format, but a native sender passes the file's cookie through `SETMAGICCOOKIE`, so we send the 24-byte ALACSpecificConfig too. The decoder takes the bit depth from the cookie; an escape frame does not carry it.
- Formats for `bufferStream`: a Sonos Era 100 lists `[18, 22]` (ALAC 44100/16/2, AAC-LC), an LG TV `[18, 22, 23]`. Apple TVs and HomePods list ALAC only at 24 bits (19, 21) plus AAC-LC, AAC-ELD and multichannel formats, no 18; a Mac lists `[21, 22, 23]`. `selectBufferedFormat()` takes 18 when listed, else 19 (the 16-bit source shifted left by 8 in 24-bit escape frames, cookie with bit depth 24), and refuses 48000 Hz because there is no resampler.
- A Sonos Era 100 (ALAC 16-bit), a HomePod mini and an Apple TV (both ALAC 24-bit) play our buffered stream.
- Diagnostics: the audio panel has an engine switch (`engine` in `audio:stream`), and `audio:pause`, `audio:resume` and `audio:seek` for a running buffered stream; `audio:status` carries `engine` and `buffered`.

## CI/CD

`.github/workflows/checks.yml` runs on pull requests and pushes to main: `bash build.sh` (diagnostics included, into `out-check/`), the pairing test of core, the proxy smoke test and the docs build. `.github/workflows/released.yml` (trigger: every published GitHub Release) replaces `"0.0.0"` → version (the tag without `v`) and `workspace:*` → version, builds the five libraries and publishes `core`, `airplay`, `companion-link`, `audio-source` and `devices` with `npm publish --provenance --access public`, under dist-tag `next` for a prerelease and `latest` for a regular release. Then it deploys the docs with `cloudflare/wrangler-action` to Cloudflare Workers (apple-protocols.dev): live for a release, as a version without traffic for a prerelease. `.github/workflows/docs.yml` deploys the docs manually from `main`. The deploys use the secret `CLOUDFLARE_API_TOKEN`; the account id is in the workflow. Without that repository secret the docs steps of `released.yml` (which run after npm publish) and `docs.yml` fail. The workflow runs on Node 24 with npm `^11.5.1` (npm 12 does not install on every Node version). Publishing goes through npm trusted publishing (OIDC, `id-token: write`), without `NPM_TOKEN`; Bas sets up the trust per package on npm himself. `diagnostics` is private and is not published.

A prerelease cannot create the docs Worker: `wrangler versions upload` needs a Worker that exists. A new Worker gets its first deploy through `docs.yml`.

## Releasing

Releases go through the `release` and `release-notes` skills, with an `unslop` pass over the notes.

- Tags have no prefix (`1.0.0-beta.2`) and the title is `Release <version>`. A pre-release publishes the five packages under the npm dist-tag `next` and uploads the docs as a version without traffic. A regular release publishes under `latest` and puts the docs live on apple-protocols.dev.
- Check command: `rm -rf packages/*/dist && bash build.sh && bun run packages/core/test/pairing-server.ts && bun run packages/diagnostics/test/proxy-smoke.ts && bun --cwd docs build`.
- The changelog uses "New packages" as its noun and groups features by package (**Devices**, **AirPlay**, **Companion Link**, **Audio source**, **Core**).

## Tests and tooling

- Automated tests are postponed to a separate, thorough testing effort. Do not add tests for now. Validate changes with the builds, the two test scripts above, the docs build and diagnostics.
- Manual device tests run through diagnostics. For comparisons with the production version: `tools/parity/capture.sh` and `tools/parity/compare.ts` (see `.research/parity/HANDOFF.md`, local only).
- No linter or formatter; the style rules live in `.editorconfig`.
- No Docker or `.env` files.
