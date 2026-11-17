# Remote and touch

## Pressing keys

`device.remote.press(key, options?)` presses a key, as on a physical remote.

```ts
await tv.remote.press('down');
await tv.remote.press('select');
await tv.remote.press('home', {mode: 'double'});
await tv.remote.press('select', {mode: 'hold', holdMs: 1500});
```

`mode` is `tap` (the default), `double` or `hold`. `holdMs` sets how long a hold lasts. Without it a hold lasts 500 ms over Companion Link and 1000 ms over AirPlay.

## Which protocol sends the key

AirPlay and Companion Link each know a set of keys. The device picks the route:

- A tap goes over AirPlay when AirPlay knows the key.
- A hold or a double press goes over Companion Link when it is connected and knows the key.
- Either way it falls back to the other protocol.
- When no connected protocol knows the key, `press()` throws `UnavailableError`.

| Keys | AirPlay | Companion Link |
| --- | --- | --- |
| `up`, `down`, `left`, `right`, `select`, `menu`, `home` | yes | yes |
| `playPause`, `volumeUp`, `volumeDown`, `mute` | yes | yes |
| `channelUp`, `channelDown`, `wake`, `suspend` | yes | yes |
| `play`, `pause`, `stop`, `next`, `previous`, `topMenu` | yes | no |
| `siri`, `screensaver`, `guide`, `pageUp`, `pageDown`, `info`, `captions` | no | yes |
| `power`, `back`, `exit`, `skipForward`, `skipBackward` | no | yes |

A HomePod has no Companion Link, so only the AirPlay keys work there.

## Touch

An Apple TV has a touch surface over Companion Link. AirPlay has none, because tvOS drops the Media Remote session on a virtual touch event.

```ts
await tv.touch.swipe('left');
await tv.touch.swipe('down', 400);
await tv.touch.tap();
await tv.touch.tap(800);
```

`swipe(direction, durationMs = 200)` swipes `up`, `down`, `left` or `right`. `tap(holdMs?)` selects what has focus, held when you pass `holdMs`. Both throw `UnavailableError` while Companion Link is down.

## Gamepad

An Apple TV also accepts a virtual game controller over Companion Link. `start()` creates it, and every `send()` carries the full state of the controller. A field you leave out counts as released or centered.

```ts
await tv.gamepad.start();

tv.gamepad.send({buttonA: 1});
tv.gamepad.send({leftThumbstick: {x: -1, y: 0}, rightTrigger: 0.5});
tv.gamepad.send({});

await tv.gamepad.stop();
```

Buttons and triggers run from 0 to 1, stick axes from -1 to 1. Up is a positive `y`. The Gamepad API in a browser reports up as a negative `y`, so flip that axis when you pass on a physical controller. `send()` throws `UnavailableError` until `start()` has run on the current Companion Link connection, so start again after a reconnect. `active` tells whether a session runs.

`stop()` releases every control and ends the session. The controller stays on the Apple TV, because the Apple TV closes the Companion Link connection when it gets the stop message. Calling `start()` again is safe.
