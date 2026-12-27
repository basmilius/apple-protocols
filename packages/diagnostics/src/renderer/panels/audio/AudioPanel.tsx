import { useState } from 'react';
import { FastForward, Hourglass, Pause, Play, Square } from 'lucide-react';
import { formatBytes } from '@adecore/ui/format';
import type { AudioEngine, AudioSourceSpec, AudioStatus } from '@shared/contract';
import { invoke } from '@/client';
import { useDevice } from '@/panels/hooks';
import type { PanelProps } from '@/panels/registry';
import { MissingDevice, NotConnected } from '@/panels/sdk-shared';
import { useStatus } from '@/panels/shared-media/hooks';
import { DEFAULT_SOURCE, SourcePicker } from '@/panels/shared-media/SourcePicker';
import { StatGrid } from '@/panels/shared-media/Telemetry';
import { Banner, Button, Card, CardGrid, ControlRow, Field, Icon, ICONS, KeyValue, KeyValueList, Meter, MiddleTruncate, PanelBody, RelativeTime, Segmented, Slider, StatusBar, StatusPill, TextInput, Toggle, useAsyncAction } from '@/ui';

type Mode = 'stream' | 'url';

/** The AirPlay volume scale runs from -30 to 0 dB; -144 is the one value below it and mutes. */
const MUTED_DB = -144;

