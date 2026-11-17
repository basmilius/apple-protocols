# Playback

`device.playback` sends playback commands to the app that plays now. They go out as Media Remote commands over AirPlay, on both devices.

```ts
await tv.playback.pause();
await tv.playback.play();
await tv.playback.skipForward(30);
await tv.playback.seek(90);
await tv.playback.setShuffle('songs');
await tv.playback.setRepeat('one');
```

| Method | Meaning |
| --- | --- |
| `play()`, `pause()`, `togglePlayPause()`, `stop()` | Transport |
| `next()`, `previous()` | Next or previous item |
| `skipForward(seconds = 15)`, `skipBackward(seconds = 15)` | Skip by an interval |
| `seek(seconds)` | Jump to a position from the start |
| `setRepeat(mode)` | `off`, `one` or `all` |
| `setShuffle(mode)` | `off`, `albums` or `songs` |
| `setRate(rate)` | Playback speed; 1 is normal. `nowPlaying.rates` lists the speeds the app takes |
| `setLanguage(option)`, `disableLanguage(option)` | Switches an audio or subtitle track on or off |
| `setSleepTimer(timer)` | Pauses after a number of seconds, or at `endOfChapter` or `endOfItem` |
| `cancelSleepTimer()` | Cancels a running sleep timer |

Every method throws `UnavailableError` while AirPlay is down. When the app refuses a command, the method rejects with a `CommandRefusedError`. Its `reason` is the send error in lower camel case, such as `applicationNotFound`, and its `status` the handler status, such as `noActionableNowPlayingItem`. Its `description` holds the device's own explanation when it sends one.

Not every app takes a sleep timer. The Music app on tvOS accepts the command and ignores it. Ask first with `nowPlaying.supports('sleepTimer')`:

```ts
if (tv.nowPlaying.supports('sleepTimer')) {
    await tv.playback.setSleepTimer(30 * 60);
}
```

```ts
import { CommandRefusedError } from '@apple-protocols/devices';

try {
    await tv.playback.next();
} catch (err) {
    if (err instanceof CommandRefusedError) {
        console.log('refused', err.reason, err.status);
    }
}
```

## What the app accepts

Apps differ. A live stream cannot seek, and a podcast app may not shuffle. `nowPlaying.supports(command)` asks the app that plays now:

```ts
if (tv.nowPlaying.supports('seek')) {
    await tv.playback.seek(0);
}
```

The commands are `play`, `pause`, `togglePlayPause`, `stop`, `next`, `previous`, `skipForward`, `skipBackward`, `seek`, `repeat`, `shuffle`, `rate`, `sleepTimer` and `language`. Without an app the answer is false.

`nowPlaying.rates` lists the speeds the app accepts for `setRate()`, sorted, for example `[0.5, 1, 1.5, 2]`. It is empty when the app lists none.

## Audio and subtitle tracks

`setLanguage(option)` plays the current item with a track from [`nowPlaying.languages()`](/guide/now-playing#audio-and-subtitle-tracks). `disableLanguage(option)` turns a track off, such as the subtitles of a group that `allowsNone`.

```ts
const languages = await tv.nowPlaying.languages();
const subtitles = languages?.groups.find(group => group.kind === 'subtitles');
const dutch = subtitles?.options.find(option => option.language.startsWith('nl'));

if (dutch && tv.nowPlaying.supports('language')) {
    await tv.playback.setLanguage(dutch);
}

const shown = languages?.current.find(option => option.kind === 'subtitles');

if (shown) {
    await tv.playback.disableLanguage(shown);
}
```

Pass the option as `languages()` returned it: the app matches all of its fields. An option of the kind `unknown` throws a `RangeError`.

## The playback queue

`queue` shows what comes next in the app that plays now, and edits it. `refresh()` asks the device for the items around the current one: none before it and ten after it, unless you pass a range.

```ts
const items = await tv.queue.refresh({before: 2, after: 20});

for (const item of items) {
    console.log(item.isCurrent ? '>' : ' ', item.title, item.artist);
}

tv.queue.on('change', items => console.log(`${items.length} items`));
```

After the first `refresh()`, the queue refreshes the same range by itself whenever another item starts, and after each command. `change` fires only when the list differs from the last one it announced.

The commands take the `id` of an item:

```ts
const items = tv.queue.items;
const next = items.find(item => !item.isCurrent);

if (next && tv.queue.supports('remove')) {
    await tv.queue.remove(next.id);
}

await tv.queue.move(items[3].id, {after: items[0].id});
await tv.queue.play(items[2].id);
await tv.queue.clearUpNext();
await tv.queue.setEndAction('autoplay');
```

`move()` with `{before: id}` needs the item in front of that one in `items`, because the device only takes an item to place another one after.

A command throws `UnavailableError` when the app does not list it, so check `supports()` first. It takes `play`, `remove`, `move`, `clearUpNext` and `endAction` (for `setEndAction()`). `endAction` and `supportedEndActions` tell what the app does once the queue runs out: `clear`, `none`, `reset` or `autoplay`.

## Playback or remote keys

`playback.pause()` tells the app to pause. `remote.press('pause')` sends the pause key, as a physical remote would, and the system decides what happens. Use `playback` for media and `remote` to navigate the interface. See [Remote and touch](/guide/remote).
