import type { TimingServer } from '@apple-protocols/airplay';
import { Credentials, type GroupDevice, type GroupPlayback, Receiver, streamAudioGroup } from '@apple-protocols/devices';
import type { GroupMemberRequest, GroupMemberState, GroupStatus } from '@shared/contract';
import { handle } from '../../ipc';
import type { ChannelContext } from '../context';
import { fractionOf, receiverOf } from './audio';
import { buildSource, type BuiltSource } from './sources';

const DEFAULT_VOLUME_DB = -20;

type MemberRecord = {
    readonly deviceId: string;
    readonly name: string;
    readonly device: GroupDevice;
    state: GroupMemberState;
    volumeDb: number;
    error: string | null;
};

type GroupState = {
    generation: number;
    playback: GroupPlayback | null;
    built: BuiltSource | null;
    source: string | null;
    startedAt: number | null;
    error: string | null;
    forceNtp: boolean;
    ntp: TimingServer | null;
    members: MemberRecord[];
};

function assertVolume(volumeDb: unknown): void {
    if (volumeDb !== undefined && (typeof volumeDb !== 'number' || !Number.isFinite(volumeDb) || volumeDb < -144 || volumeDb > 0)) {
        throw new RangeError('Volume must be between -144 and 0 dB.');
    }
}