/** The device fetches URLs itself. PCM streaming sends RTP packets and supplies telemetry. */
export function AudioPanel({deviceId}: PanelProps) {
    const {device, connected} = useDevice(deviceId);
    const [status] = useStatus('audio:status', 'audio:status', deviceId);
    const [mode, setMode] = useState<Mode>('stream');
    const [url, setUrl] = useState('');
    const [position, setPosition] = useState(0);
    const [source, setSource] = useState<AudioSourceSpec>(DEFAULT_SOURCE);
    const [volumeDb, setVolumeDb] = useState(-20);
    const [muted, setMuted] = useState(false);
    const [redundancy, setRedundancy] = useState(0);
    const [engine, setEngine] = useState<AudioEngine>('realtime');
    const [clientId, setClientId] = useState('');
    const [seekTo, setSeekTo] = useState(0);
    const action = useAsyncAction();

    if (device === null || deviceId === null) {
        return <MissingDevice/>;
    }

    /* A receiver has no session; each stream opens its own connection. */
    const canStream = connected || device.deviceType === 'receiver';
    const current: AudioStatus | null = status;
    const playing = current?.playing === true;
    const running = current?.mode ?? 'idle';
    const buffered = current?.buffered ?? null;
    const failure = action.failure ?? current?.error ?? null;

    return (
        <PanelBody>
            <CardGrid columns={1}>
                <StatusBar banner={!canStream ? <NotConnected/> : failure && <Banner placement="inline" tone="error" icon={ICONS.warning} message={failure}/>}>
                    <StatusPill status={playing ? 'busy' : 'off'} icon={playing ? ICONS.audio : undefined}>{running}</StatusPill>
                    {current?.engine && <StatusPill status="ok">{current.engine}</StatusPill>}
                    {current?.source && <MiddleTruncate text={current.source} className="min-w-0 max-w-96"/>}
                    {current?.startedAt != null && (
                        <span className="flex items-center gap-1">
                            started <RelativeTime at={current.startedAt}/>
                        </span>
                    )}
                </StatusBar>

                <div>
                    <Segmented<Mode>
                        label="Audio mode"
                        value={mode}
                        onValueChange={setMode}
                        items={[
                            {value: 'stream', label: 'PCM stream', icon: ICONS.audio},
                            {value: 'url', label: 'Media URL', icon: ICONS.app}
                        ]}
                    />
                </div>

                {mode === 'stream' ? (
                    <>
                        <CardGrid flow="masonry">
                            <Card.Root>
                                <Card.Header title="Source" icon={ICONS.source}/>
                                <Card.Body className="gap-4">
                                    <SourcePicker value={source} onValueChange={setSource} disabled={playing}/>
                                </Card.Body>
                            </Card.Root>

                            <Card.Root>
                                <Card.Header title="Volume" icon={ICONS.volume}/>
                                <Card.Body className="gap-4">
                                    <ControlRow label="Volume" icon={ICONS.volume} value={muted ? 'Muted' : `${volumeDb} dB`} hint="A fresh audio session starts silent, so the stream sets this before the first packet. The scale runs from -30 (the quietest) to 0 dB; a receiver treats anything below it as silence.">
                                        <Slider label="Stream volume in dB" value={volumeDb} min={-30} max={0} step={1} heading={false} className="w-full" disabled={playing || muted} onValueChange={setVolumeDb}/>
                                    </ControlRow>
                                    <ControlRow label="Mute" icon={ICONS.volume} hint="Starts the stream muted: it sends -144 dB instead of the slider's value.">
                                        <Toggle label="Start the stream muted" checked={muted} onCheckedChange={setMuted} disabled={playing}/>
                                    </ControlRow>
                                </Card.Body>
                            </Card.Root>

                            <Card.Root>
                                <Card.Header title="Redundancy" icon={ICONS.audio}/>
                                <Card.Body className="gap-4">
                                    <ControlRow label="Repeats" icon={ICONS.audio} value={redundancy === 0 ? 'Off' : `${redundancy}`} hint="After each new packet the stream sends this many earlier packets again, unchanged. SETUP announces it as redundantAudio and the receiver stops asking for retransmissions. A Receiver streaming over RAOP and a buffered stream ignore it.">
                                        <Slider label="Earlier packets sent again" value={redundancy} min={0} max={7} step={1} heading={false} className="w-full" disabled={playing} onValueChange={setRedundancy}/>
                                    </ControlRow>
                                </Card.Body>
                            </Card.Root>

                            <Card.Root>
                                <Card.Header title="Engine" icon={ICONS.timing}/>
                                <Card.Body className="gap-4">
                                    <ControlRow label="Engine" icon={ICONS.timing} hint="Realtime sends RTP over UDP at the pace of playback. Buffered (experimental) sends ALAC ahead over TCP, needs PTP, and can pause, resume and seek.">
                                        <Segmented<AudioEngine>
                                            label="Stream engine"
                                            value={engine}
                                            onValueChange={setEngine}
                                            items={[
                                                {value: 'realtime', label: 'Realtime'},
                                                {value: 'buffered', label: 'Buffered'}
                                            ]}
                                        />
                                    </ControlRow>
                                    <ControlRow label="Client ID" icon={ICONS.identifier} hint="Buffered only. The stream SETUP names this bundle identifier as clientID, as a native sender does for the app that plays (the Music app sends com.apple.Music). Leave it empty to send no clientID.">
                                        <TextInput label="Client ID" mono className="h-7 min-w-0 flex-1" placeholder="com.apple.Music" value={clientId} disabled={playing || engine !== 'buffered'} onChange={event => setClientId(event.target.value.trim())}/>
                                    </ControlRow>
                                </Card.Body>
                            </Card.Root>
                        </CardGrid>

                        <div className="flex flex-wrap items-center gap-2">
                            <Button variant="primary" size="sm" disabled={!canStream || playing || action.busy} onClick={() => void action.run(() => invoke('audio:stream', {deviceId, source, volumeDb: muted ? MUTED_DB : volumeDb, redundancy, engine, clientId: engine === 'buffered' && clientId ? clientId : undefined}))}>
                                <Icon icon={ICONS.audio} size={14}/>
                                Start stream
                            </Button>
                            <Button variant="secondary" size="sm" disabled={!playing || running !== 'stream' || action.busy} onClick={() => void action.run(() => invoke('audio:stopStream', {deviceId}))}>
                                <Icon icon={Square} size={14}/>
                                Stop stream
                            </Button>
                        </div>

                        {buffered !== null && (
                            <CardGrid flow="masonry">
                                <Card.Root>
                                    <Card.Header title="Buffered playback" icon={ICONS.audio}/>
                                    <Card.Body className="gap-4">
                                        <KeyValueList>
                                            <KeyValue label="Position">{`${buffered.position.toFixed(1)} s`}</KeyValue>
                                            <KeyValue label="State">{buffered.paused ? 'paused' : 'playing'}</KeyValue>
                                            <KeyValue label="Last command">{current?.lastCommand ?? 'none'}</KeyValue>
                                        </KeyValueList>
                                        <div className="flex flex-wrap items-center gap-2">
                                            <Button variant="secondary" size="sm" disabled={action.busy || buffered.paused} onClick={() => void action.run(() => invoke('audio:pause', {deviceId}))}>
                                                <Icon icon={Pause} size={14}/>
                                                Pause
                                            </Button>
                                            <Button variant="secondary" size="sm" disabled={action.busy || !buffered.paused} onClick={() => void action.run(() => invoke('audio:resume', {deviceId}))}>
                                                <Icon icon={Play} size={14}/>
                                                Resume
                                            </Button>
                                            <TextInput label="Seek to (s)" type="number" value={seekTo} disabled={!buffered.canSeek} onChange={event => setSeekTo(Number(event.target.value))} className="w-24" mono/>
                                            <Button variant="secondary" size="sm" disabled={action.busy || !buffered.canSeek} onClick={() => void action.run(() => invoke('audio:seek', {deviceId, seconds: seekTo}))}>
                                                <Icon icon={FastForward} size={14}/>
                                                Seek
                                            </Button>
                                        </div>
                                    </Card.Body>
                                </Card.Root>
                            </CardGrid>
                        )}
                    </>
                ) : (
                    <CardGrid flow="masonry">
                        <Card.Root>
                            <Card.Header title="Media URL" icon={ICONS.app}/>
                            <Card.Body className="gap-4">
                                <Field label="URL" hint="The device fetches this itself over a session of its own. This app sends only the URL.">
                                    <TextInput label="URL" placeholder="https://example.com/video.mp4" value={url} disabled={playing} onChange={event => setUrl(event.target.value)} mono/>
                                </Field>
                                <Field label="Start position (s)">
                                    <TextInput label="Start position (s)" type="number" value={position} disabled={playing} onChange={event => setPosition(Number(event.target.value))} className="w-28" mono/>
                                </Field>
                                <div className="flex flex-wrap items-center gap-2">
                                    <Button variant="primary" size="sm" disabled={!connected || playing || action.busy || url.trim().length === 0} onClick={() => void action.run(() => invoke('audio:playUrl', {deviceId, url: url.trim(), position}))}>
                                        <Icon icon={Play} size={14}/>
                                        Play URL
                                    </Button>
                                    <Button variant="secondary" size="sm" disabled={!playing || running !== 'url' || action.busy} onClick={() => void action.run(() => invoke('audio:stopUrl', {deviceId}))}>
                                        <Icon icon={Square} size={14}/>
                                        Stop
                                    </Button>
                                    <Button variant="secondary" size="sm" disabled={!playing || running !== 'url' || action.busy} onClick={() => void action.run(() => invoke('audio:waitForEnd', {deviceId}))}>
                                        <Icon icon={Hourglass} size={14}/>
                                        Wait for end
                                    </Button>
                                </div>
                                <div className="flex flex-wrap items-center gap-2">
                                    <Button variant="secondary" size="sm" disabled={!playing || running !== 'url' || action.busy} onClick={() => void action.run(() => invoke('audio:pause', {deviceId}))}>
                                        <Icon icon={Pause} size={14}/>
                                        Pause
                                    </Button>
                                    <Button variant="secondary" size="sm" disabled={!playing || running !== 'url' || action.busy} onClick={() => void action.run(() => invoke('audio:resume', {deviceId}))}>
                                        <Icon icon={Play} size={14}/>
                                        Resume
                                    </Button>
                                    <TextInput label="Seek to (s)" type="number" value={seekTo} disabled={!playing || running !== 'url'} onChange={event => setSeekTo(Number(event.target.value))} className="w-24" mono/>
                                    <Button variant="secondary" size="sm" disabled={!playing || running !== 'url' || action.busy} onClick={() => void action.run(() => invoke('audio:seek', {deviceId, seconds: seekTo}))}>
                                        <Icon icon={FastForward} size={14}/>
                                        Seek
                                    </Button>
                                </div>
                            </Card.Body>
                        </Card.Root>
                    </CardGrid>
                )}

                <Timing status={current}/>
                <Telemetry status={current}/>
            </CardGrid>
        </PanelBody>
    );
}

