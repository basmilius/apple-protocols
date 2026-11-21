import { useMemo, useState } from 'react';
import { RefreshCw, TrendingDown, Volume2, VolumeX } from 'lucide-react';
import { type DeviceCall, useDevice, useDeviceCall } from '@/panels/hooks';
import type { PanelProps } from '@/panels/registry';
import { NotConnected, NumberInput, numberOf, ResultBlock, Row, setsLevel, VOLUME_ADJUSTMENT_ITEMS, VOLUME_ADJUSTMENTS, VolumeControls, VolumeModePill, valueOf } from '@/panels/sdk-shared';
import { ButtonGroup, Card, CardGrid, CommandButton, ControlRow, CountPill, DisabledReason, IconButton, ICONS, MiddleTruncate, PanelBody, Select, type SelectItem, Slider, StatusPill, TextInput } from '@/ui';

function toDevice(percent: number): number {
    return percent / 100;
}

/* Select items need a non-empty value; this one stands for "no output device given". */
const DEFAULT_OUTPUT = '-';

function OutputVolume({uid, name, volume, call, connected}: { readonly uid: string; readonly name: string; readonly volume: number; readonly call: DeviceCall; readonly connected: boolean }) {
    const [dragging, setDragging] = useState<number | null>(null);
    const level = dragging ?? Math.round(volume * 100);

    return (
        <div className="flex flex-col gap-1.5 py-2">
            <div className="flex items-center gap-2">
                <span className="min-w-0 truncate text-xs text-text">{name || uid}</span>
                <MiddleTruncate text={uid} className="mono min-w-0 grow text-text-faint"/>
                <ButtonGroup>
                    <IconButton icon={RefreshCw} label="Read the volume" size="sm" disabled={!connected} onClick={() => void call('mediaRemote', 'volume.getForDevice', [uid])}/>
                    <IconButton icon={VolumeX} label="Mute" size="sm" disabled={!connected} onClick={() => void call('mediaRemote', 'volume.muteDevice', [uid])}/>
                    <IconButton icon={Volume2} label="Unmute" size="sm" disabled={!connected} onClick={() => void call('mediaRemote', 'volume.unmuteDevice', [uid])}/>
                </ButtonGroup>
            </div>
            <div className="flex items-center gap-1">
                <Slider
                    label={`Volume of ${name}`}
                    value={level}
                    min={0}
                    max={100}
                    heading={false}
                    disabled={!connected}
                    className="w-full"
                    onValueChange={setDragging}
                    onValueCommitted={next => {
                        setDragging(null);
                        void call('mediaRemote', 'volume.setForDevice', [uid, toDevice(next)]);
                    }}
                />
                <span className="w-10 shrink-0 text-right text-xs tabular-nums text-text-muted">{level}%</span>
            </div>
        </div>
    );
}

