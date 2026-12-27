import { EventEmitter } from 'node:events';
import { ConnectionClosedError, type Logger, PlaybackError, SetupError } from '@apple-protocols/core';
import type { ReceiverCommand } from '../channels/receiverCommand';
import { AUDIO_BYTES_PER_CHANNEL, AUDIO_CHANNELS, AUDIO_FRAMES_PER_PACKET, AUDIO_SAMPLE_RATE } from '../const';
import { type AirPlaySession, type AudioLink, openAudioLink } from '../session';
import { streamWithTiming } from './pacing';
import type { AudioSource } from './source';
import { AudioSourceSession } from './sourceSession';
import { type AudioAnchor, type AudioStreamJoin, type AudioStreamStats, checkRedundancy, GROUP_LATENCY, takeAnchor } from './stream';

/** A fresh audio session starts silent, so a member gets an audible volume. */
const DEFAULT_VOLUME_DB = -20;

const PACKET_SIZE = AUDIO_FRAMES_PER_PACKET * AUDIO_CHANNELS * AUDIO_BYTES_PER_CHANNEL;

export type GroupAudioMemberOptions = {
    readonly session: AirPlaySession;

    /** Stream volume in dB, -144 (silent) to 0; -20 when omitted. */
    readonly volumeDb?: number;
};

export type GroupAudioOptions = {
    /** The redundancy of every member's stream, 0 to 7, as in `streamAudio()`; 0 when omitted. */
    readonly redundancy?: number;

    /** Stops the group when aborted, as {@link GroupAudioPlayback.stop} does. */
    readonly signal?: AbortSignal;
};

/** `joining` while the member's connection, SETUP and FLUSH are underway; `playing` once it gets audio. */
export type GroupAudioMemberState = 'joining' | 'playing';

export type GroupAudioMember = {
    readonly session: AirPlaySession;
    readonly state: GroupAudioMemberState;

    /** The counters of the member's stream; null while it joins. */
    readonly stats: AudioStreamStats | null;
};

export type GroupAudioEventMap = {
    /** A member left the group: removed without an error, or failed with one. The other members keep playing. */
    memberEnded: [session: AirPlaySession, error?: Error];

    /** A member passed on a command, such as a tap on a HomePod. The group itself does not react. */
    command: [session: AirPlaySession, command: ReceiverCommand];
};

/** Package-internal: opens the connection of a member and prepares its stream to join the group. */
export type OpenGroupMember = (session: AirPlaySession, options: GroupMemberLink, join: AudioStreamJoin) => Promise<AudioLink>;

/** Package-internal: what a member's connection opens with. */
export type GroupMemberLink = {
    readonly volumeDb: number;
    readonly redundancy: number;
    readonly signal: AbortSignal;
    onCommand(command: ReceiverCommand): void;
};

type Member = {
    readonly session: AirPlaySession;
    readonly abort: AbortController;
    volumeDb: number;
    link?: AudioLink;

    /** Whether the next packet of this member sets the RTP marker bit. */
    marker: boolean;
};

/** Package-internal: how {@link startGroup} waits for the first members without a public method for it. */
const starts = new WeakMap<GroupAudioPlayback, Promise<void>>();

/**
 * Streams one source to several receivers in sync. Every member gets a connection of its own with
 * its own format, encryption and retransmissions, while the group reads the source once per packet
 * and sends it to every member with the same RTP timestamps. One anchor and one latency hold for
 * the whole group, so each sync packet describes the same local moment on the clock of its own
 * receiver: PTP through that receiver's timeline, NTP through the shared timing server.
 *
 * Resolves once at least one member plays; a member that failed to join is reported through
 * `memberEnded` right after. Every member's session needs timing (PTP or NTP).
 *
 * @throws {SetupError} When a session has no timing, or the list is empty or holds a session twice.
 * @throws {ConnectionClosedError} When the signal aborted before a member joined.
 * @throws {RangeError} When `redundancy` is not a whole number from 0 to 7.
 */
