import { EventEmitter } from 'node:events';
import { type AirPlaySession, type AudioSource, type GroupAudioPlayback, type ReceiverCommand, streamAudioGroup as streamAirPlayGroup } from '@apple-protocols/airplay';
import { ConnectionClosedError, PlaybackError, SetupError } from '@apple-protocols/core';
import type { AppleDevice } from '../device/device';
import { openReceiverGroupSession, Receiver } from '../device/receiver';
import { requireSession, UnavailableError } from '../errors';
import { claimAudio, releaseAudio } from './claim';
import { DEFAULT_VOLUME_DB, type MediaPlayback, toDecibels } from './media';
import { prepareMedia } from './prepare';

/** A device that can be a member of a group stream. */
export type GroupDevice = AppleDevice | Receiver;

export type StreamAudioGroupOptions = {
    /** The start volume of every member from 0 to 1, as in `streamAudio()`; -20 dB when omitted. */
    readonly volume?: number;

    /** The redundancy of every member's stream, 0 to 7, as in `streamAudio()`; 0 when omitted. */
    readonly redundancy?: number;

    /** Stops the group when aborted. */
    readonly signal?: AbortSignal;
};

export type GroupMemberOptions = {
    /** The start volume of this member from 0 to 1; the group's start volume when omitted. */
    readonly volume?: number;
};

export type GroupPlaybackEventMap = {
    /** The members changed: one joined or left, or the group ended with an empty list. */
    change: [members: readonly GroupDevice[]];

    /** A member left: removed or taken by a stream of its own without an error, or failed with one. */
    memberEnded: [device: GroupDevice, error?: Error];

    /** A member passed on a command, such as a tap on a HomePod. The group itself does not react. */
    command: [device: GroupDevice, command: ReceiverCommand];
};

/**
 * One source playing in sync on several devices, each over a connection of its own. It ends when
 * the source ran out, on {@link stop}, or once the last member left.
 */
export interface GroupPlayback extends MediaPlayback, EventEmitter<GroupPlaybackEventMap> {
    readonly kind: 'audio';

    /**
     * Resolves once the source ran out and every member got its TEARDOWN, or the last member was
     * removed. Rejects on {@link stop}, on the signal, or with the error of the last member that failed.
     */
    readonly ended: Promise<void>;

    /** The members that play or join, in the order they joined. */
    readonly members: readonly GroupDevice[];

    /**
     * Adds a device while the group plays; it joins at the running position. A stream of the
     * device's own stops.
     *
     * @throws {UnavailableError} When the device cannot join: its AirPlay is down, or it is a RAOP receiver.
     * @throws {ConnectionClosedError} When the group ended.
     */
    add(device: GroupDevice, options?: GroupMemberOptions): Promise<void>;

    /** Sends TEARDOWN to one member; the others keep playing. */
    remove(device: GroupDevice): Promise<void>;

    /**
     * Sets the stream volume of one member.
     *
     * @param level - 0 to 1, as in `streamAudio()`.
     * @throws {PlaybackError} When the device is not a member.
     */
    setVolume(device: GroupDevice, level: number): Promise<void>;

    /** Stops the source and closes every member's connection. */
    stop(): void;
}

type Member = {
    readonly session: AirPlaySession;

    /** Takes the device out of the group when a stream of its own claims it. */
    readonly release: () => void;

    /** Closes the connection a receiver opened for the group. */
    readonly close?: () => void;
};

/**
 * Streams audio to several devices in sync: an `AppleDevice` over its live AirPlay session,
 * a `Receiver` over a connection the group opens. Resolves once at least one device plays; a
 * device that failed to join is reported through `memberEnded` right after. A device in the group
 * that starts a stream of its own leaves the group, and joining a group stops a stream of its own.
 *
 * Use it for audio that comes from this process. To have an Apple TV or HomePod send what it plays
 * itself to other speakers, use `device.multiroom`. Never add a member of a stereo pair or home
 * theater next to its leader; the leader feeds the others.
 *
 * @throws {UnavailableError} When no device can join: its AirPlay is down, it is a RAOP receiver, or there is no timing.
 * @throws {SetupError} When the list is empty or holds a device twice.
 */
export async function streamAudioGroup(source: AudioSource, devices: readonly GroupDevice[], options: StreamAudioGroupOptions = {}): Promise<GroupPlayback> {
    if (devices.length === 0 || new Set(devices).size !== devices.length) {
        await source.stop();

        throw new SetupError('A group stream needs at least one device and every device at most once.');
    }

    const group = new AudioGroup(options);

    await group.start(source, devices);

    return group;
}

class AudioGroup extends EventEmitter<GroupPlaybackEventMap> implements GroupPlayback {
    get kind(): 'audio' {
        return 'audio';
    }

    get ended(): Promise<void> {
        return this.#ended;
    }

