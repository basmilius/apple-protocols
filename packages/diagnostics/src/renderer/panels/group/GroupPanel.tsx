import { useEffect, useState } from 'react';
import { Minus, Plus, RefreshCw, Square } from 'lucide-react';
import type { AudioSourceSpec, DiscoveredDeviceInfo, GroupMemberStatus, GroupStatus } from '@shared/contract';
import { invoke, on } from '@/client';
import { DEFAULT_SOURCE, SourcePicker } from '@/panels/shared-media/SourcePicker';
import { useDevices } from '@/state/devices';
import { Banner, Button, Card, CardGrid, Checkbox, EmptyState, Icon, IconButton, ICONS, PanelBody, RelativeTime, Slider, StatusBar, StatusPill, Table, Toggle, useAsyncAction } from '@/ui';

const DEFAULT_VOLUME_DB = -20;

const COLUMNS = [{width: 'minmax(0,1fr)'}, {width: '6rem'}, {width: '4rem'}, {width: '4.5rem', align: 'end'}, {width: 'minmax(0,1.5fr)', hideBelow: 'lg'}] as const;

/** A connected Apple TV or HomePod streams over its session; a receiver needs no session. */
function canStream(device: DiscoveredDeviceInfo): boolean {
    if (device.services.airplay === null) {
        return false;
    }

    return device.deviceType === 'receiver' || (device.deviceType !== 'unknown' && device.session === 'connected');
}

function useGroupStatus(): GroupStatus | null {
    const [status, setStatus] = useState<GroupStatus | null>(null);

    useEffect(() => {
        void invoke('group:status', undefined).then(setStatus, () => setStatus(null));

        return on('group:status', setStatus);
    }, []);

    return status;
}

function isActive(member: GroupMemberStatus | undefined): boolean {
    return member?.state === 'joining' || member?.state === 'playing';
}

function stateTone(member: GroupMemberStatus): 'ok' | 'busy' | 'error' | 'off' {
    switch (member.state) {
        case 'playing':
            return 'ok';

        case 'joining':
            return 'busy';

        case 'failed':
            return 'error';

        default:
            return 'off';
    }
}

