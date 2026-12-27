import { dialog } from 'electron';
import { type BufferedPlayback, Credentials, type MediaControl, type MediaPlayback, Receiver, type ReceiverCommand, type UrlPlayback } from '@apple-protocols/devices';
import type { AudioEngine, AudioSourceKind, AudioStatus, AudioTelemetry, PtpClockInfo } from '@shared/contract';
import type { DiscoveredDevice } from '../../discovery';
import { handle } from '../../ipc';
import type { DeviceSession } from '../../session';
import type { ChannelContext } from '../context';
import { buildSource, type BuiltSource } from './sources';

/** Limit status pushes to four per second to avoid flooding the renderer. */
const TELEMETRY_INTERVAL = 250;

const DEFAULT_VOLUME_DB = -20;

const FILE_FILTERS: Partial<Record<AudioSourceKind, Electron.FileFilter[]>> = {
    wav: [{name: 'WAV audio', extensions: ['wav']}],
    mp3: [{name: 'MP3 audio', extensions: ['mp3']}],
    ogg: [{name: 'Ogg audio', extensions: ['ogg', 'oga']}],
    pcm: [{name: 'Raw PCM', extensions: ['pcm', 'raw']}]
};

type AudioState = {
    generation: number;
    mode: AudioStatus['mode'];
    playing: boolean;
    source: string | null;
    volumeDb: number | null;
    startedAt: number | null;
    error: string | null;
    built: BuiltSource | null;
    telemetry: NodeJS.Timeout | null;
    urlPlayback: UrlPlayback | null;
    audioPlayback: MediaPlayback | null;
    engine: AudioEngine | null;
    lastCommand: string | null;
};

function isBuffered(playback: MediaPlayback | null): playback is BufferedPlayback {
    return (playback as BufferedPlayback | null)?.mode === 'buffered';
}

/** The device takes 0 to 1 and sends `20 * log10(volume)` dB; -20 dB maps back to exactly -20. */
export function fractionOf(volumeDb: number): number {
    return volumeDb <= -144 ? 0 : 10 ** (volumeDb / 20);
}

/** One `Receiver` per device while its address and credentials hold, so a stream of its own takes it out of a group stream. */
const receivers = new Map<string, { readonly key: string; readonly receiver: Receiver }>();

/** A receiver streams on a connection of its own, against the PTP node the sessions share, with NTP as fallback. */
export function receiverOf(context: ChannelContext, discovered: DiscoveredDevice): Receiver {
    const service = discovered.services.airplay;

    if (!service) {
        throw new Error('This device advertises no AirPlay service.');
    }

    const credentials = context.storage.storage.getCredentials(service.id ?? discovered.id, 'airplay');
    const key = JSON.stringify([service.address, service.service.port, service.txt, credentials ?? null]);
    const cached = receivers.get(discovered.id);

    if (cached?.key === key) {
        return cached.receiver;
    }

    const receiver = new Receiver({address: service.address, id: service.id, airplay: {port: service.service.port, txt: service.txt}}, {
        credentials: credentials ? Credentials.from(credentials) : undefined,
        timing: context.sessions.ptp
    });

    receivers.set(discovered.id, {key, receiver});

    return receiver;
}

