import { type AdditionalMetadata, decodeAdditionalMetadata } from './additionalMetadata';
import * as Proto from './proto';

/** Seconds between the Cocoa epoch (2001-01-01) and the Unix epoch (1970-01-01). */
const COCOA_EPOCH_OFFSET = 978307200;

/** The player the receiver reports when no specific player is active. */
const DEFAULT_PLAYER_ID = 'MediaRemote-DefaultPlayer';

const ARTWORK_SERVER = 'https://is1-ssl.mzstatic.com/image/thumb';

/** The path of an image on the artwork server, without the server, the size or the URL scheme. */
const ARTWORK_PATH = /^[\w.-]+\/v4\/[\w./-]+\.\w+$/;

/** The artwork CDN serves HEIC by default, which most browsers cannot show; a `.jpg` extension makes it return JPEG. */
function convertArtworkUrl(url: string): string {
    return url.replace(/\.heic(\b|$)/gi, '.jpg');
}

/**
 * Turns an artwork identifier into a URL template. A HomePod can send only the path of the image,
 * such as `Music115/v4/ab/cd/cover.jpg`, without the server and the size.
 */
function artworkTemplate(identifier: string): string {
    return ARTWORK_PATH.test(identifier) ? `${ARTWORK_SERVER}/${identifier}/{w}x{h}{c}.{f}` : identifier;
}

/**
 * Moves an elapsed time from its snapshot to now at the playback rate, never below 0.
 *
 * @param elapsed - Seconds at the moment of the snapshot.
 * @param cocoaTimestamp - Moment of the snapshot, in seconds since the Cocoa epoch.
 */
function extrapolateElapsed(elapsed: number, cocoaTimestamp: number, rate: number | undefined): number {
    if (!rate) {
        return elapsed;
    }

    const timestampUnix = cocoaTimestamp + COCOA_EPOCH_OFFSET;
    const delta = (Date.now() / 1000 - timestampUnix) * rate;

    return Math.max(0, elapsed + delta);
}

/**
 * Copies what the new version of a queue item leaves out from the version the queue held: the
 * metadata fields it does not set, the artwork and the lyrics.
 */
function keepAssets(item: Proto.ContentItem, existing: Proto.ContentItem): void {
    if (existing.metadata && item.metadata) {
        for (const [key, value] of Object.entries(existing.metadata)) {
            if (!key.startsWith('$') && !Object.hasOwn(item.metadata, key)) {
                (item.metadata as any)[key] = value;
            }
        }
    } else if (existing.metadata) {
        item.metadata = existing.metadata;
    }

    if (!(item.artworkData?.byteLength > 0)) {
        item.artworkData = existing.artworkData;
    }

    item.lyrics ??= existing.lyrics;
    item.info ??= existing.info;

    if (item.dataArtworks.length === 0) {
        item.dataArtworks = existing.dataArtworks;
    }

    if (item.remoteArtworks.length === 0) {
        item.remoteArtworks = existing.remoteArtworks;
    }

    if (item.animatedArtworks.length === 0) {
        item.animatedArtworks = existing.animatedArtworks;
    }

    if (item.availableAnimatedArtworkFormats.length === 0) {
        item.availableAnimatedArtworkFormats = existing.availableAnimatedArtworkFormats;
    }

    if (item.animatedArtworkPreviewFrames.length === 0) {
        item.animatedArtworkPreviewFrames = existing.animatedArtworkPreviewFrames;
    }

    if (item.availableLanguageOptions.length === 0) {
        item.availableLanguageOptions = existing.availableLanguageOptions;
    }

    if (item.currentLanguageOptions.length === 0) {
        item.currentLanguageOptions = existing.currentLanguageOptions;
    }
}

/**
 * The rates in the info of a ChangePlaybackRate command, both lists together, sorted and without
 * duplicates. They arrive as single precision floats, so each is rounded to four decimals.
 */