export function VolumePanel({deviceId}: PanelProps) {
    const {snapshot, connected} = useDevice(deviceId);
    const call = useDeviceCall(deviceId);

    const [fadeTarget, setFadeTarget] = useState('20');
    const [fadeDuration, setFadeDuration] = useState('2000');
    const [adjustment, setAdjustment] = useState('IncrementSmall');
    const [adjustUid, setAdjustUid] = useState(DEFAULT_OUTPUT);
    const [audioMode, setAudioMode] = useState('default');
    const [listeningMode, setListeningMode] = useState('Default');
    const [fadeType, setFadeType] = useState('0');

    const volume = snapshot?.volume ?? null;
    const outputDevices = snapshot?.outputDevices ?? [];
    const control = volume?.control ?? 'none';
    const fadeBlocked = !connected ? 'Connect the device first.' : !setsLevel(control) ? 'Fading needs absolute volume control, which this device does not offer.' : null;

    const outputItems = useMemo<SelectItem<string>[]>(
        () => [{value: DEFAULT_OUTPUT, label: 'This device'}, ...outputDevices.map(output => ({value: output.uid, label: output.name || output.uid}))],
        [outputDevices]
    );

    return (
        <PanelBody>
            <CardGrid columns={1}>
                {!connected && <NotConnected/>}

                <CardGrid flow="masonry">
                    <Card.Root>
                        <Card.Header title="Volume" icon={ICONS.volume}>
                            {connected && <VolumeModePill control={control}/>}
                            {volume?.muted && <StatusPill status="warning" icon={VolumeX}>muted</StatusPill>}
                        </Card.Header>
                        <Card.Body className="gap-4">
                            <VolumeControls volume={volume} connected={connected} call={call}/>
                            {connected && control !== 'none' && (
                                <Row>
                                    <ButtonGroup>
                                        <IconButton icon={VolumeX} label="Mute" onClick={() => void call('device', 'volume.mute')}/>
                                        <IconButton icon={Volume2} label="Unmute" onClick={() => void call('device', 'volume.unmute')}/>
                                    </ButtonGroup>
                                    <CommandButton label="Read" icon={RefreshCw} tooltip="mediaRemote.volume.get" run={() => call('mediaRemote', 'volume.get')}/>
                                </Row>
                            )}
                            <p className="text-xs text-text-faint">{`The receiver reports volume as ${volume?.available ? 'available' : 'unavailable'}; the control mode above decides what the SDK sends.`}</p>
                        </Card.Body>
                    </Card.Root>

                    <Card.Root>
                        <Card.Header title="Fade and adjust" icon={TrendingDown}/>
                        <Card.Body className="gap-4">
                            <ControlRow label="Fade" icon={TrendingDown} hint="Target level in percent, over a duration in milliseconds.">
                                <NumberInput label="Fade target in percent" value={fadeTarget} onValueChange={setFadeTarget}/>
                                <NumberInput label="Fade duration in milliseconds" value={fadeDuration} onValueChange={setFadeDuration}/>
                                <DisabledReason reason={fadeBlocked}>
                                    <CommandButton
                                        label="Fade"
                                        variant="primary"
                                        icon={TrendingDown}
                                        tooltip="volume.fade"
                                        run={() => call('device', 'volume.fade', [toDevice(numberOf(fadeTarget, 20)), numberOf(fadeDuration, 2000)])}
                                        disabled={fadeBlocked !== null}
                                    />
                                </DisabledReason>
                            </ControlRow>
                            <ControlRow label="Adjust" icon={ICONS.volume}>
                                <Select label="Adjustment" value={adjustment} onValueChange={setAdjustment} items={VOLUME_ADJUSTMENT_ITEMS} size="sm"/>
                            </ControlRow>
                            <ControlRow label="On output" icon={ICONS.outputDevice}>
                                <Select label="Output device" value={adjustUid} onValueChange={setAdjustUid} items={outputItems} size="sm"/>
                                <CommandButton
                                    label="Adjust"
                                    tooltip="mediaRemote.volume.adjust"
                                    run={() => call('mediaRemote', 'volume.adjust', adjustUid === DEFAULT_OUTPUT ? [valueOf(VOLUME_ADJUSTMENTS, adjustment)] : [valueOf(VOLUME_ADJUSTMENTS, adjustment), adjustUid])}
                                    disabled={!connected}
                                />
                            </ControlRow>
                        </Card.Body>
                    </Card.Root>

                    <Card.Root>
                        <Card.Header title="Output devices" icon={ICONS.outputDevice}><CountPill>{outputDevices.length}</CountPill></Card.Header>
                        <Card.Body className="gap-4">
                            {outputDevices.length === 0 ? (
                                <p className="text-xs text-text-muted">The device reports no separate output devices.</p>
                            ) : (
                                <div className="flex flex-col divide-y divide-border-soft">
                                    {outputDevices.map(output => (
                                        <OutputVolume key={output.uid} uid={output.uid} name={output.name} volume={output.volume} call={call} connected={connected}/>
                                    ))}
                                </div>
                            )}
                        </Card.Body>
                    </Card.Root>
                </CardGrid>

                <CardGrid flow="masonry" title="Capabilities and sound modes" icon={ICONS.info}>
                    <Card.Root>
                        <Card.Header title="Volume capabilities" icon={ICONS.info}/>
                        <Card.Body className="gap-4">
                            <Row>
                                <ResultBlock label="Capabilities" tooltip="mediaRemote.state.volumeCapabilities" run={() => call('mediaRemote', 'state.volumeCapabilities')} disabled={!connected}/>
                                <ResultBlock label="Available" tooltip="mediaRemote.state.volumeAvailable" run={() => call('mediaRemote', 'state.volumeAvailable')} disabled={!connected}/>
                                <ResultBlock label="Output device UID" tooltip="mediaRemote.state.outputDeviceUID" run={() => call('mediaRemote', 'state.outputDeviceUID')} disabled={!connected}/>
                            </Row>
                            <Row>
                                <ResultBlock
                                    label="Ask the device"
                                    tooltip="mediaRemote.volume.capabilitiesOf, for the output picked under Adjust"
                                    run={() => call('mediaRemote', 'volume.capabilitiesOf', adjustUid === DEFAULT_OUTPUT ? [] : [adjustUid])}
                                    disabled={!connected}
                                />
                            </Row>
                        </Card.Body>
                    </Card.Root>

                    <Card.Root collapsible defaultOpen={false}>
                        <Card.Header title="Sound modes" icon={ICONS.experimental}/>
                        <Card.Body className="gap-4">
                            <p className="text-xs text-text-muted">These go straight to the AirPlay session and its MRP remote. Most receivers answer only a subset, and a HomePod answers different ones than an Apple TV.</p>
                            <ControlRow label="Audio mode" icon={ICONS.audio}>
                                <TextInput label="Audio mode" mono className="h-7 min-w-0 flex-1 basis-40" value={audioMode} onChange={event => setAudioMode(event.target.value)}/>
                                <CommandButton label="Set" tooltip="airplay.control.setAudioMode" run={() => call('airplay', 'control.setAudioMode', [audioMode])} disabled={!connected}/>
                            </ControlRow>
                            <ControlRow label="Listening mode" icon={ICONS.outputDevice}>
                                <TextInput label="Listening mode" mono className="h-7 min-w-0 flex-1 basis-40" value={listeningMode} onChange={event => setListeningMode(event.target.value)}/>
                                <CommandButton label="Set" tooltip="mediaRemote.outputDevices.setListeningMode" run={() => call('mediaRemote', 'outputDevices.setListeningMode', [listeningMode])} disabled={!connected}/>
                            </ControlRow>
                            <ControlRow label="Audio fade type" icon={TrendingDown}>
                                <NumberInput label="Audio fade type" value={fadeType} onValueChange={setFadeType} className="w-14"/>
                                <CommandButton label="Fade" tooltip="mediaRemote.volume.audioFade" run={() => call('mediaRemote', 'volume.audioFade', [numberOf(fadeType, 0)])} disabled={!connected}/>
                            </ControlRow>
                            <ControlRow label="Conversation detection" icon={ICONS.lyrics}>
                                <ButtonGroup>
                                    <CommandButton label="On" tooltip="mediaRemote.outputDevices.setConversationDetectionEnabled(true)" run={() => call('mediaRemote', 'outputDevices.setConversationDetectionEnabled', [true])} disabled={!connected}/>
                                    <CommandButton label="Off" tooltip="mediaRemote.outputDevices.setConversationDetectionEnabled(false)" run={() => call('mediaRemote', 'outputDevices.setConversationDetectionEnabled', [false])} disabled={!connected}/>
                                </ButtonGroup>
                            </ControlRow>
                        </Card.Body>
                    </Card.Root>
                </CardGrid>
            </CardGrid>
        </PanelBody>
    );
}