function messageOf(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

/** One group stream at a time, over the public `streamAudioGroup()` of devices. */
export function registerGroupChannels(context: ChannelContext): void {
    const state: GroupState = {
        generation: 0,
        playback: null,
        built: null,
        source: null,
        startedAt: null,
        error: null,
        forceNtp: false,
        ntp: null,
        members: []
    };

    /** A connected Apple TV or HomePod streams over its session; a receiver opens its own connection. */
    const deviceOf = (deviceId: string): { readonly name: string; readonly device: GroupDevice } => {
        const discovered = context.sessions.discoveredDevice(deviceId);

        if (!discovered) {
            throw new Error(`Device '${deviceId}' is not in the last scan.`);
        }

        // With NTP forced every member, an Apple TV or HomePod too, gets a connection that only knows the NTP server.
        if (state.forceNtp && state.ntp !== null) {
            const service = discovered.services.airplay;

            if (!service) {
                throw new Error(`${discovered.name} advertises no AirPlay service.`);
            }

            const credentials = context.storage.storage.getCredentials(service.id ?? discovered.id, 'airplay');

            return {
                name: discovered.name,
                device: new Receiver({address: service.address, id: service.id, airplay: {port: service.service.port, txt: service.txt}}, {
                    credentials: credentials ? Credentials.from(credentials) : undefined,
                    timing: state.ntp
                })
            };
        }

        if (discovered.deviceType === 'receiver') {
            return {name: discovered.name, device: receiverOf(context, discovered)};
        }

        const device = context.sessions.sessions.get(deviceId)?.device ?? null;

        if (device === null) {
            throw new Error(`${discovered.name} is not connected. Connect it first.`);
        }

        return {name: discovered.name, device};
    };

    const timingOf = (record: MemberRecord): 'ptp' | 'ntp' | null => {
        if (record.state !== 'playing') {
            return null;
        }

        if (state.forceNtp) {
            return 'ntp';
        }

        if (!(record.device instanceof Receiver)) {
            const timing = record.device.sessions.airplay?.timingProtocol ?? null;

            return timing === 'none' ? null : timing;
        }

        // A receiver's session is the group's own, so only the PTP node tells which clock it uses.
        return context.sessions.ptp.peer(record.device.address) === null ? 'ntp' : 'ptp';
    };

    const statusOf = (): GroupStatus => ({
        playing: state.playback !== null,
        source: state.source,
        startedAt: state.startedAt,
        error: state.error,
        forceNtp: state.forceNtp,
        members: state.members.map(record => ({
            deviceId: record.deviceId,
            name: record.name,
            state: record.state,
            timing: timingOf(record),
            volumeDb: record.volumeDb,
            error: record.error
        }))
    });

    const push = (): void => {
        context.send('group:status', statusOf());
    };

    const recordOf = (device: GroupDevice): MemberRecord | undefined => state.members.find(record => record.device === device && (record.state === 'joining' || record.state === 'playing'));

    const finish = (generation: number, error: unknown | null): void => {
        if (state.generation !== generation) {
            return;
        }

        for (const record of state.members) {
            if (record.state === 'joining' || record.state === 'playing') {
                record.state = 'ended';
            }
        }

        state.built?.dispose();
        state.built = null;
        state.playback = null;
        state.error = error === null ? null : messageOf(error);
        push();
    };

    const follow = (playback: GroupPlayback, generation: number): void => {
        playback.on('memberEnded', (device, error) => {
            const record = recordOf(device);

            if (state.generation !== generation || !record) {
                return;
            }

            record.state = error ? 'failed' : 'ended';
            record.error = error ? messageOf(error) : null;
            push();
        });

        // A group stream cannot pause, so a pause from any member ends it.
        playback.on('command', (_device, command) => {
            if (state.generation === generation && (command.type === 'pause' || command.type === 'togglePlayPause' || command.type === 'stop')) {
                playback.stop();
            }
        });

        playback.on('change', () => {
            if (state.generation === generation) {
                push();
            }
        });

        playback.ended.then(() => finish(generation, null), error => finish(generation, error));
    };

    handle('group:start', async request => {
        if (state.playback !== null) {
            throw new Error('A group stream is running. Stop it first.');
        }

        if (!Array.isArray(request.members) || request.members.length < 2 || new Set(request.members.map(member => member.deviceId)).size !== request.members.length) {
            throw new Error('Pick at least two different devices.');
        }

        request.members.forEach(member => assertVolume(member.volumeDb));

        state.forceNtp = request.forceNtp === true;
        state.ntp = state.forceNtp ? await context.sessions.timingServer() : null;

        const resolved = request.members.map(member => ({...deviceOf(member.deviceId), deviceId: member.deviceId, volumeDb: member.volumeDb ?? DEFAULT_VOLUME_DB}));
        const generation = ++state.generation;
        const built = await buildSource(request.source);

        state.members = resolved.map(member => ({deviceId: member.deviceId, name: member.name, device: member.device, state: 'joining', volumeDb: member.volumeDb, error: null}));
        state.built = built;
        state.source = built.description;
        state.startedAt = Date.now();
        state.error = null;
        push();

        // Every member starts at the lowest volume of the group, so none is louder than asked before its own volume arrives.
        const startDb = Math.min(...resolved.map(member => member.volumeDb));

        let playback: GroupPlayback;

        try {
            playback = await streamAudioGroup(built.source, resolved.map(member => member.device), {volume: fractionOf(startDb)});
        } catch (error) {
            finish(generation, error);

            throw error;
        }

        state.playback = playback;
        follow(playback, generation);

        const members = new Set(playback.members);

        for (const record of state.members) {
            if (members.has(record.device)) {
                record.state = 'playing';
            }
        }

        await Promise.allSettled(resolved.filter(member => member.volumeDb !== startDb && members.has(member.device)).map(member => playback.setVolume(member.device, fractionOf(member.volumeDb))));
        push();

        return statusOf();
    });

    handle('group:add', async request => {
        assertVolume(request.volumeDb);

        const playback = state.playback;

        if (playback === null) {
            throw new Error('No group stream is running.');
        }

        if (state.members.some(record => record.deviceId === request.deviceId && (record.state === 'joining' || record.state === 'playing'))) {
            throw new Error('This device is already a member.');
        }

        const {name, device} = deviceOf(request.deviceId);
        const volumeDb = request.volumeDb ?? DEFAULT_VOLUME_DB;
        const record: MemberRecord = {deviceId: request.deviceId, name, device, state: 'joining', volumeDb, error: null};

        state.members = [...state.members.filter(existing => existing.deviceId !== request.deviceId), record];
        push();

        try {
            await playback.add(device, {volume: fractionOf(volumeDb)});

            if (record.state === 'joining') {
                record.state = 'playing';
            }
        } catch (error) {
            record.state = 'failed';
            record.error = messageOf(error);
            push();

            throw error;
        }

        push();

        return statusOf();
    });

    handle('group:remove', async request => {
        const record = state.members.find(existing => existing.deviceId === request.deviceId && (existing.state === 'joining' || existing.state === 'playing'));

        if (!record || state.playback === null) {
            throw new Error('This device is not a member of the running group.');
        }

        await state.playback.remove(record.device);
        record.state = 'ended';
        push();

        return statusOf();
    });

    handle('group:setVolume', async request => {
        assertVolume(request.volumeDb);

        const record = state.members.find(existing => existing.deviceId === request.deviceId && existing.state === 'playing');

        if (!record || state.playback === null) {
            throw new Error('This device does not play in the running group.');
        }

        await state.playback.setVolume(record.device, fractionOf(request.volumeDb));
        record.volumeDb = request.volumeDb;
        push();
    });

    handle('group:stop', () => {
        const generation = state.generation;

        state.playback?.stop();
        finish(generation, null);
        state.generation++;
    });

    handle('group:status', () => statusOf());
}