function Timing({status}: { readonly status: AudioStatus | null }) {
    const clock = status?.ptp ?? null;

    // A receiver streams without a device session, so only its PTP peer tells the protocol.
    const protocol = status?.timing ?? (clock === null ? null : 'ptp');

    if (protocol === null) {
        return (
            <Card.Root>
                <Card.Header title="Timing" icon={ICONS.timing}/>
                <Card.Body className="gap-4">
                    <p className="text-xs text-text-muted">The timing appears once an AirPlay session to this device is open.</p>
                </Card.Body>
            </Card.Root>
        );
    }

    const clockEntries: [string, string][] = protocol === 'ptp' && clock !== null
        ? [
            ['Role', clock.role === 'slave' ? 'following the receiver' : 'grandmaster'],
            ['Grandmaster', clock.grandmaster],
            ['Path delay', clock.delayNs === null ? 'none' : `${(clock.delayNs / 1000).toFixed(0)} µs`],
            ['Samples', String(clock.samples)],
            ['Sessions', String(clock.sessions)]
        ]
        : [];

    return (
        <Card.Root>
            <Card.Header title="Timing" icon={ICONS.timing}/>
            <Card.Body className="gap-4">
                <StatGrid entries={[['Protocol', protocol], ...clockEntries]}/>
            </Card.Body>
        </Card.Root>
    );
}