export function supportedRatesOf(info: Proto.CommandInfo | null): number[] {
    const rates = [...(info?.supportedRates ?? []), ...(info?.extendedSupportedRates ?? [])]
        .filter(rate => Number.isFinite(rate) && rate > 0)
        .map(rate => Math.round(rate * 10000) / 10000);

    return [...new Set(rates)].sort((a, b) => a - b);
}

/**
 * Finds a command in a list. An app can list a command twice, with one entry disabled; an enabled
 * entry then wins.
 */
export function findCommandInfo(commands: readonly Proto.CommandInfo[], command: Proto.Command): Proto.CommandInfo | null {
    const entries = commands.filter(info => info.command === command);

    return entries.find(info => info.enabled !== false) ?? entries[0] ?? null;
}

export { DEFAULT_PLAYER_ID };

/**
 * One player of a now-playing app; an app can have several, such as picture-in-picture. Tracks
 * the now-playing metadata and playback state, and extrapolates the elapsed time from the Cocoa
 * timestamp and the playback rate.
 */
export class Player {
    /** The player identifier, such as a player path. */
    get identifier(): string {
        return this.#identifier;
    }

    get displayName(): string {
        return this.#displayName;
    }

    /** Whether this is `MediaRemote-DefaultPlayer`, the player of an app without a specific one. */
    get isDefaultPlayer(): boolean {
        return this.#identifier === DEFAULT_PLAYER_ID;
    }

    get nowPlayingInfo(): Proto.NowPlayingInfo | null {
        return this.#nowPlayingInfo;
    }

    get playbackQueue(): Proto.PlaybackQueue | null {
        return this.#playbackQueue;
    }

    get playbackState(): Proto.PlaybackState_Enum {
        return this.#playbackState;
    }

    /** The timestamp of the last playback state update; an older update is ignored. */
    get playbackStateTimestamp(): number {
        return this.#playbackStateTimestamp;
    }

    get supportedCommands(): Proto.CommandInfo[] {
        return this.#supportedCommands;
    }

    get title(): string {
        return this.#nowPlayingInfo?.title || this.currentItemMetadata?.title || '';
    }

    get artist(): string {
        return this.#nowPlayingInfo?.artist || this.currentItemMetadata?.trackArtistName || '';
    }

    get album(): string {
        return this.#nowPlayingInfo?.album || this.currentItemMetadata?.albumName || '';
    }

    get genre(): string {
        return this.currentItemMetadata?.genre || this.#additionalMetadata?.genre || '';
    }

    get seriesName(): string {
        return this.currentItemMetadata?.seriesName || '';
    }

    /** The season number, or 0 when unknown. */
    get seasonNumber(): number {
        return this.currentItemMetadata?.seasonNumber || this.#additionalMetadata?.seasonNumber || 0;
    }

    /** The episode number, or 0 when unknown. */
    get episodeNumber(): number {
        return this.currentItemMetadata?.episodeNumber || this.#additionalMetadata?.episodeNumber || 0;
    }

    /** The episode title. Only the Apple TV app sends it, in its archived now-playing info. */
    get episodeTitle(): string {
        return this.#additionalMetadata?.episodeTitle || '';
    }

    /** The localized content rating, such as `12+`. */
    get contentRating(): string {
        return this.currentItemMetadata?.localizedContentRating || this.#additionalMetadata?.contentRating || '';
    }

    get mediaType(): Proto.ContentItemMetadata_MediaType {
        return this.currentItemMetadata?.mediaType ?? Proto.ContentItemMetadata_MediaType.UnknownMediaType;
    }

    /** The content identifier of the current item, such as a store ID. */
    get contentIdentifier(): string {
        return this.currentItemMetadata?.contentIdentifier || '';
    }