export async function streamAudioGroup(source: AudioSource, members: readonly GroupAudioMemberOptions[], options: GroupAudioOptions = {}): Promise<GroupAudioPlayback> {
    return await startGroup(source, members, options, openMember);
}

/** Package-internal: {@link streamAudioGroup} with the way members connect passed in. */
export async function startGroup(source: AudioSource, members: readonly GroupAudioMemberOptions[], options: GroupAudioOptions, open: OpenGroupMember): Promise<GroupAudioPlayback> {
    const sessions = new Set(members.map(member => member.session));

    if (members.length === 0 || sessions.size !== members.length) {
        await source.stop();

        throw new SetupError('A group stream needs at least one member and every session at most once.');
    }

    try {
        checkRedundancy(options.redundancy);
        members.forEach(member => assertTiming(member.session));
    } catch (err) {
        await source.stop();

        throw err;
    }

    const group = new GroupAudioPlayback(source, members, options, open);

    await starts.get(group);

    return group;
}

/**
 * One source playing on a group of receivers; created by {@link streamAudioGroup}. It ends when
 * the source runs out, on {@link stop}, or once the last member is gone.
 */
export class GroupAudioPlayback extends EventEmitter<GroupAudioEventMap> {
    /**
     * Settles when the group ended. Resolves once the source ran out and every member got its
     * padding and TEARDOWN, or the last member was removed. Rejects on {@link stop}, on the signal,
     * when the source failed, or with the error of the last member that failed.
     */
    get ended(): Promise<void> {
        return this.#ended;
    }

