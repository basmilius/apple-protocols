# URLs and audio streams

`device.media` plays audio and video that do not come from an app on the device. It has two methods that work differently:

- `playUrl()` hands the device a URL. The device fetches and plays it. Your process only starts and watches playback.
- `streamAudio()` streams audio from your process to the device over RTP. Your process decodes the audio and sends every packet, as PCM or as ALAC, whichever the device takes.

Each runs on its own AirPlay connection, so remote control and now playing stay untouched. A new URL playback stops the previous one, and a new audio stream stops the previous stream.

## Playing a URL

```ts
const playback = await tv.media.playUrl('https://example.com/stream.m3u8', {position: 30});

await playback.ended;
```

`playUrl(url, options?)` resolves once playback started. A sleeping Apple TV wakes first, which takes about five seconds. `position` is the start position in seconds. `signal` cancels the setup or ends the playback.

Only devices that play URLs themselves can do this. `supports('playUrl')` tells you. On a HomePod, `playUrl()` throws `UnavailableError` with reason `unsupported` before it opens a connection. A device that refuses the URL rejects with a `PlaybackError`.

The playback it resolves can pause, resume and jump to a position in seconds:

```ts
const movie = await tv.media.playUrl('https://example.com/movie.mp4');

await movie.pause();
await movie.seek(600);
await movie.resume();
```

Each call resolves when the device accepted it. The position is in `device.nowPlaying.elapsed`. After a `seek()` during a pause, an Apple TV reports the new position there once playback resumes.

## Streaming audio