    /** The duration of the current item in seconds. */
    get duration(): number {
        // A receiver reports an infinite duration for live radio.
        return [this.#nowPlayingInfo?.duration, this.currentItemMetadata?.duration].find(duration => Number.isFinite(duration) && duration !== 0) ?? 0;
    }

    /** The playback rate, where 1 is normal speed, 0 is paused and 2 is double speed. */
    get playbackRate(): number {
        return this.#nowPlayingInfo?.playbackRate ?? this.currentItemMetadata?.playbackRate ?? 0;
    }

    get isPlaying(): boolean {
        return this.playbackState === Proto.PlaybackState_Enum.Playing;
    }

    /**
     * The shuffle mode, read from the info of the ChangeShuffleMode command, else from the
     * now-playing info of an app that does not list the command.
     */
    get shuffleMode(): Proto.ShuffleMode_Enum {
        const info = this.findCommand(Proto.Command.ChangeShuffleMode);

        return info?.shuffleMode || this.#nowPlayingInfo?.shuffleMode || Proto.ShuffleMode_Enum.Unknown;
    }

    /**
     * The repeat mode, read from the info of the ChangeRepeatMode command, else from the
     * now-playing info of an app that does not list the command.
     */
    get repeatMode(): Proto.RepeatMode_Enum {
        const info = this.findCommand(Proto.Command.ChangeRepeatMode);

        return info?.repeatMode || this.#nowPlayingInfo?.repeatMode || Proto.RepeatMode_Enum.Unknown;
    }

    /** Whether the app marks the item as explicit, in the content item or the now-playing info. */
    get isExplicit(): boolean {
        return this.currentItemMetadata?.isExplicitItem || this.#nowPlayingInfo?.isExplicitTrack || false;
    }

    /** The name of the radio station that plays, or an empty string. */
    get radioStationName(): string {
        return this.currentItemMetadata?.radioStationName || this.#nowPlayingInfo?.radioStationName || '';
    }

    /** The identifier of the radio station that plays, or 0n. */
    get radioStationIdentifier(): bigint {
        return this.currentItemMetadata?.radioStationIdentifier || this.#nowPlayingInfo?.radioStationIdentifier || 0n;
    }

    /** Whether the app is moving from one item to the next. */
    get isInTransition(): boolean {
        return this.currentItemMetadata?.isInTransition || this.#nowPlayingInfo?.isInTransition || false;
    }

    /** The playback rates the ChangePlaybackRate command of this player accepts; see {@link supportedRatesOf}. */
    get supportedRates(): number[] {
        return supportedRatesOf(this.findCommand(Proto.Command.ChangePlaybackRate));
    }

    /**
     * The elapsed time in seconds, extrapolated from the newer timestamp of the now-playing info
     * and the content item. Metadata after a track change can report rate 0 during playback, so the
     * player's rate fills in. A paused player can still report rate 1, so its position stays put.
     */
    get elapsedTime(): number {
        const info = this.#nowPlayingInfo;
        const metadata = this.currentItemMetadata;

        // Devices occasionally send NaN, which would poison the extrapolation.
        const infoValid = Number.isFinite(info?.elapsedTime) && Number.isFinite(info?.timestamp) && info.timestamp !== 0;
        const metadataValid = Number.isFinite(metadata?.elapsedTime) && Number.isFinite(metadata?.elapsedTimeTimestamp) && metadata.elapsedTimeTimestamp !== 0;

        if (!infoValid && !metadataValid) {
            return [info?.elapsedTime, metadata?.elapsedTime].find(elapsed => Number.isFinite(elapsed) && elapsed !== 0) ?? 0;
        }

        // After a track change or a seek, metadata can carry the newer timestamp of the two.
        const newest = metadataValid && (!infoValid || metadata.elapsedTimeTimestamp > info.timestamp)
            ? {elapsed: metadata.elapsedTime, timestamp: metadata.elapsedTimeTimestamp, rate: metadata.playbackRate}
            : {elapsed: info.elapsedTime, timestamp: info.timestamp, rate: info.playbackRate};

        if (this.#playbackState !== Proto.PlaybackState_Enum.Playing && this.#playbackState !== Proto.PlaybackState_Enum.Unknown) {
            return newest.elapsed;
        }

        return extrapolateElapsed(newest.elapsed, newest.timestamp, newest.rate || this.playbackRate);
    }

    /**
     * The current item of the queue, or the first item when the location is out of range. A window
     * that starts before the current item has a negative location, so the current item sits at its
     * absolute value.
     */
    get currentItem(): Proto.ContentItem | null {
        if (!this.#playbackQueue || this.#playbackQueue.contentItems.length === 0) {
            return null;
        }

        return this.#playbackQueue.contentItems[Math.abs(this.#playbackQueue.location)] ?? this.#playbackQueue.contentItems[0] ?? null;
    }

    get currentItemMetadata(): Proto.ContentItemMetadata | null {
        return this.currentItem?.metadata ?? null;
    }

    /** An identifier that changes with the artwork, or null when the metadata shows no sign of artwork. */
    get artworkId(): string | null {
        const metadata = this.currentItemMetadata;

        if (!metadata) {
            return null;
        }

        if (!metadata.artworkAvailable && !metadata.artworkURL && !metadata.artworkIdentifier) {
            return null;
        }

        if (metadata.artworkIdentifier) {
            return metadata.artworkIdentifier;
        }

        if (metadata.contentIdentifier) {
            return metadata.contentIdentifier;
        }

        return this.currentItem?.identifier ?? null;
    }

    /**
     * The artwork URL of the current item, from the metadata `artworkURL`, the remote artworks or
     * the artwork identifier as a URL template, in that order.
     *
     * @param width - The width of the box the image fits in, in pixels; only a template uses it.
     * @param height - The height of that box; -1 takes the width. The image keeps its aspect ratio.
     */
    artworkUrl(width: number = 600, height: number = -1): string | null {
        const metadata = this.currentItemMetadata;

        if (metadata?.artworkURL) {
            return convertArtworkUrl(metadata.artworkURL);
        }

        const item = this.currentItem;

        if (item?.remoteArtworks.length > 0 && item.remoteArtworks[0].artworkURLString) {
            return convertArtworkUrl(item.remoteArtworks[0].artworkURLString);
        }

        if (!metadata?.artworkIdentifier) {
            return null;
        }

        // The image server refuses a size above 10000, so a missing side takes the other one.
        const boxWidth = width >= 1 ? width : height >= 1 ? height : 600;
        const boxHeight = height >= 1 ? height : boxWidth;

        const url = artworkTemplate(metadata.artworkIdentifier)
            .replace('{w}', String(boxWidth))
            .replace('{h}', String(boxHeight))
            .replace('{c}', 'bb')
            .replace('{f}', 'jpg');

        if (url.startsWith('http://') || url.startsWith('https://')) {
            return url;
        }

        return null;
    }

    /** The image bytes embedded in the current item, or null. */
    get currentItemArtwork(): Uint8Array | null {
        const item = this.currentItem;

        if (!item) {
            return null;
        }

        if (item.artworkData?.byteLength > 0) {
            return item.artworkData;
        }

        if (item.dataArtworks.length > 0 && item.dataArtworks[0].imageData?.byteLength > 0) {
            return item.dataArtworks[0].imageData;
        }

        return null;
    }

    /** The artwork URL at 600 pixels wide, or null. */
    get currentItemArtworkUrl(): string | null {
        return this.artworkUrl();
    }

    get currentItemLyrics(): Proto.LyricsItem | null {
        return this.currentItem?.lyrics ?? null;
    }

    /** The audio and subtitle groups of the current item; empty until a queue request asked for them. */
    get availableLanguageOptions(): Proto.LanguageOptionGroup[] {
        return this.currentItem?.availableLanguageOptions ?? [];
    }

    /** The audio track and subtitles the current item plays with now. */
    get currentLanguageOptions(): Proto.LanguageOption[] {
        return this.currentItem?.currentLanguageOptions ?? [];
    }

    get #additionalMetadata(): AdditionalMetadata | null {
        return decodeAdditionalMetadata(this.currentItemMetadata?.nowPlayingInfoData);
    }

