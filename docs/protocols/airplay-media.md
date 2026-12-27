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
| `pause()`, `resume()` | Set the rate to 0 and 1 |
| `seek(seconds)` | Jumps to a position. Resolves when the receiver accepted it, before it plays there |
| `stop()` | Stops playback and closes the connection |
| `signal` | Aborts when the connection closes |

`ended` is lazy. The first read starts to follow the play queue, or on a receiver without one, to poll `/playback-info`. A consumer that never reads it sends no polls.

A HomePod advertises no video feature and has `supportsUrlPlayback` false. Stream the audio to it instead.

## Audio streams

```ts
import { connect, PtpNode, TimingServer } from '@apple-protocols/airplay';
import { SineWaveSource } from '@apple-protocols/audio-source';

const ptp = new PtpNode();
const timing = new TimingServer();

await timing.listen();

const session = await connect({address: '192.168.1.30'}, {ptp, timing});
const playback = await session.streamAudio(new SineWaveSource({duration: 5}), {volumeDb: -25});

await playback.ended;
await session.close();
ptp.close();
timing.close();
```

`streamAudio(source, options?)` resolves an `AudioPlayback` once the stream is set up. It streams encrypted RTP over UDP with RTCP sync and retransmission of lost packets. The stream stops the source in every case. A session without timing (`timingProtocol` is `none`) refuses with a `SetupError` before it opens a connection.

