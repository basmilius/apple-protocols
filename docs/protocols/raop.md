# RAOP

```ts
import { connect, discover, toTarget } from '@apple-protocols/airplay/raop';
```

RAOP is the older AirPlay audio protocol, over RTSP and RTP. Use it for receivers that do not speak AirPlay 2, such as an AirPort Express. For an Apple TV or HomePod, [AirPlay audio streams](/protocols/airplay-media) are the better choice.

## Streaming

```ts
import { TimingServer } from '@apple-protocols/airplay';
import { connect, discover, pctToDbfs, toTarget } from '@apple-protocols/airplay/raop';
import { FileSource } from '@apple-protocols/audio-source';

const timing = new TimingServer();
await timing.listen();

const [receiver] = await discover();
const session = await connect(toTarget(receiver), {timing});

session.on('closed', reason => console.log('closed', reason));

const playback = await session.stream(await FileSource.fromPath('song.mp3'), {
    volumeDb: pctToDbfs(40),
    metadata: {title: 'Song', artist: 'Artist', album: 'Album', duration: 215}
});

await playback.ended;

await session.close();
timing.close();
```

`connect(target, options)` follows the session pattern of the other protocols. It opens the RTSP connection, reads `GET /info`, pairs when the receiver pairs, runs `/auth-setup` for an MFi receiver, opens the control channel and sends ANNOUNCE and SETUP. The session it returns is ready. It ends once, with the `closed` event and its `signal`, when you call `close()` or when the RTSP connection drops.

| Member | Meaning |
| --- | --- |
| `stream(source, options?)` | Resolves once audio flows and returns a `RaopPlayback`. `volumeDb` is in dBFS. `metadata` shows title, artist, album, duration and artwork on the receiver. One stream runs at a time |
| `playback.ended` | Settles when the source ran out |
| `playback.stop()` | Stops the stream |
| `setVolumeDb(volumeDb)` | The volume in dBFS, -144 to 0 |
| `close()` | Stops the stream and closes every connection |
| `target`, `info`, `context`, `volumeDb` | About the receiver and the session |

`pctToDbfs(percentage)` converts a percentage to dBFS.

The RAOP target needs the `port` of the `_raop._tcp` service. `toTarget()` takes it from a discovery result. The encryption, metadata and audio properties come from its `txt`.

## What the receiver wants

`connect()` reads it from the TXT record and `/info`, never from the brand or the model:

| Step | Decided by |
| --- | --- |
| Pairing | The feature flags in `ft` (or `/info`): a receiver with bit 38, 43, 46 or 48 pairs. It gets pair-verify with `credentials`, or a transient pairing without, and the RTSP connection is then encrypted like the AirPlay control channel. Some receivers answer SETUP with 403 until they are paired |
| `/auth-setup` | Feature bit 26 (MFi authentication) without bit 51, after the pairing |
| Codec | The audio stream formats in `/info` when it lists any (`supportedFormats.audioStream`, `supportedAudioFormatsExtended.audioStream` or `supportedAudioFormats`, as for an AirPlay audio stream, without the fallback to the feature bits); otherwise `cn`: PCM (L16) when it lists 0 or is missing, ALAC when it lists only 1. ALAC goes as uncompressed ALAC frames of 352 samples, 16-bit stereo at 44100 Hz |
| Audio encryption | `et`: none when it lists 0 or is missing, RSA when it lists 1. RSA wraps a random AES-128 key with the AirTunes public key (RSA-OAEP, SHA-1) and encrypts each packet with AES-CBC. A receiver that only lists FairPlay (3, 5) or MFi-SAP (4) gets a `SetupError` |

A receiver with a password answers ANNOUNCE with a digest challenge, which the `password` option answers. When its nonce expires during a session, a request gets a 401 with a new nonce, and the request goes once more with that nonce.

## Options

`connect()` requires a `TimingServer` in `timing`, whose port goes into SETUP. The other options are optional:

| Option | Meaning |
| --- | --- |
| `context` | A `Context` for the logger and the client identity |
| `credentials` | `AccessoryCredentials` from a PIN pairing, for pair-verify with a receiver that pairs. Without them it pairs transiently |
| `metadata` | Title, artist and album to show while a stream has no metadata of its own. Defaults to `Streaming with Apple Protocols`, `Apple Protocols` and `AirPlay` |
| `password` | Answers a digest challenge on ANNOUNCE for a receiver with a password |
| `signal` | Aborts the handshake |

## Reading a TXT record

`getEncryptionTypes()`, `getMetadataTypes()` and `getAudioProperties()` read the properties of a receiver from its TXT record. See the [reference](/reference/airplay-raop).
