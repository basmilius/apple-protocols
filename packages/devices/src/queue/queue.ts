import { EventEmitter } from 'node:events';
import { type Client, type MediaRemote, type MediaRemoteState, Proto, SendCommandError } from '@apple-protocols/airplay/mrp';
import { CommandRefusedError, UnavailableError } from '../errors';
import { mediaKindOf } from '../nowPlaying/snapshot';
import type { QueueCommand, QueueEndAction, QueueItem, QueuePosition, QueueRange } from '../types';

export type QueueEventMap = {
    /** The items differ from the last list this object announced. */
    change: [items: readonly QueueItem[]];
};

/**
 * The playback queue of the now-playing app around the current item. `items` holds what the last
 * `refresh()` returned; once a consumer refreshed, a new current item refreshes the same range
 * again. The items outlive the sessions: a reconnect that finds the same queue emits nothing.
 *
 * Each command throws an `UnavailableError` when the now-playing app does not list it, and a
 * `CommandRefusedError` when the device refuses it. After a command the queue refreshes itself.
 */
export interface QueueControl extends EventEmitter<QueueEventMap> {
    /** The queue as the last refresh returned it; empty before the first one. */
    readonly items: readonly QueueItem[];

    /** What the app does once the queue runs out, null when it does not say. */
    readonly endAction: QueueEndAction | null;

    /** The end actions the app accepts; empty when it does not say. */
    readonly supportedEndActions: readonly QueueEndAction[];

    /** Checks whether the now-playing app lists the command. */
    supports(command: QueueCommand): boolean;

    /** Asks the device for the items around the current one and returns them. */
    refresh(range?: QueueRange): Promise<readonly QueueItem[]>;

    /** Jumps to a queue item. */
    play(id: string): Promise<void>;

    remove(id: string): Promise<void>;

    /**
     * Moves an item next to another one. The device takes only an item to place it after, so
     * `before` needs the item in front of the target among {@link items}.
     */
    move(id: string, position: QueuePosition): Promise<void>;

    /** Removes every item after the current one. */
    clearUpNext(): Promise<void>;

    setEndAction(action: QueueEndAction): Promise<void>;
}

const DEFAULT_RANGE: Required<QueueRange> = {before: 0, after: 10};

const COMMANDS: Record<QueueCommand, Proto.Command> = {
    play: Proto.Command.PlayItemInPlaybackQueue,
    remove: Proto.Command.RemoveFromPlaybackQueue,
    move: Proto.Command.ReorderPlaybackQueue,
    clearUpNext: Proto.Command.ClearUpNextQueue,
    endAction: Proto.Command.ChangeQueueEndAction
};

const END_ACTIONS: Record<QueueEndAction, Proto.QueueEndAction_Enum> = {
    clear: Proto.QueueEndAction_Enum.ClearAction,
    none: Proto.QueueEndAction_Enum.None,
    reset: Proto.QueueEndAction_Enum.Reset,
    autoplay: Proto.QueueEndAction_Enum.AutoPlay
};

function endActionOf(action: Proto.QueueEndAction_Enum): QueueEndAction | null {
    return (Object.keys(END_ACTIONS) as QueueEndAction[]).find(name => END_ACTIONS[name] === action) ?? null;
}

function toItems(queue: Proto.PlaybackQueue | null): readonly QueueItem[] {
    const contentItems = queue?.contentItems ?? [];

    // A window that starts before the current item has a negative location; the current item sits at its absolute value.
    const current = contentItems[Math.abs(queue?.location ?? 0)] ? Math.abs(queue.location) : 0;

    return contentItems.map((item, index) => {
        const metadata = item.metadata;

        return {
            id: item.identifier,
            title: metadata?.title ?? '',
            artist: metadata?.trackArtistName ?? '',
            album: metadata?.albumName ?? '',
            albumArtist: metadata?.albumArtistName ?? '',
            duration: metadata?.duration ?? 0,
            kind: mediaKindOf(metadata?.mediaType),
            isExplicit: metadata?.isExplicitItem ?? false,
            contentIdentifier: metadata?.contentIdentifier ?? '',
            isCurrent: index === current
        };
    });
}

function sameItems(a: readonly QueueItem[], b: readonly QueueItem[]): boolean {
    return JSON.stringify(a) === JSON.stringify(b);
}

function checkCount(value: number, name: string): number {
    if (!Number.isInteger(value) || value < 0) {
        throw new RangeError(`The queue range needs a whole number of items ${name} the current one.`);
    }

    return value;
}

export class QueueController extends EventEmitter<QueueEventMap> implements QueueControl {
    get items(): readonly QueueItem[] {
        return this.#items;
    }

    get endAction(): QueueEndAction | null {
        const info = this.#endActionInfo();

        return info && Object.hasOwn(info, 'currentQueueEndAction') ? endActionOf(info.currentQueueEndAction) : null;
    }

