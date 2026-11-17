# Now playing

`device.nowPlaying` holds what plays now, as plain snapshots of type `NowPlaying`. It comes from the Media Remote messages of the AirPlay session and works on both devices.

## Reading

```ts
const item = tv.nowPlaying.current;

if (item) {
    console.log(item.app.name, item.title, item.artist, item.state);
    console.log(`${tv.nowPlaying.elapsed.toFixed(0)} of ${item.duration} seconds`);
}
```

`current` is null when no app plays anything. `elapsed` is the position in seconds now, extrapolated from the playback rate while playing, so you can read it on a timer without asking the device.

## The NowPlaying snapshot

| Field | Meaning |
| --- | --- |
| `app` | `bundleId` and `name` of the app that plays |
| `player` | The player id within the app; `MediaRemote-DefaultPlayer` by default |
| `state` | `playing`, `paused`, `stopped`, `interrupted`, `seeking` or `unknown` |
| `title`, `artist`, `album`, `genre` | Item metadata; empty strings when absent |
| `trackArtist` | The track artist from the item metadata, for apps that leave `artist` empty |
| `albumArtist`, `composer` | Item metadata; empty strings when absent |
| `trackNumber`, `discNumber` | The position of the track; 0 when unknown |
| `trackCount`, `discCount` | The number of tracks on the disc and of discs in the album; 0 when unknown |
| `chapterCount` | The number of chapters; 0 when the item has none or the app does not say |
| `subtitle` | A second line under the title, such as a show; empty when absent |
| `albumYear` | The year of the album as the app writes it; empty when absent |
| `releaseDate` | The release date in epoch milliseconds, or null |
| `isExplicit` | Whether the app marks the item as explicit |
| `isLiked` | Whether the user marked the item as liked in the app |
| `radioStation` | `name` and `id` of the radio station that plays, or null; `id` is null when the app sends only a name |
| `duration` | Seconds; 0 when unknown |
| `rate` | Playback rate; 1 is normal speed |
| `repeat` | `off`, `one` or `all` |
| `shuffle` | `off`, `albums` or `songs` |
| `kind` | `audio`, `video` or `unknown` |
| `series` | `name`, `season`, `episode` and `episodeTitle` of a TV episode, or null |
| `contentRating`, `contentIdentifier` | As the app reports them |
| `artworkId` | Identifies the artwork of the item, or null |
| `storeAlbumId` | The iTunes Store album id, or null; feeds [`fetchAnimatedArtwork()`](/guide/catalog) |
| `lyricsId` | The Apple Music song id, or null; feeds [`fetchLyrics()`](/guide/catalog) |
| `isAlwaysLive`, `isAdvertisement` | Flags of the now playing info |
| `isInTransition` | Whether the app is moving from this item to the next |

`repeat`, `shuffle` and `isExplicit` come from the app's command list and the item metadata first, and from the now playing info when an app sends only that.

Every change gives a new snapshot object. Keep it, compare it or send it over IPC. Nothing in it updates later.

## Events

```ts
tv.nowPlaying.on('change', item => {
    console.log('now playing', item?.title ?? 'nothing');
});

tv.nowPlaying.on('state', (state, previous, item) => {
    console.log(`${item.app.name}: ${previous} -> ${state}`);
});

tv.nowPlaying.on('artwork', item => {
    console.log('new artwork for', item.title);
});
```

| Event | Fires when |
| --- | --- |
| `change` | The snapshot differs from the last one this object emitted (deep equal) |
| `state` | The playback state differs from the last one announced. Fires before the matching `change`. A `change` to null resets the announced state to `unknown` |
| `artwork` | The artwork of the current item looks different: another identifier or URL, or other image bytes |
| `participants` | The people in the shared playback session differ from the last list announced |

`nowPlaying.participants` lists the people in a shared playback session, such as a SharePlay call, each with an `id` and a `name`. It is empty outside one. It keeps the last list across a reconnect until the device reports again, and `disconnect()` clears it.

Every event compares public values with the last values this object announced. The device sends many messages for one visible change, and you get one event.

## Across a reconnect

The announced values survive sessions. After a reconnect the device holds back:

- When the new session reports the same item again, nothing fires.
- When it reports another item, the device announces it once it has been stable for one second.
- Five seconds after the new session is up at the latest, the device announces what it reports then, if that differs.

Meanwhile `current` and `elapsed` return the last announced item and position, and `supports()` answers as that item did. A network blip does not look like playback stopping and starting. A state that changed during the outage fires `state` once, right before the `change` that ends the wait.

This only holds for a reconnect after a drop. `disconnect()` forgets the announced item, state and artwork, so the next `connect()` announces them again as a new device does.

## Artwork

`device.artwork` fetches the artwork of what plays now.

```ts
const artwork = await tv.artwork.get(600);

if (artwork?.data) {
    console.log(artwork.mimeType, artwork.width, artwork.height, artwork.data.byteLength);
} else if (artwork?.url) {
    console.log(artwork.url);
}
```

`get(width = 600, height = -1)` resolves an `Artwork` with a `url`, the image `data`, or both, or null when the current item has none. A height of -1 keeps the aspect ratio. `getAnimated(width, height)` resolves the animated artwork formats the device knows, as `AnimatedArtwork` entries with a `format` and a `url`, or an empty list. Both throw `UnavailableError` while AirPlay is down, like every other capability. Check `supports('artwork')` first, or catch the error.

Listen to `nowPlaying` `artwork` events to know when to fetch again.

## Lyrics

`nowPlaying.lyrics()` asks the playback queue for the lyrics of the current item.

```ts
const lyrics = await tv.nowPlaying.lyrics();

if (lyrics?.text) {
    console.log(lyrics.text);
} else if (lyrics?.catalogId) {
    console.log('lyrics are in the catalog under', lyrics.catalogId);
}
```

It resolves a `Lyrics` record with the `text` when the device sends it, whether lyrics are `available`, a `url` and the `catalogId`. It throws `UnavailableError` without an AirPlay session. Many apps send no text. [`fetchLyrics()`](/guide/catalog) gets it from Apple Music instead.

## Audio and subtitle tracks

`nowPlaying.languages()` asks the playback queue for the tracks of the current item.

```ts
const languages = await tv.nowPlaying.languages();

for (const group of languages?.groups ?? []) {
    console.log(group.kind, group.options.map(option => `${option.name} (${option.language})`));
}

console.log('plays with', languages?.current.map(option => option.name));
```

It resolves `Languages`, or null without a current item or when the item changed while waiting. `groups` holds one `LanguageGroup` per kind of track: `audio` or `subtitles`, with its `options`, the `defaultOption` and whether it `allowsNone` (subtitles may be off). `current` lists the tracks the item plays with now. Each `LanguageOption` has the app's `id`, its `kind`, a BCP 47 `language` tag, the `name` the app shows and its media `characteristics`. Ask again after another item starts. To switch, pass an option to [`playback.setLanguage()`](/guide/playback#audio-and-subtitle-tracks).
