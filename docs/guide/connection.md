# Connection and recovery

A device keeps itself connected. Call `connect()` once and `disconnect()` when you are done. The device handles everything in between, and the `status` event reports it.

## connect()

`connect()` starts the AirPlay link. On an Apple TV with credentials, Companion Link starts as soon as the first AirPlay attempt settled, so AirPlay always connects first.

The promise:

- resolves the first time the device is `connected` or `degraded`;
- on an Apple TV, waits for the first Companion Link attempt, so it resolves `connected` right away when Companion Link works;
- rejects when the first attempt and the quick retries all failed. The device keeps trying on the slow schedule after that;
- rejects when `disconnect()` comes first.

A call while connected resolves at once. A call while `offline` runs the next scheduled attempt now. Two calls at the same time share one promise.

```ts
try {
    await tv.connect();
} catch (error) {
    // Still trying in the background; tv.status says when.
    console.warn('not reachable yet', error);
}
```

## The status event

`status` fires on every change of any field of the `Status`, and never for an equal one.

```ts
tv.on('status', status => {
    console.log(status.state, status.reason, status.error?.message);
    console.log('airplay', status.airplay.state, status.airplay.attempt, status.airplay.nextAttemptAt);
    console.log('companion link', status.companionLink?.state);
});
```

| Field | Meaning |
| --- | --- |
| `state` | The `DeviceState`, see below |
| `reason` | Why it changed: `requested`, `established`, `remote`, `timeout`, `error`, `failed` or `scheduled` |
| `error` | The error behind the change; null for `requested` and `established` |
| `airplay` | The `ProtocolStatus` of AirPlay |
| `companionLink` | The `ProtocolStatus` of Companion Link; Apple TV only |

`tv.status` returns the current value without waiting for an event.

### Device states

| State | When |
| --- | --- |
| `disconnected` | Before `connect()` and after `disconnect()` |
| `connecting` | The first attempt runs. On an Apple TV this lasts until the first Companion Link attempt finished, so you see no `degraded` before `connected` |
| `connected` | Every protocol of the device works |
| `degraded` | Apple TV only: AirPlay works, Companion Link does not (yet) |
| `recovering` | AirPlay dropped or failed and retries in the quick phase |
| `offline` | AirPlay retries in the slow or rare phase |

AirPlay decides the state. Companion Link only splits `connected` from `degraded`. A HomePod never reports `degraded`.

### Reasons

| Reason | Meaning |
| --- | --- |
| `requested` | `connect()` or `disconnect()` |
| `established` | A protocol connected |
| `remote` | The device closed a session |
| `timeout` | The AirPlay keepalive went unanswered for 30 seconds |
| `error` | A socket or frame broke |
| `failed` | A connect attempt failed; see `error` |
| `scheduled` | A retry was scheduled or started |

### Protocol status

| Field | Meaning |
| --- | --- |
| `state` | `off`, `connecting`, `connected` or `waiting` |
| `attempt` | The number of the retry that is scheduled or running since the protocol was last connected; 0 for the first connect |
| `phase` | `quick`, `slow` or `rare`; null unless the protocol waits for or runs a retry |
| `nextAttemptAt` | Epoch milliseconds of the next attempt, or null |
| `error` | The last failure or close error; null once connected |

## Retries

Each protocol has its own link and its own schedule. A drop counts as attempt 0, so the first retry after a drop waits one second.

| Phase | AirPlay on Apple TV, HomeView and Mac | AirPlay on HomePod | Companion Link |
| --- | --- | --- | --- |
| `quick` | after 1 s, 2 s, 4 s | after 1 s, 2 s, 4 s | after 1 s, 2 s, 4 s |
| `slow` | 15 attempts, every 2 minutes | none | 15 attempts, every 2 minutes |
| `rare` | every 15 minutes, forever | every 15 minutes, forever | every 15 minutes, forever |

The links keep retrying until you call `disconnect()`.

