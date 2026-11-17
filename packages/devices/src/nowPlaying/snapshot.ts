import { type Client, DEFAULT_PLAYER_ID, type LanguageOptionFields, Proto } from '@apple-protocols/airplay/mrp';
import type { LanguageGroup, LanguageKind, LanguageOption, Languages, MediaKind, NowPlaying, NowPlayingCommand, PlaybackState, RepeatMode, ShuffleMode } from '../types';

/** The language option types: 0 audible, 1 legible. */
const LANGUAGE_KINDS: Record<number, LanguageKind> = {
    0: 'audio',
    1: 'subtitles'
};

const LANGUAGE_KINDS_TO_PROTO: Partial<Record<LanguageKind, number>> = {
    audio: 0,
    subtitles: 1
};

const PLAYBACK_STATES: Record<number, PlaybackState> = {
    [Proto.PlaybackState_Enum.Playing]: 'playing',
    [Proto.PlaybackState_Enum.Paused]: 'paused',
    [Proto.PlaybackState_Enum.Stopped]: 'stopped',
    [Proto.PlaybackState_Enum.Interrupted]: 'interrupted',
    [Proto.PlaybackState_Enum.Seeking]: 'seeking'
};

const REPEAT_MODES: Record<number, RepeatMode> = {
    [Proto.RepeatMode_Enum.One]: 'one',
    [Proto.RepeatMode_Enum.All]: 'all'
};

const SHUFFLE_MODES: Record<number, ShuffleMode> = {
    [Proto.ShuffleMode_Enum.Albums]: 'albums',
    [Proto.ShuffleMode_Enum.Songs]: 'songs'
};

const MEDIA_KINDS: Record<number, MediaKind> = {
    [Proto.ContentItemMetadata_MediaType.Audio]: 'audio',
    [Proto.ContentItemMetadata_MediaType.Video]: 'video'
};

export const COMMANDS: Record<NowPlayingCommand, Proto.Command> = {
    play: Proto.Command.Play,
    pause: Proto.Command.Pause,
    togglePlayPause: Proto.Command.TogglePlayPause,
    stop: Proto.Command.Stop,
    next: Proto.Command.NextTrack,
    previous: Proto.Command.PreviousTrack,
    skipForward: Proto.Command.SkipForward,
    skipBackward: Proto.Command.SkipBackward,
    seek: Proto.Command.SeekToPlaybackPosition,
    repeat: Proto.Command.ChangeRepeatMode,
    shuffle: Proto.Command.ChangeShuffleMode,
    rate: Proto.Command.ChangePlaybackRate,
    sleepTimer: Proto.Command.SetSleepTimer,
    language: Proto.Command.EnableLanguageOption
};

export const REPEAT_TO_PROTO: Record<RepeatMode, Proto.RepeatMode_Enum> = {
    off: Proto.RepeatMode_Enum.Off,
    one: Proto.RepeatMode_Enum.One,
    all: Proto.RepeatMode_Enum.All
};

export const SHUFFLE_TO_PROTO: Record<ShuffleMode, Proto.ShuffleMode_Enum> = {
    off: Proto.ShuffleMode_Enum.Off,
    albums: Proto.ShuffleMode_Enum.Albums,
    songs: Proto.ShuffleMode_Enum.Songs
};

export function playbackStateOf(state: Proto.PlaybackState_Enum): PlaybackState {
    return PLAYBACK_STATES[state] ?? 'unknown';
}

export function mediaKindOf(mediaType: Proto.ContentItemMetadata_MediaType | undefined): MediaKind {
    return MEDIA_KINDS[mediaType] ?? 'unknown';
}

