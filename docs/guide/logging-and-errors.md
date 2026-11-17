# Logging and errors

## Logging

Pass `log` to a device and it receives the entries of that device at the levels in `logLevels`. The default levels are `error` and `warn`.

```ts
import { HomePod } from '@apple-protocols/devices';

const pod = new HomePod({address: '192.168.1.30', id: 'Kitchen.local'}, {
    logLevels: ['error', 'warn', 'info'],
    log: entry => {
        console.log(new Date(entry.timestamp).toISOString(), entry.device, entry.level, entry.message);
    }
});
```

A `LogEntry` has the `level`, the `device` id, the `message` formatted with `util.format`, the raw `args` and a `timestamp` in epoch milliseconds.

| Level | Content |
| --- | --- |
| `error` | Failures |
| `warn` | Problems the device works around |
| `info` | Connection and recovery steps |
| `debug` | Protocol details |
| `net` | Connection-level events |
| `raw` | Raw protocol data; very verbose |

### The global reporter

Every entry also goes to the global `reporter` in `@apple-protocols/core`, which prints the groups you enable to the console. All groups are off until you enable one.

```ts
import { reporter } from '@apple-protocols/core';

reporter.enable('warn');
reporter.enable('error');
```

`reporter.setSink()` sends every entry of every device to one function. With `{silenceConsole: true}` the console stays quiet while the sink is installed. See [Transport and logging](/protocols/transport#logging).

## Errors

Every error the packages throw on purpose extends `AppleProtocolError`. `@apple-protocols/devices` re-exports every error class of `@apple-protocols/core`, so one import covers them all:

```ts
import { CommandRefusedError, PairingError, UnavailableError } from '@apple-protocols/devices';
```

```
AppleProtocolError
├── ConnectionError
│   ├── ConnectionTimeoutError
│   └── ConnectionClosedError
│       └── SetupClosedError        (@apple-protocols/companion-link)
├── PairingError
│   ├── AuthenticationError
│   ├── CredentialsError
│   └── TLV8PairingError
├── CommandError
│   ├── CommandRefusedError         (@apple-protocols/devices)
│   └── SendCommandError            (@apple-protocols/airplay/mrp)
├── SetupError
├── DiscoveryError
├── EncryptionError
│   └── DecryptionError
├── InvalidResponseError
├── TimeoutError
├── PlaybackError
├── UnavailableError                (@apple-protocols/devices)
└── CatalogError                    (@apple-protocols/devices/catalog)
```

The classes without a package name come from `@apple-protocols/core`.

The errors `@apple-protocols/devices` throws:

| Error | When |
| --- | --- |
| `UnavailableError` | A capability was called while it cannot work |
| `PairingError` | A PIN was wrong, or pair-verify failed |
| `CredentialsError` | `Credentials.parse()` got a value it cannot read; also the Companion Link error of an Apple TV without credentials, and the error of a receiver that refuses a transient pairing and wants a PIN pairing |
| `CommandRefusedError` | The device refused a playback command; `reason` and `status` say why, as strings, and `description` holds the device's explanation when it gave one |
| `PlaybackError` | The device refused a URL |
| `ConnectionClosedError` | A connect was interrupted, or a request went out on a session that ended |
| `TimeoutError` | A request got no reply in time |
| `CatalogError` | A request to the Apple Music catalog failed; see [Apple Music catalog](/guide/catalog) |
