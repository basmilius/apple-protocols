import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, ListEnd, ListMusic, ListX, Play, RefreshCw, Trash2 } from 'lucide-react';
import type { QueueEndAction, QueueItem } from '@apple-protocols/devices';
import { formatDuration } from '@shared/helpers';
import { useDevice, useDeviceCall, useDeviceEvents } from '@/panels/hooks';
import type { PanelProps } from '@/panels/registry';
import { NotConnected, NumberInput, numberOf, PanelLink, Row } from '@/panels/sdk-shared';
import { Card, CardGrid, CommandButton, ControlRow, CountPill, KeyValue, KeyValueList, PanelBody, Pill, Select, StatusBar } from '@/ui';

const QUEUE_COMMANDS = ['PlayItemInPlaybackQueue', 'RemoveFromPlaybackQueue', 'ReorderPlaybackQueue', 'ClearUpNextQueue', 'ChangeQueueEndAction'];
const END_ACTION_ITEMS = (['clear', 'none', 'reset', 'autoplay'] as const).map(action => ({value: action, label: action}));

function isItems(value: unknown): value is readonly QueueItem[] {
    return Array.isArray(value);
}

export function QueuePanel({deviceId}: PanelProps) {
    const {snapshot, connected} = useDevice(deviceId);
    const call = useDeviceCall(deviceId);
    const changes = useDeviceEvents(deviceId, {sources: ['state'], names: ['queue.change'], limit: 1});

    const [fetched, setFetched] = useState<readonly QueueItem[]>([]);
    const [before, setBefore] = useState('2');
    const [after, setAfter] = useState('10');
    const [endAction, setEndAction] = useState<QueueEndAction>('clear');
    const [current, setCurrent] = useState<{readonly endAction: unknown; readonly supported: unknown} | null>(null);

    const changed = changes.at(-1)?.payload[0];
    const items = isItems(changed) ? changed : fetched;
    const supported = snapshot?.supportedCommands ?? [];

    useEffect(() => {
        if (!connected) {
            return;
        }

        void call('device', 'queue.items').then(value => setFetched(isItems(value) ? value : []), () => undefined);
    }, [call, connected]);

    const refresh = async (): Promise<unknown> => {
        const value = await call('device', 'queue.refresh', [{before: numberOf(before, 0), after: numberOf(after, 10)}]);

        setFetched(isItems(value) ? value : []);

        return undefined;
    };

    const readEndAction = async (): Promise<unknown> => {
        const value = {
            endAction: await call('device', 'queue.endAction'),
            supported: await call('device', 'queue.supportedEndActions')
        };

        setCurrent(value);

        return undefined;
    };

    return (
        <PanelBody>
            <CardGrid columns={1}>
                <StatusBar banner={!connected && <NotConnected/>}>
                    <CountPill>{`${items.length} items`}</CountPill>
                    {QUEUE_COMMANDS.map(command => (
                        <Pill key={command} tone={supported.includes(command) ? 'accent' : 'muted'}>{command}</Pill>
                    ))}
                    <PanelLink panel="playback" label="Playback"/>
                </StatusBar>

                <CardGrid flow="masonry">
                    <Card.Root>
                        <Card.Header title="Queue" icon={ListMusic}/>
                        <Card.Body className="gap-4">
                            <ControlRow label="Range" icon={RefreshCw} hint="Items before and after the current one.">
                                <NumberInput label="Items before" value={before} onValueChange={setBefore} className="w-14"/>
                                <NumberInput label="Items after" value={after} onValueChange={setAfter} className="w-14"/>
                                <CommandButton label="Refresh" variant="primary" icon={RefreshCw} tooltip="queue.refresh" showResult={false} run={refresh} disabled={!connected}/>
                                <CommandButton label="Clear up next" variant="danger" icon={ListX} tooltip="queue.clearUpNext" run={() => call('device', 'queue.clearUpNext')} disabled={!connected}/>
                            </ControlRow>

                            {items.length === 0 ? (
                                <p className="text-xs text-text-muted">No items. Refresh to ask the device for the queue.</p>
                            ) : (
                                <div className="flex flex-col divide-y divide-border-soft">
                                    {items.map((item, index) => (
                                        <div key={`${item.id}-${index}`} className="flex items-center gap-2 py-1.5">
                                            <span className="w-6 shrink-0 text-right text-xs tabular-nums text-text-faint">{index}</span>
                                            <div className="flex min-w-0 grow flex-col">
                                                <span className="truncate text-xs text-text">{item.title || item.id}</span>
                                                <span className="truncate text-xs text-text-muted">{[item.artist, item.album].filter(Boolean).join(' · ')}</span>
                                            </div>
                                            {item.isCurrent && <Pill tone="accent">current</Pill>}
                                            <span className="w-12 shrink-0 text-xs tabular-nums text-text-muted">{formatDuration(item.duration)}</span>
                                            <CommandButton label="Play" icon={Play} iconOnly tooltip="queue.play" run={() => call('device', 'queue.play', [item.id])} disabled={!connected || item.isCurrent}/>
                                            <CommandButton label="Move up" icon={ArrowUp} iconOnly tooltip="queue.move, after the item two places up" run={() => call('device', 'queue.move', [item.id, {after: items[index - 2].id}])} disabled={!connected || index < 2}/>
                                            <CommandButton label="Move down" icon={ArrowDown} iconOnly tooltip="queue.move, after the next item" run={() => call('device', 'queue.move', [item.id, {after: items[index + 1].id}])} disabled={!connected || index >= items.length - 1}/>
                                            <CommandButton label="Remove" variant="danger" icon={Trash2} iconOnly tooltip="queue.remove" run={() => call('device', 'queue.remove', [item.id])} disabled={!connected || item.isCurrent}/>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </Card.Body>
                    </Card.Root>

                    <Card.Root>
                        <Card.Header title="End of the queue" icon={ListEnd}/>
                        <Card.Body className="gap-4">
                            <KeyValueList>
                                <KeyValue label="End action" icon={ListEnd}>{current ? String(current.endAction ?? '-') : '-'}</KeyValue>
                                <KeyValue label="Supported" icon={ListEnd}>{current && Array.isArray(current.supported) ? current.supported.join(', ') || '-' : '-'}</KeyValue>
                            </KeyValueList>
                            <Row>
                                <CommandButton label="Read" tooltip="queue.endAction, queue.supportedEndActions" showResult={false} run={readEndAction} disabled={!connected}/>
                            </Row>
                            <ControlRow label="Set end action" icon={ListEnd}>
                                <Select label="End action" value={endAction} onValueChange={value => setEndAction(value as QueueEndAction)} items={END_ACTION_ITEMS} size="sm"/>
                                <CommandButton label="Set" tooltip="queue.setEndAction" run={() => call('device', 'queue.setEndAction', [endAction])} disabled={!connected}/>
                            </ControlRow>
                        </Card.Body>
                    </Card.Root>
                </CardGrid>
            </CardGrid>
        </PanelBody>
    );
}
