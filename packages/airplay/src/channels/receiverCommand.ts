/**
 * What a receiver asks the sender of a stream, for example after a tap on a HomePod or a voice
 * command. The receiver keeps playing what it gets; the sender decides what to do.
 */
export type ReceiverCommand =
    | {readonly type: 'play' | 'pause' | 'togglePlayPause' | 'stop' | 'next' | 'previous'}
    /** `seconds` stays out when the receiver names no interval. */
    | {readonly type: 'skipForward' | 'skipBackward'; readonly seconds?: number}
    /** The receiver's own volume changed, from 0 to 1. */
    | {readonly type: 'volume'; readonly level: number};

/** The four character code in `value`. */
const COMMANDS: Readonly<Record<string, Exclude<ReceiverCommand['type'], 'volume'>>> = {
    play: 'play',
    paus: 'pause',
    plps: 'togglePlayPause',
    stop: 'stop',
    nitm: 'next',
    pitm: 'previous',
    skpf: 'skipForward',
    skpb: 'skipBackward'
};

/** Reads the body of a `sendMediaRemoteCommand`; null for any other request and for a command without a name here. */
export function parseReceiverCommand(body: Record<string, unknown>): ReceiverCommand | null {
    if (body.type !== 'sendMediaRemoteCommand' || typeof body.value !== 'string') {
        return null;
    }

    const params = (body.params ?? {}) as Record<string, unknown>;

    if (body.value === 'dvlc') {
        const level = Number(params.volume ?? body.volume);

        return Number.isFinite(level) ? {type: 'volume', level} : null;
    }

    const type = Object.hasOwn(COMMANDS, body.value) ? COMMANDS[body.value] : undefined;

    if (!type) {
        return null;
    }

    if (type === 'skipForward' || type === 'skipBackward') {
        const seconds = Number(params.kMRMediaRemoteOptionSkipInterval);

        return Number.isFinite(seconds) ? {type, seconds} : {type};
    }

    return {type};
}
