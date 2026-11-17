import type { DescExtension } from '@bufbuild/protobuf';
import { CommandError } from '@apple-protocols/core';
import type { DataChannel } from '../channels/data';
import type { LanguageOptionFields } from './languageOption';
import * as Messages from './messages';
import * as Proto from './proto';

/**
 * Milliseconds a command waits for its result. The Music app on tvOS answers Play after about
 * 9 s while playback starts within a second, and the receiver handles commands one at a time.
 */
const COMMAND_TIMEOUT = 15_000;

/** The receiver refused a SendCommand. */
export class SendCommandError extends CommandError {
    readonly sendError: Proto.SendError_Enum;

    /** The first status of a handler that did not succeed, `Success` when every handler did. */
    readonly handlerReturnStatus: Proto.HandlerReturnStatus_Enum;

    /** The receiver's own words for the send error, when it gave them. */
    readonly description: string | null;

    constructor(sendError: Proto.SendError_Enum, handlerReturnStatus: Proto.HandlerReturnStatus_Enum, description: string | null = null) {
        super(`SendCommand failed: sendError=${Proto.SendError_Enum[sendError] ?? sendError}, handlerReturnStatus=${Proto.HandlerReturnStatus_Enum[handlerReturnStatus] ?? handlerReturnStatus}${description ? ` (${description})` : ''}`);
        this.name = 'SendCommandError';
        this.sendError = sendError;
        this.handlerReturnStatus = handlerReturnStatus;
        this.description = description;
    }

    /**
     * Reads the refusal from a result, or returns null when the command went through. A receiver
     * reports in the top level fields, in the nested command result, or in both.
     */
    static from(result: Proto.SendCommandResultMessage): SendCommandError | null {
        const nested = result.commandResult;
        const sendError = result.sendError !== Proto.SendError_Enum.NoError
            ? result.sendError
            : nested?.sendError ?? Proto.SendError_Enum.NoError;

        if (sendError === Proto.SendError_Enum.NoError) {
            return null;
        }

        // Both lists use the same status codes.
        const statuses: number[] = [
            ...result.handlerReturnStatus,
            ...(nested?.statuses ?? []).map(status => status.statusCode)
        ];

        const status = statuses.find(code => code !== Proto.HandlerReturnStatus_Enum.Success) ?? Proto.HandlerReturnStatus_Enum.Success;
        const description = nested?.sendErrorDescription || nested?.error?.localizedDescription || null;

        return new SendCommandError(sendError, status, description);
    }
}

/**
 * Playback commands to the now-playing app, each a SEND_COMMAND exchange. A result with a send
 * error throws {@link SendCommandError}; a reply without a result counts as success.
 */
export class Commands {
    readonly #channel: DataChannel;

    constructor(channel: DataChannel) {
        this.#channel = channel;
    }

    /** @throws {SendCommandError} When the receiver reports a send error. */
    async send(command: Proto.Command, options?: Proto.CommandOptions): Promise<Proto.SendCommandResultMessage | undefined> {
        return await this.#exchange(Messages.sendCommand(command, options));
    }

    async play(): Promise<void> {
        await this.send(Proto.Command.Play);
    }

    async pause(): Promise<void> {
        await this.send(Proto.Command.Pause);
    }

    async togglePlayPause(): Promise<void> {
        await this.send(Proto.Command.TogglePlayPause);
    }

    async stop(): Promise<void> {
        await this.send(Proto.Command.Stop);
    }

    async nextTrack(): Promise<void> {
        await this.send(Proto.Command.NextTrack);
    }

    async previousTrack(): Promise<void> {
        await this.send(Proto.Command.PreviousTrack);
    }

    /** @param interval - Seconds. */
    async skipForward(interval: number = 15): Promise<void> {
        await this.#exchange(Messages.sendCommandWithSkipInterval(Proto.Command.SkipForward, interval));
    }

    /** @param interval - Seconds. */
    async skipBackward(interval: number = 15): Promise<void> {
        await this.#exchange(Messages.sendCommandWithSkipInterval(Proto.Command.SkipBackward, interval));
    }

    /** @param position - Seconds from the start. */
    async seekToPosition(position: number): Promise<void> {
        await this.#exchange(Messages.sendCommandWithPlaybackPosition(Proto.Command.SeekToPlaybackPosition, position));
    }

    async setShuffleMode(mode: Proto.ShuffleMode_Enum): Promise<void> {
        await this.#exchange(Messages.sendCommandWithShuffleMode(Proto.Command.ChangeShuffleMode, mode));
    }

    async setRepeatMode(mode: Proto.RepeatMode_Enum): Promise<void> {
        await this.#exchange(Messages.sendCommandWithRepeatMode(Proto.Command.ChangeRepeatMode, mode));
    }

