# Discovery

```ts
import { Discovery, mdnsMulticast, mdnsUnicast } from '@apple-protocols/core/discovery';
```

`@apple-protocols/core/discovery` has its own DNS encoder and decoder, with no dependencies. It sends DNS-SD queries over multicast or unicast from a socket per network interface.

## The Discovery class

A `Discovery` searches for one service type.

```ts
import { Discovery } from '@apple-protocols/core/discovery';

const airplay = new Discovery('_airplay._tcp.local');

const all = await airplay.find();
const one = await airplay.findUntil('Living-Room.local');
const byAddress = await airplay.findByAddress('192.168.1.20');

console.log(all.length, one.address, byAddress?.service.port);
```

| Method | Meaning |
| --- | --- |
| `find(useCache = true)` | One multicast scan; a scan less than 30 seconds old is reused |
| `findUntil(id, tries = 10, timeout = 1000)` | Scans without cache until the id shows up, waiting `timeout` ms between tries; throws `DiscoveryError` after the last try |
| `findByAddress(address, timeout = 4, wakePorts = [])` | A unicast query to one address; null when it does not answer |
| `Discovery.findServices(services, useCache = true)` | One multicast scan for several service types, as a map |
| `Discovery.clearCache()` | Forgets every cached scan |
| `Discovery.wake(address, ports)` | Knocks on each port to wake a sleeping device |

A `DiscoveryResult` has the `id`, `address`, `addresses`, `txt` record, `fqdn` and the `service` port, protocol and type. The model identifier is in the TXT record, as `txt.model` or `txt.am`.

`addresses` holds every A and AAAA record of the host: IPv4 first, then routable IPv6, then link-local IPv6. A link-local address carries the zone of the interface the answer came in on (`fe80::1c2:3ff:fe04:506%en0`), and without a known interface it is left out. `address` is the first entry, so it stays IPv4 for a host that has an IPv4 address. A host with only IPv6 addresses shows up with an IPv6 `address`. Besides the IPv4 sockets, a multicast scan queries `ff02::fb` from one socket per IPv6 interface.

`DiscoverOptions` (`{useCache?: boolean}`) lives here once. The `discover()` of every protocol package and of `@apple-protocols/devices` takes it.

The service constants live in the protocol packages: `AIRPLAY_SERVICE` in `@apple-protocols/airplay`, `RAOP_SERVICE` in `@apple-protocols/airplay/raop` and `COMPANION_LINK_SERVICE` in `@apple-protocols/companion-link`. Each package also has a `discover()` of its own.

## Raw queries

`mdnsMulticast(services, timeout = 4)` and `mdnsUnicast(hosts, services, timeout = 4, wakePorts = [])` return `MdnsService` records with `name`, `type`, `address`, `addresses`, `port` and `properties`. A unicast query to an IPv6 host goes out over an IPv6 socket. Timeouts are in seconds.

```ts
import { mdnsUnicast } from '@apple-protocols/core/discovery';

const services = await mdnsUnicast(['192.168.1.20'], ['_airplay._tcp.local', '_companion-link._tcp.local'], 5, [7000]);

for (const service of services) {
    console.log(service.type, service.port);
}
```

## Advertising

`MdnsResponder` advertises one service with periodic multicasts and answers queries for its type. It does not fully parse DNS questions, so keep it to quiet test networks.

```ts
import { MdnsResponder } from '@apple-protocols/core/discovery';
import { Context } from '@apple-protocols/core/transport';

const responder = new MdnsResponder(new Context('test').logger, {
    instance: 'Test Receiver',
    type: '_airplay._tcp.local',
    host: 'test-receiver.local',
    port: 7000,
    txt: {model: 'AppleTV14,1'}
});

responder.start();
```