/** URL playback uses a receiver-owned session; PCM streaming uses a separate RTP session. */
export function registerAudioChannels(context: ChannelContext): void {
    const states = new Map<string, AudioState>();

    const stateOf = (deviceId: string): AudioState => {
        const existing = states.get(deviceId);

        if (existing) {
            return existing;
        }

        const created: AudioState = {
            generation: 0,
            mode: 'idle',
            playing: false,
            source: null,
            volumeDb: null,
            startedAt: null,
            error: null,
            built: null,
            telemetry: null,
            urlPlayback: null,
            audioPlayback: null,
            engine: null,
            lastCommand: null
        };

        states.set(deviceId, created);

        return created;
    };

    const sessionOf = (deviceId: string): DeviceSession => {
        const session = context.sessions.sessions.get(deviceId);

        if (!session) {
            throw new Error(`No session for device '${deviceId}'. Connect first.`);
        }

        return session;
    };

    const discoveredOf = (deviceId: string): DiscoveredDevice => {
        const discovered = context.sessions.discoveredDevice(deviceId);

        if (!discovered) {
            throw new Error(`Device '${deviceId}' is not in the last scan.`);
        }

        return discovered;
    };

    const mediaOf = (deviceId: string): MediaControl => {
        const device = sessionOf(deviceId).device;

        if (device === null) {
            throw new Error(`Device '${deviceId}' is not connected.`);
        }

        return device.media;
    };

    /* The packet counters live on the stream's own connection, which the device does not expose. */
    const readTelemetry = (deviceId: string): AudioTelemetry => ({
        sourceBuffer: stateOf(deviceId).built?.bufferStats() ?? null
    });

    const readClock = (deviceId: string): PtpClockInfo | null => {
        const discovered = context.sessions.discoveredDevice(deviceId);
        const address = discovered?.services.airplay?.address ?? discovered?.address;
        const peer = address ? context.sessions.ptp.peer(address) : null;

        if (peer === null) {
            return null;
        }

        return {
            role: peer.role,
            grandmaster: peer.grandmaster,
            delayNs: peer.delayNs,
            samples: peer.samples,
            sessions: peer.sessions
        };
    };

    const statusOf = (deviceId: string): AudioStatus => {
        const state = stateOf(deviceId);
        const playback = state.audioPlayback;

        return {
            deviceId,
            mode: state.mode,
            playing: state.playing,
            source: state.source,
            volumeDb: state.volumeDb,
            startedAt: state.startedAt,
            error: state.error,
            telemetry: state.playing && state.mode === 'stream' ? readTelemetry(deviceId) : null,
            engine: state.mode === 'stream' ? state.engine : null,
            buffered: isBuffered(playback) ? {paused: playback.paused, position: playback.position, canSeek: playback.canSeek} : null,
            lastCommand: state.lastCommand,
            timing: context.sessions.sessions.get(deviceId)?.device?.sessions.airplay?.timingProtocol ?? null,
            ptp: readClock(deviceId)
        };
    };

    const push = (deviceId: string): void => {
        context.send('audio:status', statusOf(deviceId));
    };

    const finish = (deviceId: string, error: unknown | null, generation?: number): void => {
        const state = stateOf(deviceId);

        if (generation !== undefined && state.generation !== generation) {
            return;
        }

        if (state.telemetry !== null) {
            clearInterval(state.telemetry);
            state.telemetry = null;
        }

        state.built?.dispose();
        state.built = null;
        state.urlPlayback = null;
        state.audioPlayback = null;
        state.engine = null;
        state.playing = false;
        state.mode = 'idle';
        state.error = error === null ? null : error instanceof Error ? error.message : String(error);

        push(deviceId);
    };

    handle('audio:playUrl', async request => {
        const state = stateOf(request.deviceId);
        const media = mediaOf(request.deviceId);

        if (state.playing) {
            throw new Error('This device is already playing. Stop it first.');
        }

        const generation = ++state.generation;
        state.mode = 'url';
        state.playing = true;
        state.source = request.url;
        state.volumeDb = null;
        state.startedAt = Date.now();
        state.error = null;
        push(request.deviceId);

        try {
            state.urlPlayback = await media.playUrl(request.url, {position: request.position ?? 0});
        } catch (error) {
            finish(request.deviceId, error, generation);

            throw error;
        }

        push(request.deviceId);
    });

    handle('audio:stopUrl', request => {
        const state = stateOf(request.deviceId);
        state.generation++;
        state.urlPlayback?.stop();
        finish(request.deviceId, null);
    });

    handle('audio:waitForEnd', async request => {
        const state = stateOf(request.deviceId);
        const generation = state.generation;
        await state.urlPlayback?.ended;
        finish(request.deviceId, null, generation);
    });

    /* Return when streaming starts; completion and failures arrive through `audio:status`. */
    handle('audio:stream', async request => {
        if (request.volumeDb !== undefined && (typeof request.volumeDb !== 'number' || !Number.isFinite(request.volumeDb) || request.volumeDb < -144 || request.volumeDb > 0)) {
            throw new RangeError('Volume must be between -144 and 0 dB.');
        }

        if (request.redundancy !== undefined && (!Number.isInteger(request.redundancy) || request.redundancy < 0 || request.redundancy > 7)) {
            throw new RangeError('Redundancy must be a whole number from 0 to 7.');
        }

        if (request.engine !== undefined && request.engine !== 'realtime' && request.engine !== 'buffered') {
            throw new RangeError('The engine is realtime or buffered.');
        }

        if (request.clientId !== undefined && (typeof request.clientId !== 'string' || request.clientId.length > 255)) {
            throw new RangeError('The client ID is a bundle identifier of at most 255 characters.');
        }

        const discovered = discoveredOf(request.deviceId);
        const state = stateOf(request.deviceId);

        // A receiver has no session to connect first; every other device streams over its own.
        if (discovered.deviceType !== 'receiver') {
            sessionOf(request.deviceId);
        }

        if (state.playing) {
            throw new Error('This device is already playing. Stop it first.');
        }

        const generation = ++state.generation;
        state.playing = true;
        state.mode = 'stream';

        let built: BuiltSource;
        let receiver: Receiver | null;

        try {
            receiver = discovered.deviceType === 'receiver' ? receiverOf(context, discovered) : null;
            built = await buildSource(request.source);
        } catch (error) {
            finish(request.deviceId, error, generation);

            throw error;
        }

        if (state.generation !== generation) {
            built.dispose();

            return;
        }

        const volumeDb = request.volumeDb ?? DEFAULT_VOLUME_DB;

        state.mode = 'stream';
        state.playing = true;
        state.source = built.description;
        state.volumeDb = volumeDb;
        state.startedAt = Date.now();
        state.error = null;
        state.built = built;
        state.engine = request.engine ?? 'realtime';
        state.lastCommand = null;
        state.telemetry = setInterval(() => push(request.deviceId), TELEMETRY_INTERVAL);

        push(request.deviceId);

        const running = (receiver ?? mediaOf(request.deviceId)).streamAudio(built.source, {volume: fractionOf(volumeDb), redundancy: request.redundancy, mode: state.engine, clientId: request.clientId || undefined, onCommand: command => {
            if (state.generation === generation) {
                follow(request.deviceId, command);
            }
        }}).then(playback => {
            if (state.generation === generation) {
                state.audioPlayback = playback;
            }

            return playback.ended;
        });

        running.then(
            () => finish(request.deviceId, null, generation),
            error => finish(request.deviceId, error, generation)
        );
    });

    handle('audio:stopStream', request => {
        const state = stateOf(request.deviceId);
        state.generation++;
        state.audioPlayback?.stop();
        finish(request.deviceId, null);
    });

    /** Does what the device asks: a buffered stream pauses and resumes, a realtime stream can only stop. */
    const follow = (deviceId: string, command: ReceiverCommand): void => {
        const state = stateOf(deviceId);
        const playback = state.audioPlayback;

        state.lastCommand = command.type === 'volume' ? `volume ${command.level.toFixed(2)}` : command.type;
        push(deviceId);

        if (command.type === 'stop' || (!isBuffered(playback) && (command.type === 'pause' || command.type === 'togglePlayPause'))) {
            state.generation++;
            playback?.stop();
            finish(deviceId, null);

            return;
        }

        if (!isBuffered(playback)) {
            return;
        }

        const pauses = command.type === 'pause' || (command.type === 'togglePlayPause' && !playback.paused);
        const resumes = command.type === 'play' || (command.type === 'togglePlayPause' && playback.paused);

        if ((pauses && !playback.paused) || (resumes && playback.paused)) {
            (pauses ? playback.pause() : playback.resume()).then(() => push(deviceId), error => finish(deviceId, error, state.generation));
        }
    };

    /** The playback that can pause and seek: a URL the device plays, or a buffered stream. */
    const controllableOf = (deviceId: string): BufferedPlayback | UrlPlayback => {
        const {audioPlayback, mode, urlPlayback} = stateOf(deviceId);

        if (mode === 'url' && urlPlayback) {
            return urlPlayback;
        }

        if (!isBuffered(audioPlayback)) {
            throw new Error('No URL or buffered stream plays on this device.');
        }

        return audioPlayback;
    };

    handle('audio:pause', async request => {
        await controllableOf(request.deviceId).pause();
        push(request.deviceId);
    });

    handle('audio:resume', async request => {
        await controllableOf(request.deviceId).resume();
        push(request.deviceId);
    });

    handle('audio:seek', async request => {
        if (typeof request.seconds !== 'number' || !Number.isFinite(request.seconds) || request.seconds < 0) {
            throw new RangeError('The seek position is a number of seconds from 0.');
        }

        await controllableOf(request.deviceId).seek(request.seconds);
        push(request.deviceId);
    });

    handle('audio:status', request => statusOf(request.deviceId));

    handle('audio:pickFile', async request => {
        const result = await dialog.showOpenDialog({
            title: 'Pick an audio file',
            properties: ['openFile'],
            filters: FILE_FILTERS[request.kind] ?? [{name: 'Audio', extensions: ['wav', 'mp3', 'ogg', 'oga', 'flac', 'm4a', 'aac', 'pcm', 'raw']}]
        });

        return result.canceled ? null : (result.filePaths[0] ?? null);
    });
}