    readonly #identifier: string;
    readonly #displayName: string;
    #nowPlayingInfo: Proto.NowPlayingInfo | null = null;
    #playbackQueue: Proto.PlaybackQueue | null = null;
    #playbackState: Proto.PlaybackState_Enum;
    #playbackStateTimestamp: number = 0;
    #supportedCommands: Proto.CommandInfo[] = [];

    constructor(identifier: string, displayName: string) {
        this.#identifier = identifier;
        this.#displayName = displayName;
        this.#playbackState = Proto.PlaybackState_Enum.Unknown;
    }

    findCommand(command: Proto.Command): Proto.CommandInfo | null {
        return findCommandInfo(this.#supportedCommands, command);
    }

    /** Whether the command is in the list and not disabled. */
    isCommandSupported(command: Proto.Command): boolean {
        const info = this.findCommand(command);

        return info != null && info.enabled !== false;
    }

    setNowPlayingInfo(nowPlayingInfo: Proto.NowPlayingInfo): void {
        this.#nowPlayingInfo = nowPlayingInfo;
    }

    /**
     * Replaces the queue. An item that was already in the queue keeps the assets the new queue
     * leaves out, because a request for metadata only would otherwise erase the artwork and lyrics
     * of the current item.
     */
    setPlaybackQueue(playbackQueue: Proto.PlaybackQueue): void {
        const previous = this.#playbackQueue?.contentItems ?? [];

        for (const item of playbackQueue.contentItems) {
            const existing = item.identifier ? previous.find(contentItem => contentItem.identifier === item.identifier) : undefined;

            if (existing) {
                keepAssets(item, existing);
            }
        }

        this.#playbackQueue = playbackQueue;
    }

    /** Ignores an update with a timestamp older than the current one, so stale state never wins. */
    setPlaybackState(playbackState: Proto.PlaybackState_Enum, playbackStateTimestamp: number): void {
        if (playbackStateTimestamp < this.#playbackStateTimestamp) {
            return;
        }

        this.#playbackState = playbackState;
        this.#playbackStateTimestamp = playbackStateTimestamp;
    }

    setSupportedCommands(supportedCommands: Proto.CommandInfo[]): void {
        this.#supportedCommands = supportedCommands;
    }

    /** Merges the fields an update carries into the queue item with the same identifier. */
    updateContentItem(item: Proto.ContentItem): void {
        if (!this.#playbackQueue) {
            return;
        }

        const existing = this.#playbackQueue.contentItems.find(contentItem => contentItem.identifier === item.identifier);

        if (!existing) {
            return;
        }

        if (item.metadata != null && existing.metadata != null) {
            for (const [key, value] of Object.entries(item.metadata)) {
                if (value != null && !key.startsWith('$')) {
                    (existing.metadata as any)[key] = value;
                }
            }
        } else if (item.metadata != null) {
            existing.metadata = item.metadata;
        }

        if (item.artworkData != null) {
            existing.artworkData = item.artworkData;
        }

        if (item.dataArtworks.length > 0) {
            existing.dataArtworks = item.dataArtworks;
        }

        if (item.remoteArtworks.length > 0) {
            existing.remoteArtworks = item.remoteArtworks;
        }

        // Protobuf creates empty repeated fields even when an update only contains metadata.
        if (item.animatedArtworks.length > 0) {
            existing.animatedArtworks = item.animatedArtworks;
        }

        if (item.availableAnimatedArtworkFormats.length > 0) {
            existing.availableAnimatedArtworkFormats = item.availableAnimatedArtworkFormats;
        }

        if (item.animatedArtworkPreviewFrames.length > 0) {
            existing.animatedArtworkPreviewFrames = item.animatedArtworkPreviewFrames;
        }

        if (item.availableLanguageOptions.length > 0) {
            existing.availableLanguageOptions = item.availableLanguageOptions;
        }

        if (item.currentLanguageOptions.length > 0) {
            existing.currentLanguageOptions = item.currentLanguageOptions;
        }

        if (item.lyrics != null) {
            existing.lyrics = item.lyrics;
        }

        if (item.info != null) {
            existing.info = item.info;
        }
    }
}