Install `@apple-protocols/audio-source` for ready sources, or write your own [`AudioSource`](#your-own-source).

```ts
import { UrlSource } from '@apple-protocols/audio-source';
import { HomePod } from '@apple-protocols/devices';

const pod = new HomePod({address: '192.168.1.30'});
await pod.connect();

const source = await UrlSource.fromUrl('https://example.com/song.mp3');
const playback = await pod.media.streamAudio(source, {volume: 0.4});

await playback.ended;
```

`streamAudio(source, options?)` resolves once the stream is set up. As with `playUrl()`, a sleeping Apple TV wakes first. `volume` is 0 to 1, like device volume, and becomes the stream volume in decibels (`20 * log10(volume)`, -144 for 0). Without it the stream starts at -20 dB. `signal` cancels the setup or ends the stream. `redundancy` (0 to 7, off by default) sends that many earlier packets again after each new one, for a network that drops packets in bursts; see [Redundancy](/protocols/airplay-media#redundancy).

The stream volume belongs to that stream. `device.volume` stays the volume of the device.

## Realtime or buffered

`streamAudio()` has two engines. You pick one with `mode`:

- `realtime`, the default, sends RTP packets over UDP at the pace of playback. The device holds a quarter of a second. It works with PTP and with NTP, and it suits live input and speech.
- `buffered` is experimental. It sends ALAC over TCP, seconds ahead of the play position, and the device starts it on the shared PTP clock. Because the device holds the audio, the stream can pause, resume and seek without a new connection.

```ts
import { FileSource } from '@apple-protocols/audio-source';

const source = await FileSource.fromPath('song.mp3');
const playback = await pod.media.streamAudio(source, {mode: 'buffered', volume: 0.4});

await playback.pause();
await playback.resume();
await playback.seek(30);
console.log(playback.position, playback.paused);

await playback.ended;
```

A buffered stream needs an AirPlay session on PTP and a device that advertises buffered audio and takes ALAC at 44100 Hz for it, 16 or 24 bits. Apple TVs and HomePods take 24 bits, a Sonos takes 16; 48000 Hz is not supported. Otherwise `streamAudio()` throws a `PlaybackError`, and a RAOP receiver throws `UnavailableError`. `seek()` needs a source with a `seek()` method. Every source of `@apple-protocols/audio-source` that holds its PCM in memory has one; `FfmpegSource` and `LiveSource` do not. Use realtime for a live source, a device on NTP, or a group stream.

`clientId` names the app the audio comes from, as a bundle identifier. A buffered stream sends it to the device as `clientID`; a realtime stream ignores it.

A Sonos Era 100, a HomePod mini and an Apple TV play the buffered engine.

### Commands from the device

Someone can pause a stream on the device itself, with a tap on a HomePod or by voice. The device passes that on and keeps playing what it gets, so your code decides what happens:

```ts
import type { BufferedPlayback, ReceiverCommand } from '@apple-protocols/devices';

let playback: BufferedPlayback | undefined;

const onCommand = async (command: ReceiverCommand): Promise<void> => {
    if (command.type === 'pause') {
        await playback?.pause();
    } else if (command.type === 'play') {
        await playback?.resume();
    }
};

playback = await pod.media.streamAudio(source, {
    mode: 'buffered',
    onCommand: command => void onCommand(command).catch(console.error)
});
```

A realtime stream cannot pause, so stop it instead. A `volume` command reports the device's own volume. A group stream has a `command` event with the device and the command. A RAOP receiver sends none.

## Other receivers

A `Receiver` streams audio to a destination such as a speaker, a TV or an AirPort Express. Each stream opens its own connection and closes it when the stream ends.

```ts
import { UrlSource } from '@apple-protocols/audio-source';
import { createDevice, discover, Receiver } from '@apple-protocols/devices';

const found = (await discover()).find(device => device.name.startsWith('Kitchen'));
const device = createDevice(found);

if (device instanceof Receiver) {
    const source = await UrlSource.fromUrl('https://example.com/song.mp3');
    const playback = await device.streamAudio(source, {volume: 0.4});

    await playback.ended;
}
```

- `transport` says how it streams: AirPlay when the host has that service, RAOP when it has only RAOP. The `transport` option overrides the choice.
- Over RAOP a stream without `volume` keeps the volume of the receiver. The `password` option answers a receiver that asks for one. A RAOP receiver that also speaks AirPlay 2 pairs first: with the `credentials` option, or transiently without.
- An AirPlay receiver that wants a PIN refuses the stream with a `CredentialsError`. `found.auth.pairing` says `pin` for such a receiver. Pair once with `Receiver.pair()` and pass the credentials, as with an Apple TV.

## Several devices at once

`streamAudioGroup()` plays one source on several devices in sync. Your process sends to every device itself, each over a connection of its own.

```ts
import { UrlSource } from '@apple-protocols/audio-source';
import { streamAudioGroup } from '@apple-protocols/devices';

const source = await UrlSource.fromUrl('https://example.com/song.mp3');
const playback = await streamAudioGroup(source, [tv, pod, kitchen], {volume: 0.4});

playback.on('memberEnded', (device, error) => console.warn('left the group', device.id, error));

await playback.add(office);
await playback.setVolume(pod, 0.3);
await playback.remove(tv);
await playback.ended;
```

- An `AppleDevice` must be connected and streams over its AirPlay session. A `Receiver` connects when it joins. A RAOP-only receiver cannot join and throws `UnavailableError`.
- Every member gets the same RTP timestamps, one anchor and one latency, so all of them play the same sample at the same moment. A group may mix receivers that follow PTP with receivers on NTP.
- A member that fails leaves alone; the others keep playing. The group ends when the source runs out, on `stop()`, or once the last member left.
- `add()` joins a device while the group plays, at the running position. A device in the group that starts a stream of its own leaves the group.

### Group stream or multiroom

[`device.multiroom`](./multiroom) asks an Apple TV or HomePod that plays something itself to send its output to other AirPlay devices. That device is then the sender. A group stream makes your process the sender to every receiver. Use:

- `device.multiroom` when the content plays on the Apple device itself, such as Music on the Apple TV or an app;
- a group stream when the content comes from your process: a file, speech, `UrlSource`, live input;
- a group stream when the group holds a receiver of another brand and the source is yours.

Never stream to a member of a stereo pair or home theater next to its leader. The leader feeds the others itself.

## MediaPlayback

Both methods resolve a `MediaPlayback`:

| Member | Meaning |
| --- | --- |
| `kind` | `url` or `audio` |
| `ended` | Settles when playback ended: the source ran out, the URL finished, `stop()` was called, or the AirPlay session of the device ended |
| `stop()` | Stops playback and closes its connection |

For a URL, `ended` starts watching the device on its first read. A consumer that never reads it sends nothing extra. `MediaPlayback` is an interface, so `instanceof` does not work on it. Check `kind` instead. `playUrl()` resolves a `UrlPlayback`, which adds `pause()`, `resume()` and `seek()`. A buffered stream resolves a `BufferedPlayback`, which adds `pause()`, `resume()`, `seek()`, `paused`, `position` and `canSeek`.

```ts
const playback = await tv.media.playUrl('https://example.com/movie.mp4');

setTimeout(() => playback.stop(), 60_000);

try {
    await playback.ended;
} catch (error) {
    console.warn('playback ended with an error', error);
}
```

## Audio sources

`@apple-protocols/audio-source` decodes to 44100 Hz, stereo, signed 16-bit big-endian PCM, the format every stream starts from. Every class name ends in `Source`.

| Source | Creates from |
| --- | --- |
| `UrlSource.fromUrl(url, options?)` | A URL; detects MP3, OGG Vorbis, FLAC, WAV and QOA |
| `FileSource.fromPath(path)` | A file; MP3, OGG and WAV, raw PCM otherwise |
| `Mp3Source`, `OggSource`, `WavSource` | `fromBuffer(data)` or `fromUrl(url, options?)` |
| `Mp3StreamSource` | `fromBuffer(data)` or `fromUrl(url, options?)`; MP3 that decodes while it streams |
| `new PcmSource(pcm, {sampleRate?})` | Raw signed 16-bit big-endian stereo PCM, resampled to 44100 Hz when needed |
| `new FfmpegSource({path, duration})` | Anything `ffmpeg` reads; decodes while it streams. Needs `ffmpeg` on the `PATH` |
| `new LiveSource({bufferDuration?})` | PCM you `write()` while the stream runs, such as a microphone or a mixer |
| `new SineWaveSource({duration, frequency?})` | A test tone, 440 Hz by default |

Every `fromUrl()` takes the download limits of `FetchOptions`: `signal`, `maxBytes` (64 MiB by default) and `timeoutMs` (30 seconds by default). `UrlSource` also takes `format: 'pcm'` for raw PCM.

The decoded sources load the whole file into memory before streaming starts: 10 MB of PCM per minute of audio, and several times that while the decoder runs. Use `Mp3StreamSource`, `FfmpegSource` or `LiveSource` for long or endless audio, and wherever memory is limited, such as a Homey app. `Mp3StreamSource` keeps only the compressed file in memory and decodes it in small pieces on the calling thread while the stream runs. The other decoders run in a worker thread. When the worker file (`decode-worker.mjs`) cannot load, it runs on the calling thread instead.

### Live input

```ts
import { LiveSource } from '@apple-protocols/audio-source';

const live = new LiveSource({bufferDuration: 2});
const playback = await pod.media.streamAudio(live, {volume: 0.3});

declare function onPcm(listener: (chunk: Buffer) => void): void;

onPcm(chunk => live.write(chunk));

// Later: no more data.
live.end();
await playback.ended;
```

`LiveSource` is a ring buffer that holds `bufferDuration` seconds (2 by default). When you write faster than the stream reads, it drops the oldest data.

### Your own source

An `AudioSource` produces interleaved 44100 Hz stereo PCM, signed 16-bit big-endian, in complete frames:

```ts
import type { AudioSource } from '@apple-protocols/devices';

class Silence implements AudioSource {
    readonly duration = 5;

    #frames = 0;

    async start(): Promise<void> {}

    async stop(): Promise<void> {}

    async reset(): Promise<void> {
        this.#frames = 0;
    }

    async readFrames(count: number): Promise<Buffer | null> {
        if (this.#frames >= 44100 * this.duration) {
            return null;
        }

        this.#frames += count;

        return Buffer.alloc(count * 4);
    }
}
```

`readFrames()` returns null when the source ran out. The stream calls `start()` once and `stop()` when it ends, fails or is cancelled.