When one protocol connects while the other waits for a retry, the other retries at once, even in its 2 or 15 minute phase. That also covers AirPlay coming back at a new address. A failed retry counts as the attempt it replaced, so the schedule keeps its place.

The AirPlay keepalive on media and Media Remote connections ends the session if the receiver stops answering for 30 seconds. A Mac's AirPlay control session uses TCP keepalive. The device recovers when its session closes.

After a Companion Link authentication failure the retries go on as scheduled. The reason is in `status.companionLink.error`. Your app can ask the user to pair again, while the device keeps trying in case the refusal passes.

## Finding the device again

Before every attempt, except the very first AirPlay attempt with a known port, the device looks itself up:

1. It knocks on `WAKE_PORTS` to wake a sleeping device, then sends a unicast DNS-SD query to the last known address and waits up to 5 seconds.
2. When AirPlay did not answer there, it calls your `resolve(last, signal)` option. The `signal` aborts after 15 seconds, or when `disconnect()` cancels the attempt, so a hanging lookup cannot hold up the device.
3. Without a `resolve` option, it runs a multicast scan and matches on the MAC (`deviceid` in the TXT record), then on the id.
4. When nothing answers, the attempt still connects to the last known address and port.

A hit updates `address`, the AirPlay port and the TXT record. A new DHCP lease therefore does not strand a device. The Companion Link port always comes from the latest unicast answer.

AirPlay and Companion Link each send their own unicast query. AirPlay sends it before its connect, Companion Link after the first AirPlay attempt.

Pass `resolve` when your app runs its own discovery, or when multicast does not reach the device:

```ts
import { AppleTV, type DeviceTarget } from '@apple-protocols/devices';

const known = new Map<string, DeviceTarget>();

const tv = new AppleTV({address: '192.168.1.20', id: 'Living-Room.local'}, {
    resolve: async (last, signal) => {
        signal.throwIfAborted();

        return known.get(last.id) ?? null;
    }
});
```

After a timeout the attempt goes on with the last known address.

## State across a reconnect

The capabilities keep their values across sessions. A reconnect that brings back the same item, playback state, artwork or volume emits nothing, so a network blip does not look like playback stopping and starting. [Now playing](/guide/now-playing#across-a-reconnect) has the details.

`power.change` is the exception. It fires at every Companion Link connect, so you can resync after a real drop.

An explicit `disconnect()` is not a reconnect. It resets the announced now playing, volume, power, text state and multiroom outputs, so `disconnect(); connect();` announces everything fresh, like a new device.

## disconnect()

`disconnect()` stops every retry, aborts an attempt in flight, ends running URL playback and audio streams and closes every session. It is idempotent.

It works in two steps. First it resets the announced values and emits one `status` with state `disconnected`, reason `requested` and both protocols `off`. Then it waits for the sessions to close. A graceful Companion Link stop takes up to 10 seconds. The promise resolves after that, and no capability event fires anymore.

You don't have to await it before you connect again. `connect()` right after `disconnect()`, even in the same tick, starts a new attempt, and the values of the new session stay. A `connect()` that was still pending from before rejects.

## The shared timing

AirPlay 2 times audio with PTP by default, through a `PtpNode` that keeps a clock per device, and with NTP through a `TimingServer` as the fallback. Without a `timing` option, the devices share one of each. The first device that connects starts them, and the last one to disconnect closes them, so a Node.js script exits after `disconnect()`. Their logs go to the `log` option of the devices that use them, with the logger ids `ptp` and `timing-server`.

Each connect passes both to AirPlay, which picks per device: PTP when the device advertises `SupportsPTP`, NTP otherwise. The node needs UDP 319 and 320, which one process per host can hold and which some platforms do not let an app bind. When it cannot bind them, it logs one warning and the devices run on NTP until the last one disconnects; the next start tries again.

Pass your own `PtpNode` to manage PTP yourself; the shared timing server stays the fallback. Pass a `TimingServer` to use NTP only. With `timing: false`, SETUP announces no timing and the device cannot stream audio. A `Receiver` that streams over RAOP always uses NTP, because AirPlay 1 has no PTP.
