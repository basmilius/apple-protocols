# URLs and audio streams

`AirPlaySession.playUrl()` and `AirPlaySession.streamAudio()` each open their own connection to the receiver, because the receiver keeps them apart from remote control. Both end with the session they came from.

Both return a playback with the same shape for waiting: `ended: Promise<void>`.

## URL playback

```ts
import { connect } from '@apple-protocols/airplay';

const session = await connect({address: '192.168.1.20'});

if (session.supportsUrlPlayback) {
    const playback = await session.playUrl('https://example.com/movie.mp4', {position: 0});

    console.log(await playback.getPlaybackInfo());
    await playback.ended;
}
```

`playUrl(url, options?)` resolves a `UrlPlayback` once playback started. It goes through the play queue when the receiver has one, and through `POST /play` otherwise. It throws `PlaybackError` when the receiver cannot play URLs or refuses this one.

| Member | Meaning |
| --- | --- |
| `getPlaybackInfo()` | `duration`, `position`, `rate`, `readyToPlay`, `error` and, in a play queue session, `state`. Empty when nothing plays, null when the receiver did not answer |
| `ended` | Resolves when playback ends, then closes the connection. Rejects with `PlaybackError` when the receiver reports an error |
| `stop()` | Stops playback and closes the connection |
| `signal` | Aborts when the connection closes |

`ended` is lazy. The first read starts to follow the play queue, or on a receiver without one, to poll `/playback-info`. A consumer that never reads it sends no polls.

A HomePod advertises no video feature and has `supportsUrlPlayback` false. Stream the audio to it instead.

## Audio streams

```ts
import { connect, TimingServer } from '@apple-protocols/airplay';
import { SineWaveSource } from '@apple-protocols/audio-source';

const timing = new TimingServer();
await timing.listen();

const session = await connect({address: '192.168.1.30'}, {timing});
const playback = await session.streamAudio(new SineWaveSource({duration: 5}), {volumeDb: -25});

await playback.ended;
await session.close();
timing.close();
```

`streamAudio(source, options?)` resolves an `AudioPlayback` once the stream is set up. It streams encrypted RTP over UDP with RTCP sync and retransmission of lost packets. The stream stops the source in every case.

| Option | Meaning |
| --- | --- |
| `volumeDb` | Stream volume, -144 (silent) to 0. A fresh audio session starts silent, so -20 when omitted |
| `ptpMaster` | Experimental. A `PtpMaster` for receivers that support PTP; production streams leave this out |
| `signal` | Cancels the setup or ends the stream |

| Member | Meaning |
| --- | --- |
| `ended` | Resolves once the source ran out and TEARDOWN went out. Rejects when the stream failed or was stopped halfway |
| `stats` | `AudioStreamStats`: packets sent, retransmit requests and their outcome, loss rate, bytes sent |
| `stop()` | Stops the source and closes the connection, without TEARDOWN |
| `signal` | Aborts when the connection closes |

## Timing

A receiver synchronizes its clock with the sender while it plays audio. `TimingServer` answers its NTP requests on a UDP port. `listen()` binds it, and `port` holds the number. Pass it as the `timing` option of `connect()` and the session announces it in every SETUP. One server can serve every session in a process. `new TimingServer({logger})` sends the errors of its socket to a `Logger`.

NTP timestamps use the wall clock, so a server restart does not shift them.

`PtpMaster` is an IEEE 1588 clock for receivers that advertise PTP support. It is experimental. With a `PtpMaster`, the session SETUP carries `timingProtocol: PTP`, a `timingPeerInfo` with the session UUID as its ID, the same peer in `timingPeerList`, and `asyncPTPClockConfig`. It sends no `timingPort`. After RECORD the session sends `SETPEERS` with the addresses of the interface it connects from. Without that list a Sonos sends no PTP messages to the sender.

The clock starts as grandmaster and announces the clock a Mac announces (priority1 250). A receiver with a better clock wins the best master selection, as a Sonos with priority1 248 does. The clock then stops its Sync and Announce messages and sends a DelayReq every 125 ms. From the receiver's Sync, FollowUp and DelayResp it measures the offset to the receiver's clock. Every Sync and every DelayResp adds a sample. The sample with the shortest path delay of the last two seconds sets the offset, and a sample with a negative delay does not count. The audio stream waits for twelve samples before it starts, at most 5 seconds. Its RTCP time announce then has type 0xD7 (28 bytes): the RTP timestamps of the NTP form, the time in nanoseconds on the grandmaster's clock, and the grandmaster's clock identity. The receiver plays the first of those RTP timestamps at that time.

Receivers fill a DelayResp in two ways. A Sonos follows IEEE 1588, so the time it received the DelayReq is the receive timestamp minus the correction field. A HomePod puts the precise origin of its last Sync in the receive timestamp and the time since that Sync in the correction field, so the two add up. The clock switches to the second form as soon as a receive timestamp equals the origin of a Sync it got. A HomePod also answers a DelayReq that arrives before its first Sync with a receive timestamp of zero. The clock skips that answer.

## Audio format

The constants `AUDIO_SAMPLE_RATE` (44100), `AUDIO_CHANNELS` (2) and `AUDIO_BYTES_PER_CHANNEL` (2) describe the PCM an `AudioSource` delivers.

The stream sends that PCM as it is when the receiver takes it. Some receivers only take compressed formats, so the stream wraps each packet of 352 frames in an uncompressed ALAC frame instead. The audio stays bit for bit the same. `streamAudio()` picks the format from the receiver's `GET /info`:

1. `supportedAudioFormatsExtended.audioStream`, a list of format indices, when the receiver sends it.
2. Otherwise the mask in `supportedAudioFormats`.
3. Without either field, PCM.

From what the receiver lists, PCM at 44100 Hz, 16-bit stereo comes first and ALAC at the same rate second. A receiver that lists formats but neither of these two gets no SETUP. `streamAudio()` throws a `PlaybackError` that names the formats the receiver takes. The log shows the choice once per stream, as `[audio] Streaming PCM 44100/16/2` or `[audio] Streaming ALAC 44100/16/2`.