    /** The members in the order they joined. */
    get members(): readonly GroupAudioMember[] {
        return [...this.#members.values()].map(member => ({
            session: member.session,
            state: member.link ? 'playing' : 'joining',
            stats: member.link?.stream.stats ?? null
        }));
    }

    /** Aborts when the group ended. */
    get signal(): AbortSignal {
        return this.#controller.signal;
    }

    readonly #controller: AbortController = new AbortController();
    readonly #logger: Logger;
    readonly #members: Map<AirPlaySession, Member> = new Map();
    readonly #open: OpenGroupMember;
    readonly #redundancy: number;
    readonly #source: AudioSourceSession;
    #anchor?: AudioAnchor;
    #ended: Promise<void>;
    #failure?: Error;
    #finishing: boolean = false;

    /** RTP time of the next packet, the same for every member. */
    #position: number = 0;

    /** Use {@link streamAudioGroup}. */
    constructor(source: AudioSource, members: readonly GroupAudioMemberOptions[], options: GroupAudioOptions, open: OpenGroupMember) {
        super();

        this.#logger = members[0].session.context.logger;
        this.#open = open;
        this.#redundancy = options.redundancy ?? 0;
        this.#source = new AudioSourceSession(source);

        options.signal?.addEventListener('abort', () => this.stop(), {once: true, signal: this.#controller.signal});

        const start = this.#start(members, options.signal);

        // The constructor's caller awaits the start; a failed start never yields a group to listen to.
        start.catch(() => undefined);
        starts.set(this, start);
    }

    /**
     * Adds a receiver while the group plays. It joins at the running RTP position with the group's
     * anchor: FLUSH with that position, then the marker bit on its first packet.
     *
     * @throws {SetupError} When the session has no timing or a SETUP fails.
     * @throws {ConnectionClosedError} When the group ended, or the member was removed while it joined.
     */
    async add(member: GroupAudioMemberOptions): Promise<void> {
        if (this.#controller.signal.aborted || this.#finishing) {
            throw new ConnectionClosedError('This group stream has ended.');
        }

        if (this.#members.has(member.session)) {
            throw new SetupError('This session is already a member of the group.');
        }

        assertTiming(member.session);

        await this.#join(member);
    }

    /** Sends TEARDOWN to one member and closes its connection; the others keep playing. */
    async remove(session: AirPlaySession): Promise<void> {
        const member = this.#members.get(session);

        if (!member) {
            return;
        }

        this.#members.delete(session);

        if (!member.link) {
            // Cancels the join. On a member that plays, the abort would close its connection before the TEARDOWN.
            member.abort.abort();
        } else {
            try {
                await member.link.stream.teardown();
            } catch (err) {
                this.#logger.warn('[group]', 'TEARDOWN of a member failed', err);
            } finally {
                closeLink(member.link);
            }
        }

        this.emit('memberEnded', session);
        this.#afterLeave();
    }

    /**
     * Sets the stream volume of one member. A member that still joins gets it once it plays.
     *
     * @param volumeDb - -144 (silent) to 0.
     * @throws {PlaybackError} When the session is not a member.
     */
    async setVolume(session: AirPlaySession, volumeDb: number): Promise<void> {
        const member = this.#members.get(session);

        if (!member) {
            throw new PlaybackError('This session is not a member of the group.');
        }

        member.volumeDb = volumeDb;

        if (member.link) {
            await member.link.session.control.setParameter('volume', String(volumeDb));
        }
    }

    /** Stops the source and closes every member's connection, without TEARDOWN. */
    stop(): void {
        this.#failure ??= new ConnectionClosedError('The group stream was stopped.');
        this.#controller.abort();
        this.#closeAll();
        void this.#source.stop().catch(error => this.#logger.error('[group]', 'Audio source cleanup failed', error));
    }

    async #start(members: readonly GroupAudioMemberOptions[], signal?: AbortSignal): Promise<void> {
        if (signal?.aborted) {
            this.stop();
        }

        const results = await Promise.allSettled(members.map(member => this.#join(member)));

        if (this.#members.size === 0) {
            const failed = results.find(result => result.status === 'rejected');

            this.stop();

            throw signal?.aborted || !failed ? new ConnectionClosedError('Audio stream cancelled.') : failed.reason;
        }

        this.#ended = this.#run();

        // Nobody may be waiting yet when streaming fails; `ended` still rejects for whoever looks.
        this.#ended.catch(() => undefined);

        // Reported after the caller got the group and could attach a listener.
        setImmediate(() => results.forEach((result, index) => {
            if (result.status === 'rejected') {
                this.emit('memberEnded', members[index].session, result.reason);
            }
        }));
    }

    /** Opens, sets up and prepares one member; it gets audio from the next packet on. */
    async #join(options: GroupAudioMemberOptions): Promise<void> {
        const volumeDb = options.volumeDb ?? DEFAULT_VOLUME_DB;

        const member: Member = {
            session: options.session,
            abort: new AbortController(),
            volumeDb,
            marker: true
        };

        this.#members.set(member.session, member);

        const join: AudioStreamJoin = {
            rtpTime: () => this.#position,
            latency: GROUP_LATENCY
        };

        let link: AudioLink;

        try {
            link = await this.#open(member.session, {
                volumeDb,
                redundancy: this.#redundancy,
                onCommand: command => this.emit('command', member.session, command),
                signal: AbortSignal.any([member.abort.signal, this.#controller.signal])
            }, join);
        } catch (err) {
            if (this.#members.get(member.session) === member) {
                this.#members.delete(member.session);
            }

            throw err;
        }

        if (this.#members.get(member.session) !== member || this.#finishing) {
            closeLink(link);
            this.#members.delete(member.session);

            throw new ConnectionClosedError('The member left the group while it joined.');
        }

        member.link = link;

        if (link.session.signal.aborted) {
            this.#lost(member, link.session.signal.reason);

            throw link.session.signal.reason;
        }

        link.session.signal.addEventListener('abort', () => this.#lost(member, link.session.signal.reason), {once: true, signal: this.#controller.signal});

        if (this.#anchor) {
            link.stream.sync(this.#anchor);
        }

        if (member.volumeDb !== volumeDb) {
            await this.setVolume(member.session, member.volumeDb);
        }
    }

    async #run(): Promise<void> {
        try {
            await this.#source.start();

            this.#anchor = takeAnchor(this.#position);

            for (const member of this.#members.values()) {
                member.link?.stream.sync(this.#anchor);
            }

            this.#logger.info('[group]', `Streaming to ${this.#members.size} receiver(s)...`);

            const packetCount = await streamWithTiming(() => this.#sendPacket(), {
                sampleRate: AUDIO_SAMPLE_RATE,
                logger: this.#logger,
                logPrefix: '[group]'
            });

            if (this.#failure) {
                throw this.#failure;
            }

            if (this.#members.size === 0) {
                return;
            }

            this.#logger.info('[group]', `Group stream finished, sent ${packetCount} packets`);
            this.#finishing = true;

            // Padding and TEARDOWN per member; a member that fails here no longer counts as lost.
            const finishing = [...this.#members.values()].map(async member => {
                if (!member.link) {
                    member.abort.abort();

                    return;
                }

                try {
                    await member.link.stream.finish();
                } catch (err) {
                    this.#logger.warn('[group]', 'Finishing a member failed', err);
                }
            });

            await Promise.all(finishing);
        } finally {
            this.#controller.abort();
            this.#closeAll();
            await this.#source.stop();
        }
    }

    /** Closes every member's connection; the members are gone before their sessions close, so none counts as lost. */
    #closeAll(): void {
        const members = [...this.#members.values()];

        this.#members.clear();

        for (const member of members) {
            member.abort.abort();

            if (member.link) {
                closeLink(member.link);
            }
        }
    }

    /** Reads one packet from the source and sends it to every member that plays, at the same RTP time. */
    async #sendPacket(): Promise<number> {
        if (this.#source.stopped || this.#members.size === 0) {
            return 0;
        }

        let frames = await this.#source.readFrames(AUDIO_FRAMES_PER_PACKET);

        if (!frames || frames.length === 0 || this.#members.size === 0) {
            return 0;
        }

        if (frames.length < PACKET_SIZE) {
            const padded = Buffer.alloc(PACKET_SIZE, 0);

            frames.copy(padded);
            frames = padded;
        }

        const rtpTime = this.#position;
        const playing = [...this.#members.values()].filter(member => member.link);

        this.#position = (this.#position + AUDIO_FRAMES_PER_PACKET) >>> 0;

        await Promise.all(playing.map(member => this.#send(member, frames, rtpTime)));

        return AUDIO_FRAMES_PER_PACKET;
    }

    async #send(member: Member, frames: Buffer, rtpTime: number): Promise<void> {
        const marker = member.marker;

        member.marker = false;

        try {
            await member.link.stream.sendFrameData(frames, rtpTime, marker);
        } catch (err) {
            this.#lost(member, err instanceof Error ? err : new PlaybackError(String(err)));
        }
    }

    /** A member whose connection closed or whose stream failed leaves alone. After the last packet every connection closes. */
    #lost(member: Member, error: Error): void {
        if (this.#finishing || this.#members.get(member.session) !== member) {
            return;
        }

        this.#members.delete(member.session);
        member.abort.abort();

        if (member.link) {
            closeLink(member.link);
        }

        this.#logger.warn('[group]', 'A member left the group', error);
        this.emit('memberEnded', member.session, error);

        if (this.#members.size === 0) {
            this.#failure ??= error;
        }

        this.#afterLeave();
    }

    /** Ends the group once its last member is gone. */
    #afterLeave(): void {
        if (this.#members.size > 0 || this.#finishing) {
            return;
        }

        void this.#source.stop().catch(error => this.#logger.error('[group]', 'Audio source cleanup failed', error));
    }
}

async function openMember(session: AirPlaySession, options: GroupMemberLink, join: AudioStreamJoin): Promise<AudioLink> {
    const {signal} = options;
    const link = await openAudioLink(session, options);

    try {
        await link.stream.setup();
        await link.stream.prepare(link.session.target.address, join);

        return link;
    } catch (err) {
        closeLink(link);

        throw signal.aborted ? new ConnectionClosedError('Audio stream cancelled.') : err;
    }
}

function closeLink(link: AudioLink): void {
    link.stream.close();
    void link.session.close();
}

/** @throws {SetupError} When the session has no timing to announce. */
function assertTiming(session: AirPlaySession): void {
    if (session.timingProtocol === 'none') {
        throw new SetupError('Streaming audio needs timing; pass `ptp` or `timing` to connect().');
    }
}
