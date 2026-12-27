# Discovering devices

```ts
import { createDevice, discover } from '@apple-protocols/devices';
```

## Scanning

`discover()` sends one multicast DNS-SD query for `_airplay._tcp`, `_companion-link._tcp` and `_raop._tcp` and listens for about four seconds. It merges the answers of one host by address into a `DiscoveredDevice`.

```ts
import { discover } from '@apple-protocols/devices';

const found = await discover();

for (const device of found) {
    console.log(device.id, device.name, device.address, device.modelName, device.mac);
    console.log('companion link:', !!device.services.companionLink);
}
```

A scan less than 30 seconds old is reused. Pass `{useCache: false}` to force a new one. Two scans that run at the same time share one query.

```ts
import { discover } from '@apple-protocols/devices';

const fresh = await discover({useCache: false});
```

## What a result holds

| Field | Meaning |
| --- | --- |
| `id` | The service instance name with spaces as dashes, plus `.local`, such as `Living-Room.local` |
| `name` | The name to show; today the same value as `id` |
| `address` | The address that answered |
| `model`, `modelName`, `family` | The `DeviceModel`, the raw model identifier (`AppleTV14,1`) and the `DeviceFamily`. Discovery reads `model` or `am` from service records and also accepts `rpMd` from Companion Link |
| `mac` | The `deviceid` from the TXT record as `AA:BB:CC:DD:EE:FF`, or null |
| `auth` | How the AirPlay service wants a client to authenticate, from its status flags: `pairing` is `transient` or `pin`. Absent without an AirPlay service |
| `isReceiving` | Whether an AirPlay sender streamed to the device or played a URL on it at the time of the scan, also while paused. An Apple TV and a HomePod announce it; a Sonos never does, so `false` does not prove that a device is free |
| `target` | A `DeviceTarget` to construct an `AppleTV` or a `HomePod` with |
| `services` | The `airplay`, `companionLink` and `raop` records (name, port, TXT), each when present |

## Creating a device

`createDevice()` returns an `AppleTV` or `HomePod` for those families. It returns a `Mac` or `HomeView` when a device of either family advertises AirPlay. It takes the same options as the `AppleTV` constructor.

Other results get a `Receiver`, which streams over AirPlay when the host has that service and over RAOP when it has only RAOP. See [URLs and audio streams](/guide/media#other-receivers).

```ts
import { AppleTV, createDevice, Credentials, discover } from '@apple-protocols/devices';

const [first] = await discover();
const device = createDevice(first, {credentials: Credentials.parse(await load())});

if (device instanceof AppleTV) {
    await device.connect();
}
```

You can also pass `first.target` to a constructor. The target carries the address, the AirPlay port, the TXT record and the id, so the first connect skips the lookup.

## Without discovery

A device built from only an address works. Before the first connect, and before every retry, it asks that address for its services with a unicast DNS-SD query. See [Connection and recovery](/guide/connection#finding-the-device-again).

```ts
import { HomePod } from '@apple-protocols/devices';

const pod = new HomePod({address: '192.168.1.30'});
```

## Device models

`lookupDeviceModel()` maps a model identifier (`AppleTV6,2`) or a board code (`J305AP`) to a `DeviceModel`, ignoring case and surrounding whitespace. `getDeviceModelName()` gives a display name and `getDeviceFamily()` gives the hardware family. Mac product lines such as MacBook Pro, iMac and Mac mini share `DeviceFamily.Mac`. Both mounting variants of Apple HomeView share `DeviceFamily.HomeView`.

```ts
import { DeviceFamily, getDeviceFamily, getDeviceModelName, lookupDeviceModel } from '@apple-protocols/devices';

const model = lookupDeviceModel('Mac16,5');

console.log(getDeviceModelName(model), getDeviceFamily(model) === DeviceFamily.Mac);
```

Unknown identifiers and board codes shared by distinct identifiers resolve to `DeviceModel.Unknown`. When multiple revisions share a model identifier, the display name covers those revisions. Discovery can still infer the Apple TV, HomePod or Mac family from an unrecognized product identifier. Use `found.auth` to read the advertised pairing requirement.
