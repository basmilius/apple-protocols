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
| `wake`, `suspend` | yes | yes |
| `play`, `pause`, `stop`, `next`, `previous`, `topMenu`, `channelUp`, `channelDown` | yes | no |
| `siri`, `screensaver`, `guide`, `pageUp`, `pageDown`, `power` | no | yes |

The `power` key opens Control Center. Holding it for about two seconds puts the Apple TV to sleep; use `tv.power` to turn it on or off.
A HomePod has no Companion Link, so only the AirPlay keys work there.

## Holding a key yourself

`keyDown(key)` presses a key and keeps it down, `keyUp(key)` releases it. They send the two edges separately, as a finger on a button does, so you decide how long the key stays down. Both go over Companion Link only and throw `UnavailableError` without it.

```ts
await tv.remote.keyDown('right');

try {
    await new Promise(resolve => setTimeout(resolve, 1500));
} finally {
    await tv.remote.keyUp('right');
}
```

The device holds the key until it gets the release. Always call `keyUp()`, also when your own code fails in between.

## Touch

An Apple TV has a touch surface over Companion Link. AirPlay has none, because tvOS drops the Media Remote session on a virtual touch event.

```ts
await tv.touch.swipe('left');
await tv.touch.swipe('down', 400);
await tv.touch.tap();
await tv.touch.tap(800);
```

`swipe(direction, durationMs = 200)` swipes `up`, `down`, `left` or `right`. `tap(holdMs?)` selects what has focus, held when you pass `holdMs`. Both throw `UnavailableError` while Companion Link is down.

For a gesture of your own, such as a touchpad in your app, `send(sample)` sends one touch sample. A gesture is a `began` sample, `moved` samples, and an `ended` or `cancelled` sample. `x` runs from 0 (left) to 1 (right) and `y` from 0 (top) to 1 (bottom).

```ts
tv.touch.send({phase: 'began', x: 0.5, y: 0.8});

for (const y of [0.7, 0.6, 0.5, 0.4]) {
    await new Promise(resolve => setTimeout(resolve, 50));
    tv.touch.send({phase: 'moved', x: 0.5, y});
}

tv.touch.send({phase: 'ended', x: 0.5, y: 0.3});
```

The surface reports where a finger is, not a click, so a touch that lands and lifts selects nothing. Use `tap()` for that.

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