    get supportedEndActions(): readonly QueueEndAction[] {
        return (this.#endActionInfo()?.supportedQueueEndActions ?? []).map(endActionOf).filter(action => action !== null);
    }

    readonly #remote: () => MediaRemote | undefined;
    readonly #state: MediaRemoteState;
    #currentId: string | null = null;
    #items: readonly QueueItem[] = [];

    /** The range of the last refresh; a new current item refreshes it again. Null until a consumer refreshed. */
    #range: Required<QueueRange> | null = null;

    #refreshing?: Promise<readonly QueueItem[]>;

    constructor(state: MediaRemoteState, remote: () => MediaRemote | undefined) {
        super();

        this.#remote = remote;
        this.#state = state;

        state.on('nowPlayingChanged', client => this.#onNowPlayingChanged(client));
    }

    supports(command: QueueCommand): boolean {
        return this.#state.nowPlayingClient?.isCommandSupported(COMMANDS[command]) ?? false;
    }

    async refresh(range: QueueRange = {}): Promise<readonly QueueItem[]> {
        const before = checkCount(range.before ?? DEFAULT_RANGE.before, 'before');
        const after = checkCount(range.after ?? DEFAULT_RANGE.after, 'after');

        this.#require();
        this.#range = {before, after};

        return await this.#refresh();
    }

    async play(id: string): Promise<void> {
        await this.#send('play', commands => commands.playItemInPlaybackQueue(id));
    }

    async remove(id: string): Promise<void> {
        await this.#send('remove', commands => commands.removeFromPlaybackQueue(id));
    }

    async move(id: string, position: QueuePosition): Promise<void> {
        const after = 'after' in position ? position.after : this.#itemBefore(position.before);

        if (after === id) {
            throw new RangeError('An item cannot move next to itself.');
        }

        await this.#send('move', commands => commands.reorderPlaybackQueue(id, after));
    }

    async clearUpNext(): Promise<void> {
        await this.#send('clearUpNext', commands => commands.clearUpNextQueue());
    }

    async setEndAction(action: QueueEndAction): Promise<void> {
        const supported = this.supportedEndActions;

        if (supported.length > 0 && !supported.includes(action)) {
            throw new UnavailableError('queue', 'unsupported', `The now-playing app does not accept the end action ${action}.`);
        }

        await this.#send('endAction', commands => commands.changeQueueEndAction(END_ACTIONS[action]));
    }

    /** Forgets the announced items and the range, as for a new device. A disconnect calls it first. */
    reset(): void {
        this.#currentId = null;
        this.#items = [];
        this.#range = null;
    }

    #endActionInfo(): Proto.CommandInfo | null {
        return this.#state.nowPlayingClient?.findCommand(Proto.Command.ChangeQueueEndAction) ?? null;
    }

    /** Returns the id of the item in front of `id` among the known items. */
    #itemBefore(id: string): string {
        const index = this.#items.findIndex(item => item.id === id);

        if (index < 1) {
            throw new RangeError(`The item in front of ${id} is unknown; refresh with a range that holds it.`);
        }

        return this.#items[index - 1].id;
    }

    #onNowPlayingChanged(client: Client | null): void {
        const currentId = client?.currentItem?.identifier || null;

        if (currentId === null || currentId === this.#currentId) {
            return;
        }

        this.#currentId = currentId;

        if (this.#range && this.#remote()) {
            this.#refresh().catch(() => undefined);
        }
    }

    /** Runs the refreshes one after the other, so an older reply never overwrites a newer one. */
    #refresh(): Promise<readonly QueueItem[]> {
        const previous = this.#refreshing?.catch(() => undefined) ?? Promise.resolve();
        const refreshing = previous.then(() => this.#fetch());

        this.#refreshing = refreshing;

        return refreshing;
    }

    async #fetch(): Promise<readonly QueueItem[]> {
        const range = this.#range ?? DEFAULT_RANGE;
        const queue = await this.#require().playbackQueue.requestWindow(-range.before, range.before + 1 + range.after);
        const items = toItems(queue);

        if (!sameItems(this.#items, items)) {
            this.#items = items;
            this.emit('change', items);
        }

        return items;
    }

    #require(): MediaRemote {
        const remote = this.#remote();

        if (!remote) {
            throw new UnavailableError('queue', 'disconnected');
        }

        return remote;
    }

    /**
     * Sends a queue command when the now-playing app lists it, turns a refusal into a
     * {@link CommandRefusedError} and refreshes the queue afterwards.
     */
    async #send(command: QueueCommand, send: (commands: MediaRemote['commands']) => Promise<void>): Promise<void> {
        const remote = this.#require();

        if (!this.supports(command)) {
            throw new UnavailableError('queue', 'unsupported', `The now-playing app does not accept the queue command ${command}.`);
        }

        try {
            await send(remote.commands);
        } catch (err) {
            if (err instanceof SendCommandError) {
                throw CommandRefusedError.from(err);
            }

            throw err;
        }

        await this.#refresh().catch(() => undefined);
    }
}