/** Builds a snapshot of what plays in the app of the client, through the client's view of its active player. */
export function toNowPlaying(client: Client | null): NowPlaying | null {
    if (!client) {
        return null;
    }

    const metadata = client.currentItemMetadata;
    const seriesName = client.seriesName;
    const season = client.seasonNumber;
    const episode = client.episodeNumber;
    const episodeTitle = client.episodeTitle;

    return {
        app: {bundleId: client.bundleIdentifier, name: client.displayName},
        player: client.activePlayer?.identifier ?? DEFAULT_PLAYER_ID,
        state: playbackStateOf(client.playbackState),
        title: client.title,
        artist: client.artist,
        trackArtist: metadata?.trackArtistName ?? '',
        album: client.album,
        albumArtist: metadata?.albumArtistName ?? '',
        composer: metadata?.composer ?? '',
        genre: client.genre,
        trackNumber: metadata?.trackNumber ?? 0,
        discNumber: metadata?.discNumber ?? 0,
        isExplicit: client.isExplicit,
        duration: client.duration,
        rate: client.playbackRate,
        repeat: REPEAT_MODES[client.repeatMode] ?? 'off',
        shuffle: SHUFFLE_MODES[client.shuffleMode] ?? 'off',
        kind: mediaKindOf(client.mediaType),
        series: seriesName || season || episode || episodeTitle ? {name: seriesName, season, episode, episodeTitle} : null,
        contentRating: client.contentRating,
        contentIdentifier: client.contentIdentifier,
        artworkId: client.artworkId,
        storeAlbumId: idOf(metadata?.iTunesStoreAlbumIdentifier),
        lyricsId: idOf(metadata?.lyricsAdamID),
        isAlwaysLive: client.nowPlayingInfo?.isAlwaysLive ?? false,
        isAdvertisement: client.nowPlayingInfo?.isAdvertisement ?? false,
        subtitle: metadata?.subtitle ?? '',
        albumYear: metadata?.albumYear ?? '',
        releaseDate: releaseDateOf(metadata),
        trackCount: metadata?.totalTrackCount ?? 0,
        discCount: metadata?.totalDiscCount ?? 0,
        chapterCount: metadata?.chapterCount ?? 0,
        isLiked: metadata?.isLiked ?? false,
        isInTransition: client.isInTransition,
        radioStation: client.radioStationName ? {name: client.radioStationName, id: idOf(client.radioStationIdentifier)} : null
    };
}

/** Turns the language groups and current options of a content item into own types. */
export function toLanguages(item: Proto.ContentItem): Languages {
    return {
        groups: item.availableLanguageOptions.map(toLanguageGroup).filter(group => group.options.length > 0),
        current: item.currentLanguageOptions.map(toLanguageOption)
    };
}

/**
 * Rebuilds the language option a command carries from the own type.
 *
 * @throws {RangeError} For an option of an unknown kind, whose type cannot be rebuilt.
 */
export function languageOptionFields(option: LanguageOption): LanguageOptionFields {
    if (!(option.kind in LANGUAGE_KINDS_TO_PROTO)) {
        throw new RangeError('A language option of an unknown kind cannot be selected.');
    }

    return {
        type: LANGUAGE_KINDS_TO_PROTO[option.kind],
        languageTag: option.language,
        characteristics: [...option.characteristics],
        displayName: option.name,
        identifier: option.id
    };
}

function toLanguageGroup(group: Proto.LanguageOptionGroup): LanguageGroup {
    const options = group.languageOptions.map(toLanguageOption);
    const defaultOption = group.defaultLanguageOption ? toLanguageOption(group.defaultLanguageOption) : null;

    return {
        kind: options[0]?.kind ?? defaultOption?.kind ?? 'unknown',
        options,
        defaultOption,
        allowsNone: group.allowEmptySelection ?? false
    };
}

function toLanguageOption(option: Proto.LanguageOption): LanguageOption {
    return {
        id: option.identifier ?? '',
        kind: LANGUAGE_KINDS[option.type] ?? 'unknown',
        language: option.languageTag ?? '',
        name: option.displayName ?? '',
        characteristics: [...option.characteristics]
    };
}

/** The release date travels as seconds since the Unix epoch, a double. */
function releaseDateOf(metadata: Proto.ContentItemMetadata | null): number | null {
    if (!metadata || !Object.hasOwn(metadata, 'releaseDate') || !Number.isFinite(metadata.releaseDate)) {
        return null;
    }

    return Math.round(metadata.releaseDate * 1000);
}

function idOf(value: bigint | number | undefined | null): string | null {
    if (value === undefined || value === null || BigInt(value) === 0n) {
        return null;
    }

    return value.toString();
}