| Option | Meaning |
| --- | --- |
| `volumeDb` | Stream volume, -144 (silent) to 0. A fresh audio session starts silent, so -20 when omitted |
| `redundancy` | Earlier packets sent again after each new packet, 0 to 7; 0 when omitted. See [Redundancy](#redundancy) |
| `mode` | `realtime` (default) or `buffered`. See [Buffered audio streams](#buffered-audio-streams) |
| `clientId` | Bundle identifier of the app the audio comes from, such as `com.apple.Music`. A buffered stream names it as `clientID` in its SETUP; a realtime stream ignores it |
| `signal` | Cancels the setup or ends the stream |

| Member | Meaning |
| --- | --- |
| `ended` | Resolves once the source ran out and TEARDOWN went out. Rejects when the stream failed or was stopped halfway |
| `stats` | `AudioStreamStats`: packets sent, retransmit requests and their outcome, loss rate, bytes sent |
| `stop()` | Stops the source and closes the connection, without TEARDOWN |
| `signal` | Aborts when the connection closes |

## Buffered audio streams

`streamAudio(source, {mode: 'buffered'})` is experimental. It resolves a `BufferedAudioPlayback` with `pause()`, `resume()`, `seek()`, `paused` and `position`. The stream is type 103. Its audio goes over a TCP connection of its own, seconds ahead of the play position, and the receiver starts it on its PTP clock. It needs a session on PTP and a receiver that advertises `SupportsBufferedAudio` (bit 40). The framing follows a capture of the Music app on a Mac playing to a Sonos Era 100. A Sonos Era 100 plays our stream; Apple receivers are not confirmed yet.

### Requests

| Step | Request | Body | Answer |
| --- | --- | --- | --- |
| 1 | Session `SETUP`, `RECORD`, `SETPEERS`, `SET_PARAMETER volume` | As for a realtime stream, with PTP timing | |
| 2 | Stream `SETUP` | `type: 103`, `ct: 2` (ALAC), `audioFormat` and `audioFormatIndex` of the chosen format (`0x40000` and 18 for 16 bits, `0x80000` and 19 for 24 bits), `spf: 352`, `shk` (32 random bytes), `streamConnectionID`, `streamConnections.streamConnectionTypeAPAP.streamConnectionKeyUseStreamEncryptionKey: true`, `supportsDynamicStreamID: true`, `audioMode: default`, `isMedia: true`, and `clientID` when the `clientId` option names an app. No `sr`, `controlPort` or latency | `streamID`, `audioBufferSize` and the port in `streamConnections.streamConnectionTypeAPAP.streamConnectionKeyPort` |
| 3 | `SETMAGICCOOKIE` | `magicCookie` (the 24-byte ALACSpecificConfig: 352 frames, 16 or 24 bits, 40/10/14, 2 channels, 255, maximum frame bytes and average bit rate 0, 44100 Hz) and a random `magicCookieID` | |
| 4 | `POST /audioMode` | `{audioMode: default}` | |
| 5 | TCP connect to the port of step 2, then a second of audio | | |
| 6 | `SETRATE` | `{rate: 1, mediaTimeValue, mediaTimeScale: 44100}` | `mediaTimeValue`/`mediaTimeScale`, `networkTimeSecs`, `networkTimeFrac`, `networkTimeTimelineID`, `networkTimeFlags`, `status: 0` |
| 7 | `SETRATEANCHORTIME` | `{rate: 0}` to pause | |
| 8 | `FLUSHBUFFERED` | `flushUntilSeq`, `flushUntilMediaTimeValue`, `flushUntilMediaTimeScale` to seek | |
| 9 | `TEARDOWN` | `{streams: [{streamID, type: 103}]}`, then the session `TEARDOWN` | |

`streamID` goes back as the receiver sent it. An Apple receiver sends a 64-bit id, often negative as a signed 8-byte integer; `Plist.parse` reads it as a `bigint` and `Plist.serialize` writes it as the same signed 8 bytes. `mediaTimeValue` is a whole number, also after a pause.

With one receiver the receiver picks the anchor: `SETRATE` names the media time to start from, and the answer names the network time it renders that media time at. A sender lets the receiver pick when the receiver sets feature bit 68 and is not part of a cluster; every Apple TV, HomePod mini, Sonos Era 100 and LG TV we saw sets it. `networkTimeTimelineID` is the clock identity of the grandmaster, and `networkTimeSecs` with `networkTimeFrac` (a 64-bit fraction) is a time on that clock. The stream waits until its `PtpNode` follows the receiver's clock before it sends `SETRATE`, and follows that clock to know the play position. When the answer names another clock, the stream counts from the moment of the answer and logs both clock identities. Resuming sends `SETRATE` again from the held media time. A seek pauses, drops everything sent so far with `FLUSHBUFFERED` up to the next sequence number and media time, reads the source from the new position under that number and time, and sends `SETRATE` again when the stream was playing. The receiver discards a packet with a lower sequence number than `flushUntilSeq`.

### The audio connection

The sender writes frames. The receiver writes nothing back and only acknowledges at the TCP level. A frame holds:

| Bytes | Field |
| --- | --- |
| 4 | Length of the whole frame, these 4 bytes included, big-endian |
| 8 | Media time value, signed 64-bit big-endian |
| 4 | Media timescale, 44100 |
| 3 | Sequence number, 24-bit big-endian, one more per frame |
| n | Encrypted: the extension list and the audio packet |
| 16 | Poly1305 tag |
| 8 | Nonce counter, 64-bit little-endian, from 0, one more per frame |

An extension is a varint type, a varint length and the value. Type 0 closes the list and has no length, so an empty list is one zero byte. Type 2 holds the audio format as the index of its `audioFormat` bit: `02 01 12 00` for 16-bit ALAC, `02 01 13 00` for 24-bit ALAC. An Apple receiver reads the format of a frame from this extension alone. The stream sends it with every frame.

The cipher is ChaCha20-Poly1305 with `shk` as the key. The 12-byte nonce is four zero bytes and the counter, as for realtime RTP. The 12 bytes of media time are the additional data; the sequence number is not, so a sender can renumber a frame without encrypting it again. The media time of the next frame is that of the previous one plus its frames: 352 for our ALAC packets, 1024 for the AAC the Mac sends.

The Mac sent the audio far ahead of real time: about nine seconds of music in the first second, then four seconds per second for as long as the receiver's TCP window allowed, in TCP segments of 1428 bytes. Its media times were values below 2^32. After a seek or a new track the media time jumped and the sequence number skipped ahead. A frame without audio (44 bytes, only the empty extension list) came right before one of those jumps. `BufferedAudioPlayback` keeps eight seconds ahead of the play position and lets TCP pace the rest.

## Timing

AirPlay 2 times audio with PTP (IEEE 1588) by default and with NTP as the fallback. `connect()` takes both: a `PtpNode` as `ptp` and a `TimingServer` as `timing`. After `/info` the session picks one, and `session.timingProtocol` tells which:

| `timingProtocol` | When |
| --- | --- |
| `ptp` | `ptp` is set, the node holds UDP 319 and 320 (the session tries to bind them when it does not yet), and the receiver advertises `SupportsPTP` |
| `ntp` | PTP cannot serve the receiver and `timing` is set |
| `none` | Neither is set. The session can control the receiver but cannot stream audio |

When `ptp` is set, PTP cannot serve the receiver and there is no `timing`, `connect()` throws a `SetupError` before any SETUP.

`PtpNode` is the PTP node of a process: it owns the sockets on UDP 319 and 320 and keeps a clock (a `PtpPeer`) per receiver, because every receiver is a clock of its own. Receivers send PTP to those two ports only, so the node has no fallback port. One process per host can hold them, and binding them needs a privilege that not every platform grants to an app. In both cases `listen()` throws and the sessions run on NTP. Pass one node as the `ptp` option of every `connect()`.

### PTP

Every session SETUP, also the one for remote control and those of the connections for audio and URL playback, carries `timingProtocol: PTP`, a `timingPeerInfo`, the same peer in `timingPeerList`, and `asyncPTPClockConfig`. It sends no `timingPort`. The peer info has an `ID` that stays the same for every session of a node, as a Mac and an iPhone keep theirs across connections. After RECORD every session sends `SETPEERS` with the addresses of the interface it connects from. Without that list a Sonos sends no PTP messages to the sender.

The first session to a receiver adds it as a peer of the node, and the peer goes away when the last session to that address closes. Two sessions to one receiver, such as remote control and an audio stream, share its clock. The node routes incoming PTP messages to a peer by their sender address. `peer(address)` and `peers` report the role, the grandmaster, the measured delay and the number of samples per receiver. `new PtpNode({logger})` sends its logs to a `Logger`.

Toward each receiver the clock starts as grandmaster and announces the clock a Mac announces (priority1 250). A receiver with a better clock wins the best master selection, as a Sonos with priority1 248 does. The clock then stops its Sync and Announce messages and sends a DelayReq every 125 ms. From the receiver's Sync, FollowUp and DelayResp it measures the offset to the receiver's clock. Every Sync and every DelayResp adds a sample. The sample with the shortest path delay of the last two seconds sets the offset, and a sample with a negative delay does not count. The audio stream waits for twelve samples before it starts, at most 5 seconds. Its RTCP time announce then has type 0xD7 (28 bytes): the RTP timestamp to play, the time in nanoseconds on the grandmaster's clock, the RTP timestamp of the head and the grandmaster's clock identity. The receiver plays the first RTP timestamp at that time. The wait for twelve samples holds for an audio stream only; `connect()` and remote control do not wait for the clock.

Receivers fill a DelayResp in two ways. A Sonos follows IEEE 1588, so the time it received the DelayReq is the receive timestamp minus the correction field. A HomePod puts the precise origin of its last Sync in the receive timestamp and the time since that Sync in the correction field, so the two add up. The clock switches to the second form as soon as a receive timestamp equals the origin of a Sync it got. A HomePod also answers a DelayReq that arrives before its first Sync with a receive timestamp of zero. The clock skips that answer.

### NTP

With NTP every session SETUP carries `timingProtocol: NTP` and the `timingPort` of the `TimingServer`, which answers the receiver's NTP requests on that UDP port. There is no `SETPEERS`. The audio stream starts right away and sends RTCP time announces of type 0xD4 (20 bytes): the RTP timestamp to play, the NTP time of the head and the RTP timestamp of the head. NTP timestamps use the wall clock, so a server restart does not shift them. RAOP (AirPlay 1) has no PTP and always uses NTP: the `timing` option of RAOP `connect()` takes a `TimingServer` too.

## Audio format

The constants `AUDIO_SAMPLE_RATE` (44100), `AUDIO_CHANNELS` (2) and `AUDIO_BYTES_PER_CHANNEL` (2) describe the PCM an `AudioSource` delivers.

The stream sends that PCM as it is when the receiver takes it. Some receivers only take compressed formats, so the stream wraps each packet of 352 frames in an uncompressed ALAC frame instead. The audio stays bit for bit the same. `streamAudio()` picks the format for the realtime stream (type 96) from the receiver's `GET /info` and features. The first source that names a format decides:

1. `supportedFormats.audioStream`, a mask of `audioFormat` bits. Apple receivers send it, with one entry per stream type (`audioStream`, `bufferStream`, `screenStream`, `lowLatencyAudioStream`). This is the field a sender reads for a realtime stream.
2. `supportedAudioFormatsExtended.audioStream`, a list of bit indices. A Sonos and an LG TV send this instead of `supportedFormats`. Apple receivers list only `bufferStream` there.
3. The older mask in `supportedAudioFormats`.
4. The feature bits 18 to 21 (`AudioFormats0` to `AudioFormats3`): PCM, ALAC, AAC-LC and AAC-ELD, all at 44100 Hz stereo. A sender fills in a missing `supportedFormats` this way.
5. Without any of these, PCM.

From what the receiver lists, PCM at 44100 Hz, 16-bit stereo comes first and ALAC at the same rate second. A native sender puts ALAC first; both are lossless here, and PCM costs no encoding. Apple TVs, HomePods and a Mac list PCM, ALAC, AAC-LC and AAC-ELD for `audioStream` and get PCM; a Sonos Era 100 lists ALAC and AAC-LC and gets ALAC. A receiver that lists formats but neither of these two gets no SETUP. `streamAudio()` throws a `PlaybackError` that names the formats the receiver takes. The log shows the choice once per stream, as `[audio] Streaming PCM 44100/16/2` or `[audio] Streaming ALAC 44100/16/2`.

A buffered stream reads the same sources for `bufferStream` instead of `audioStream` and always sends ALAC at 44100 Hz: 16 bits when the receiver lists it (index 18), otherwise 24 bits (index 19). A Sonos Era 100 and an LG TV list ALAC 16-bit and AAC-LC there (`[18, 22]`, the LG also 23), no PCM, and get 16 bits. Apple TVs and HomePods list ALAC only at 24 bits (19 and 21, besides AAC-LC, AAC-ELD and multichannel formats) and get 24 bits. At 24 bits each 16-bit sample goes in shifted left by 8, so the audio stays the same; the magic cookie carries the bit depth, not the frame. A receiver that lists buffered formats without ALAC at 44100 Hz gets no SETUP, also when it lists ALAC at 48000 Hz (a Mac lists only 21, 22 and 23): there is no resampler and no AAC encoder, so use a realtime stream for it.

## Redundancy

A lost audio packet normally comes back through a retransmission: the receiver sends a NACK on the control port and the stream answers from its backlog of the last 1000 packets. With `redundancy` set to N, the stream also sends each new packet's N predecessors again right after it, as the same datagrams, so every packet reaches the receiver N + 1 times over N + 1 packet intervals. The stream SETUP then carries `redundantAudio: N`, and the receiver stops sending NACKs. The cost is N + 1 times the bandwidth (about 1.4 Mbit/s per copy). It works the same way in a group stream, where every member gets the group's `redundancy`.

The packets keep payload type 96. RFC 2198 (payload type 97, with a 4-byte header per earlier block before the encrypted audio) exists for receivers with feature bit 61, `SupportsRFC2198Redundancy`, but its block length field is 10 bits. A packet of 352 frames is 1408 bytes in PCM and 1412 in ALAC, so an earlier block never fits; a sender then falls back to sending whole packets again. Feature bit 11, `AudioRedundant`, plays no part in the choice.

Redundancy belongs to the realtime stream. A buffered stream runs over TCP, which resends lost data itself, and ignores `redundancy`.