/** Streams one source to several devices in sync, with one anchor and one latency for the group. */
export function GroupPanel() {
    const devices = useDevices(state => state.devices);
    const scanning = useDevices(state => state.scanning);
    const scan = useDevices(state => state.scan);
    const status = useGroupStatus();
    const [source, setSource] = useState<AudioSourceSpec>(DEFAULT_SOURCE);
    const [chosen, setChosen] = useState<readonly string[]>([]);
    const [volumes, setVolumes] = useState<Readonly<Record<string, number>>>({});
    const [forceNtp, setForceNtp] = useState(false);
    const action = useAsyncAction();

    const playing = status?.playing === true;
    const candidates = devices.filter(canStream);
    const memberOf = (deviceId: string): GroupMemberStatus | undefined => status?.members.find(member => member.deviceId === deviceId && isActive(member));
    const volumeOf = (deviceId: string): number => volumes[deviceId] ?? DEFAULT_VOLUME_DB;
    const picked = chosen.filter(deviceId => candidates.some(device => device.id === deviceId));
    const failure = action.failure ?? status?.error ?? null;

    const toggle = (deviceId: string, checked: boolean): void => {
        setChosen(current => checked ? [...current, deviceId] : current.filter(entry => entry !== deviceId));
    };

    const start = (): void => {
        void action.run(() => invoke('group:start', {source, forceNtp, members: picked.map(deviceId => ({deviceId, volumeDb: volumeOf(deviceId)}))}));
    };

    return (
        <PanelBody>
            <CardGrid columns={1}>
                <StatusBar banner={failure && <Banner placement="inline" tone="error" icon={ICONS.warning} message={failure}/>}>
                    <StatusPill status={playing ? 'busy' : 'off'} icon={playing ? ICONS.audio : undefined}>
                        {playing ? `${status?.members.filter(isActive).length ?? 0} playing` : 'idle'}
                    </StatusPill>
                    {status?.source && <span className="min-w-0 truncate">{status.source}</span>}
                    {playing && status?.startedAt != null && (
                        <span className="flex items-center gap-1">
                            started <RelativeTime at={status.startedAt}/>
                        </span>
                    )}
                </StatusBar>

                <CardGrid flow="masonry">
                    <Card.Root>
                        <Card.Header title="Devices" icon={ICONS.outputDevice}><IconButton icon={RefreshCw} label="Scan for devices" size="sm" disabled={scanning} onClick={() => void scan(true)}/></Card.Header>
                        <Card.Body className="gap-4">
                            <p className="text-xs text-text-muted">
                                Connect an Apple TV or HomePod first; another AirPlay receiver needs no connection. Every member gets the same RTP timestamps and the same anchor, so the receivers render together. Never add a member of a stereo pair or home theater next to its leader: the leader feeds the others.
                            </p>
                            {candidates.length === 0 ? (
                                <EmptyState icon={ICONS.outputDevice}>No device can stream. Scan, and connect an Apple TV or HomePod.</EmptyState>
                            ) : candidates.map(device => {
                                const member = memberOf(device.id);

                                return (
                                    <div key={device.id} className="flex flex-wrap items-center gap-3">
                                        <Checkbox label={`Include ${device.name}`} checked={picked.includes(device.id)} disabled={playing} onCheckedChange={checked => toggle(device.id, checked)}/>
                                        <span className="min-w-40 text-xs">
                                            {device.name}
                                            <span className="text-text-muted">{`, ${device.deviceType}`}</span>
                                        </span>
                                        <Slider
                                            label={`Volume of ${device.name} in dB`}
                                            value={volumeOf(device.id)}
                                            min={-30}
                                            max={0}
                                            step={1}
                                            unit=" dB"
                                            heading={false}
                                            className="w-48"
                                            onValueChange={value => setVolumes(current => ({...current, [device.id]: value}))}
                                            onValueCommitted={value => member?.state === 'playing' && void action.run(() => invoke('group:setVolume', {deviceId: device.id, volumeDb: value}))}
                                        />
                                        <span className="mono text-xs">{`${volumeOf(device.id)} dB`}</span>
                                        {playing && (isActive(member) ? (
                                            <Button variant="secondary" size="sm" disabled={action.busy} onClick={() => void action.run(() => invoke('group:remove', {deviceId: device.id}))}>
                                                <Icon icon={Minus} size={14}/>
                                                Remove
                                            </Button>
                                        ) : (
                                            <Button variant="secondary" size="sm" disabled={action.busy} onClick={() => void action.run(() => invoke('group:add', {deviceId: device.id, volumeDb: volumeOf(device.id)}))}>
                                                <Icon icon={Plus} size={14}/>
                                                Add
                                            </Button>
                                        ))}
                                    </div>
                                );
                            })}
                        </Card.Body>
                    </Card.Root>

                    <Card.Root>
                        <Card.Header title="Source" icon={ICONS.source}/>
                        <Card.Body className="gap-4">
                            <SourcePicker value={source} onValueChange={setSource} disabled={playing}/>
                        </Card.Body>
                    </Card.Root>
                </CardGrid>

                <label className="flex items-center gap-2 text-xs text-text-muted">
                    <Toggle label="Force NTP timing" checked={forceNtp} onCheckedChange={setForceNtp} disabled={playing}/>
                    Force NTP timing: every member gets its own connection without PTP, as on a host that cannot bind UDP 319 and 320.
                </label>

                <div className="flex flex-wrap items-center gap-2">
                    <Button variant="primary" size="sm" disabled={playing || action.busy || picked.length < 2} onClick={start}>
                        <Icon icon={ICONS.audio} size={14}/>
                        Start group stream
                    </Button>
                    <Button variant="secondary" size="sm" disabled={!playing || action.busy} onClick={() => void action.run(() => invoke('group:stop', undefined))}>
                        <Icon icon={Square} size={14}/>
                        Stop
                    </Button>
                    {!playing && picked.length < 2 && <span className="text-xs text-text-muted">Pick two or more devices.</span>}
                </div>

                <Card.Root>
                    <Card.Header title="Members" icon={ICONS.multiroom}/>
                    <Card.Body className="gap-4">
                        {status === null || status.members.length === 0 ? (
                            <EmptyState icon={ICONS.multiroom}>The members show up here once a group stream starts.</EmptyState>
                        ) : (
                            <Table.Root label="Members" columns={COLUMNS} density="compact">
                                {status.members.map((member, index) => (
                                    <Table.Row key={`${member.deviceId}-${index}`} muted={!isActive(member)}>
                                        <Table.Cell truncate>{member.name}</Table.Cell>
                                        <Table.Cell>
                                            <StatusPill status={stateTone(member)}>{member.state}</StatusPill>
                                        </Table.Cell>
                                        <Table.Cell mono>{member.timing ?? '-'}</Table.Cell>
                                        <Table.Cell mono>{`${member.volumeDb} dB`}</Table.Cell>
                                        <Table.Cell truncate>{member.error ?? ''}</Table.Cell>
                                    </Table.Row>
                                ))}
                            </Table.Root>
                        )}
                    </Card.Body>
                </Card.Root>
            </CardGrid>
        </PanelBody>
    );
}