    get members(): readonly GroupDevice[] {
        return [...this.#members.keys()];
    }

    readonly #controller: AbortController = new AbortController();
    readonly #members: Map<GroupDevice, Member> = new Map();
    readonly #redundancy?: number;
    readonly #volumeDb: number;
    #ended: Promise<void>;
    #group?: GroupAudioPlayback;

    constructor(options: StreamAudioGroupOptions) {
        super();

        this.#redundancy = options.redundancy;
        this.#volumeDb = options.volume === undefined ? DEFAULT_VOLUME_DB : toDecibels(options.volume);

        options.signal?.addEventListener('abort', () => this.stop(), {once: true, signal: this.#controller.signal});

        if (options.signal?.aborted) {
            this.#controller.abort();
        }
    }

    /** Connects the members and starts the AirPlay group with every member that could connect. */
    async start(source: AudioSource, devices: readonly GroupDevice[]): Promise<void> {
        const attached = await Promise.allSettled(devices.map(device => this.#attach(device)));
        const failures = attached.flatMap((result, index) => result.status === 'rejected' ? [[devices[index], result.reason as Error] as const] : []);

        if (this.#members.size === 0) {
            this.#controller.abort();
            await source.stop();

            throw failures[0][1];
        }

        try {
            this.#group = await streamAirPlayGroup(source, [...this.#members.values()].map(member => ({session: member.session, volumeDb: this.#volumeDb})), {
                redundancy: this.#redundancy,
                signal: this.#controller.signal
            });
        } catch (err) {
            this.#detachAll();
            this.#controller.abort();

            throw err;
        }

        this.#group.on('memberEnded', (session, error) => this.#memberEnded(session, error));
        this.#group.on('command', (session, command) => this.#command(session, command));

        this.#ended = this.#group.ended.finally(() => {
            this.#detachAll();
            this.#controller.abort();
        });

        // Nobody may be waiting yet when the group fails; `ended` still rejects for whoever looks.
        this.#ended.catch(() => undefined);

        // Reported after the caller got the group and could attach a listener.
        setImmediate(() => failures.forEach(([device, error]) => this.emit('memberEnded', device, error)));
    }

    async add(device: GroupDevice, options: GroupMemberOptions = {}): Promise<void> {
        if (!this.#group || this.#controller.signal.aborted) {
            throw new ConnectionClosedError('This group stream has ended.');
        }

        if (this.#members.has(device)) {
            return;
        }

        const member = await this.#attach(device);

        try {
            await this.#group.add({session: member.session, volumeDb: options.volume === undefined ? this.#volumeDb : toDecibels(options.volume)});
        } catch (err) {
            this.#detach(device);

            throw err;
        }

        this.emit('change', this.members);
    }

    async remove(device: GroupDevice): Promise<void> {
        const member = this.#members.get(device);

        if (!member) {
            return;
        }

        await this.#group?.remove(member.session);

        // The AirPlay group reports the removal through memberEnded; this covers a group that already ended.
        if (this.#members.get(device) === member) {
            this.#detach(device);
            this.emit('change', this.members);
        }
    }

    async setVolume(device: GroupDevice, level: number): Promise<void> {
        const member = this.#members.get(device);

        if (!member || !this.#group) {
            throw new PlaybackError('This device is not a member of the group.');
        }

        await this.#group.setVolume(member.session, toDecibels(level));
    }

    stop(): void {
        this.#controller.abort();
        this.#group?.stop();
    }

    /**
     * Finds the AirPlay session of a device and makes the group the owner of its audio.
     *
     * @throws {UnavailableError} When AirPlay of an Apple TV or HomePod is down, or the device is a RAOP receiver.
     */
    async #attach(device: GroupDevice): Promise<Member> {
        let session: AirPlaySession;
        let close: (() => void) | undefined;

        if (device instanceof Receiver) {
            if (device.transport === 'raop') {
                throw new UnavailableError('streamAudioGroup', 'unsupported', 'A group stream takes AirPlay receivers only; this receiver streams over RAOP.');
            }

            const opened = await openReceiverGroupSession(device, this.#controller.signal);

            session = opened.session;
            close = opened.close;
        } else {
            requireSession(device.sessions.airplay, 'streamAudioGroup');
            await prepareMedia(device.media, this.#controller.signal);

            session = requireSession(device.sessions.airplay, 'streamAudioGroup');
        }

        if (this.#controller.signal.aborted) {
            close?.();

            throw new ConnectionClosedError('Audio stream cancelled.');
        }

        const member: Member = {
            session,
            release: () => void this.remove(device).catch(() => undefined),
            close
        };

        this.#members.set(device, member);
        claimAudio(audioKey(device), member.release);

        return member;
    }

    #detach(device: GroupDevice): void {
        const member = this.#members.get(device);

        if (!member) {
            return;
        }

        this.#members.delete(device);
        releaseAudio(audioKey(device), member.release);
        member.close?.();
    }

    #detachAll(): void {
        if (this.#members.size === 0) {
            return;
        }

        for (const device of [...this.#members.keys()]) {
            this.#detach(device);
        }

        this.emit('change', []);
    }

    #command(session: AirPlaySession, command: ReceiverCommand): void {
        const device = this.#deviceOf(session);

        if (device) {
            this.emit('command', device, command);
        }
    }

    #deviceOf(session: AirPlaySession): GroupDevice | undefined {
        return [...this.#members].find(([, member]) => member.session === session)?.[0];
    }

    #memberEnded(session: AirPlaySession, error?: Error): void {
        const device = this.#deviceOf(session);

        if (!device) {
            return;
        }

        this.#detach(device);
        this.emit('memberEnded', device, error);
        this.emit('change', this.members);
    }
}

/** The key that a device's own stream claims its audio under: the receiver, or the media controller of an Apple device. */
function audioKey(device: GroupDevice): object {
    return device instanceof Receiver ? device : device.media;
}
