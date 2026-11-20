# @apple-protocols/devices

Control an Apple TV or a HomePod from Node.js. A device keeps itself connected over AirPlay and Companion Link, retries after a drop, and reports one `status` event. Remote keys, now playing, volume, playback, the playback queue, multiroom, apps, power, text input, a virtual gamepad, URL playback and audio streaming are capabilities on the device. `streamAudioGroup()` plays one source on several devices in sync. An audio stream with `mode: 'buffered'` (experimental) can pause, resume and seek. This package exports every error class.

Part of [Apple Protocols](https://apple-protocols.dev).

## Install

```sh
npm install @apple-protocols/devices@next
```

Requires Node.js 18.17 or later (20.3 or later on the 20 line).

## Example

```ts
import { AppleTV, Credentials, discover } from '@apple-protocols/devices';

const [found] = await discover();
const tv = new AppleTV(found.target, {
    credentials: Credentials.parse(process.env.APPLE_TV_CREDENTIALS)
});

tv.on('status', status => console.log(status.state));
tv.nowPlaying.on('change', item => console.log(item?.title));

await tv.connect();
await tv.remote.press('select');
await tv.volume.set(0.3);
await tv.disconnect();
```

`AppleTV.pair()`, `Mac.pair()` and `HomeView.pair()` use the receiver's AirPlay PIN prompt. Store the returned credentials for the next connection. `Mac` and `HomeView` maintain an AirPlay session and reconnect after a drop. `HomeView` also opens the Media Remote tunnel. Use `Receiver` for audio destinations that open a connection per stream, including RAOP-only receivers.

Use `lookupDeviceModel()` with a model identifier such as `Mac16,5` or a board code such as `J616cAP`. `getDeviceModelName()` returns a display name and `getDeviceFamily()` identifies the hardware family, including `DeviceFamily.Mac` and `DeviceFamily.HomeView`.

## License

MIT