    /** @param rate - 1 is normal speed. */
    async changePlaybackRate(rate: number): Promise<void> {
        await this.#exchange(Messages.sendCommandWithPlaybackRate(Proto.Command.ChangePlaybackRate, rate));
    }

    async advanceShuffleMode(): Promise<void> {
        await this.send(Proto.Command.AdvanceShuffleMode);
    }

    async advanceRepeatMode(): Promise<void> {
        await this.send(Proto.Command.AdvanceRepeatMode);
    }

    async beginFastForward(): Promise<void> {
        await this.send(Proto.Command.BeginFastForward);
    }

    async endFastForward(): Promise<void> {
        await this.send(Proto.Command.EndFastForward);
    }

    async beginRewind(): Promise<void> {
        await this.send(Proto.Command.BeginRewind);
    }

    async endRewind(): Promise<void> {
        await this.send(Proto.Command.EndRewind);
    }

    async nextChapter(): Promise<void> {
        await this.send(Proto.Command.NextChapter);
    }

    async previousChapter(): Promise<void> {
        await this.send(Proto.Command.PreviousChapter);
    }

    async likeTrack(): Promise<void> {
        await this.send(Proto.Command.LikeTrack);
    }

    async dislikeTrack(): Promise<void> {
        await this.send(Proto.Command.DislikeTrack);
    }

    async bookmarkTrack(): Promise<void> {
        await this.send(Proto.Command.BookmarkTrack);
    }

    async addNowPlayingItemToLibrary(): Promise<void> {
        await this.send(Proto.Command.AddNowPlayingItemToLibrary);
    }

    /**
     * Sets or cancels the sleep timer of the now playing app.
     *
     * @param seconds - Duration until playback pauses, for stop mode 1.
     * @param stopMode - 0 cancels a running timer, 1 pauses after `seconds`, 2 at the end of the chapter, 3 at the end of the item.
     */
    async setSleepTimer(seconds: number, stopMode: number = 1): Promise<void> {
        await this.#exchange(Messages.sendCommandWithSleepTimer(seconds, stopMode));
    }

    /** @param contentItemId - The identifier of the queue item to remove. */
    async removeFromPlaybackQueue(contentItemId: string): Promise<void> {
        await this.#exchange(Messages.sendCommandWithContentItem(Proto.Command.RemoveFromPlaybackQueue, contentItemId));
    }

    /** @param contentItemId - The identifier of the queue item to play now. */
    async playItemInPlaybackQueue(contentItemId: string): Promise<void> {
        await this.#exchange(Messages.sendCommandWithContentItem(Proto.Command.PlayItemInPlaybackQueue, contentItemId));
    }

    /**
     * Moves a queue item.
     *
     * @param contentItemId - The identifier of the queue item to move.
     * @param insertAfterContentItemId - The identifier of the item it goes after.
     */
    async reorderPlaybackQueue(contentItemId: string, insertAfterContentItemId: string): Promise<void> {
        await this.#exchange(Messages.sendCommandWithContentItem(Proto.Command.ReorderPlaybackQueue, contentItemId, insertAfterContentItemId));
    }

    /** Removes every item after the current one. */
    async clearUpNextQueue(): Promise<void> {
        await this.send(Proto.Command.ClearUpNextQueue);
    }

    async changeQueueEndAction(action: Proto.QueueEndAction_Enum): Promise<void> {
        await this.#exchange(Messages.sendCommandWithQueueEndAction(action));
    }

    /** Turns on an audio track or subtitles of the current item, as one of its available language options. */
    async enableLanguageOption(option: LanguageOptionFields): Promise<void> {
        await this.#exchange(Messages.sendCommandWithLanguageOption(Proto.Command.EnableLanguageOption, option));
    }

    /** Turns off a language option the current item plays with, such as its subtitles. */
    async disableLanguageOption(option: LanguageOptionFields): Promise<void> {
        await this.#exchange(Messages.sendCommandWithLanguageOption(Proto.Command.DisableLanguageOption, option));
    }

    async #exchange(message: [Proto.ProtocolMessage, DescExtension]): Promise<Proto.SendCommandResultMessage | undefined> {
        const response = await this.#channel.exchange(message, COMMAND_TIMEOUT);
        let result: Proto.SendCommandResultMessage | undefined;

        try {
            result = Messages.getExtension(response, Proto.sendCommandResultMessage);
        } catch {
            return undefined;
        }

        if (!result) {
            return undefined;
        }

        const error = SendCommandError.from(result);

        if (error) {
            throw error;
        }

        return result;
    }
}