function Telemetry({status}: { readonly status: AudioStatus | null }) {
    const buffer = status?.telemetry?.sourceBuffer ?? null;

    if (buffer === null) {
        return (
            <Card.Root>
                <Card.Header title="Telemetry" icon={ICONS.telemetry}/>
                <Card.Body className="gap-4">
                    <p className="text-xs text-text-muted">The source buffer appears once a PCM stream runs from a source that buffers.</p>
                </Card.Body>
            </Card.Root>
        );
    }

    return (
        <Card.Root>
            <Card.Header title="Telemetry" icon={ICONS.telemetry}/>
            <Card.Body className="gap-4">
                <KeyValueList>
                    <KeyValue label="Source buffer">
                        <span className="flex flex-wrap items-center gap-2">
                            <Meter
                                label="Source buffer"
                                value={buffer.bufferedBytes}
                                max={Math.max(buffer.bufferLimit, buffer.peakBufferedBytes, 1)}
                                marks={[buffer.bufferLimit]}
                                valueText={formatBytes(buffer.bufferedBytes)}
                                className="w-32"
                            />
                            {`${formatBytes(buffer.bufferedBytes)}, peak ${formatBytes(buffer.peakBufferedBytes)}, pause at ${formatBytes(buffer.bufferLimit)}`}
                            <StatusPill status={buffer.paused ? 'warning' : 'ok'}>{buffer.paused ? 'producer paused' : 'producer running'}</StatusPill>
                        </span>
                    </KeyValue>
                </KeyValueList>
            </Card.Body>
        </Card.Root>
    );
}
