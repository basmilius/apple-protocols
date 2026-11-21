import { useEffect, useState } from 'react';
import { Chart, createChart } from '@adecore/charts';
import { formatBytes } from '@adecore/ui/format';
import { CircleX, type LucideIcon } from 'lucide-react';
import type { TrafficProtocol } from '@shared/contract';
import { formatTime } from '@shared/helpers';
import { STATISTICS_INTERVAL_MS, STATISTICS_PROTOCOLS, STATISTICS_WINDOW_MS, type LogBucket, type MessageType, type StatisticsSnapshot, type TrafficBucket } from '@shared/statistics';
import { invoke, messageOf } from '@/client';
import type { PanelProps } from '@/panels/registry';
import { Card, CardGrid, EmptyState, FormError, Icon, ICONS, PanelBody, StatStrip } from '@/ui';

const PROTOCOL_LABELS: Record<TrafficProtocol, string> = {
    dataStream: 'Data stream',
    eventStream: 'Event stream',
    companionLink: 'Companion Link',
    rtsp: 'RTSP',
    proxy: 'Proxy'
};

const TrafficChart = createChart<TrafficBucket>();
const LogChart = createChart<LogBucket>();
const TypeChart = createChart<MessageType>();

function formatTimeOfDay(timestamp: string | number): string {
    return formatTime(Number(timestamp)).slice(0, 8);
}

function useStatistics(deviceId: string | null) {
    const [result, setResult] = useState<{deviceId: string | null; snapshot: StatisticsSnapshot} | null>(null);
    const [failure, setFailure] = useState<{deviceId: string | null; message: string} | null>(null);

    useEffect(() => {
        let active = true;
        let timer: ReturnType<typeof setTimeout>;

        const poll = async (): Promise<void> => {
            try {
                const snapshot = await invoke('statistics:history', {deviceId});

                if (active) {
                    setResult({deviceId, snapshot});
                    setFailure(null);
                }
            } catch (error) {
                if (active) {
                    setFailure({deviceId, message: messageOf(error)});
                }
            } finally {
                if (active) {
                    timer = setTimeout(() => void poll(), STATISTICS_INTERVAL_MS);
                }
            }
        };

        void poll();

        return () => {
            active = false;
            clearTimeout(timer);
        };
    }, [deviceId]);

    return {
        snapshot: result?.deviceId === deviceId ? result.snapshot : null,
        error: failure?.deviceId === deviceId ? failure.message : null
    };
}

function FigureLabel({icon, label}: { readonly icon: LucideIcon; readonly label: string }) {
    return (
        <span className="inline-flex items-center gap-1.5">
            <Icon icon={icon} size={12}/>
            {label}
        </span>
    );
}

export function StatisticsPanel({deviceId}: PanelProps) {
    const {snapshot, error} = useStatistics(deviceId);

    if (snapshot === null) {
        return (
            <div className="grid h-full place-items-center p-4">
                {error ? <FormError>{error}</FormError> : <EmptyState icon={ICONS.statistics} busy>Loading statistics.</EmptyState>}
            </div>
        );
    }

    const {start, messages, bytes, types, problems, totals} = snapshot;
    const xOptions = {min: start, max: start + STATISTICS_WINDOW_MS};

    return (
        <PanelBody>
            <CardGrid columns={1}>
                {error && <FormError>{error}</FormError>}
                <StatStrip.Root>
                    <StatStrip.Item label={<FigureLabel icon={ICONS.received} label="Received"/>} value={String(totals.received)}/>
                    <StatStrip.Item label={<FigureLabel icon={ICONS.sent} label="Sent"/>} value={String(totals.sent)}/>
                    <StatStrip.Item label={<FigureLabel icon={ICONS.traffic} label="Bytes"/>} value={formatBytes(totals.bytes)}/>
                    <StatStrip.Item label={<FigureLabel icon={ICONS.warning} label="Warnings"/>} value={String(totals.warnings)}/>
                    <StatStrip.Item label={<FigureLabel icon={CircleX} label="Errors"/>} value={String(totals.errors)}/>
                </StatStrip.Root>
                <p className="-mt-2 text-xs text-text-faint">Last 30 minutes, in two-second intervals. History builds while the app runs and survives clearing logs or traffic.</p>
                <Chart.Group>
                    <CardGrid columns={1}>
                        <Card.Root>
                            <Card.Header title="Messages per two seconds" icon={ICONS.traffic}/>
                            <Card.Body className="gap-4">
                                <TrafficChart.Root data={messages} x="at" xScale="time" step={STATISTICS_INTERVAL_MS} xOptions={xOptions} y={{integer: true}} label="Messages per two seconds, per protocol" height={180}>
                                    <TrafficChart.Grid/>
                                    <TrafficChart.XAxis format={formatTimeOfDay}/>
                                    <TrafficChart.YAxis/>
                                    {STATISTICS_PROTOCOLS.map(protocol => (
                                        <TrafficChart.Area key={protocol} value={protocol} label={PROTOCOL_LABELS[protocol]} curve="monotone" stack/>
                                    ))}
                                    <TrafficChart.Tooltip total/>
                                    <TrafficChart.Legend/>
                                </TrafficChart.Root>
                            </Card.Body>
                        </Card.Root>
                        <Card.Root>
                            <Card.Header title="Bytes per two seconds" icon={ICONS.statistics}/>
                            <Card.Body className="gap-4">
                                <TrafficChart.Root data={bytes} x="at" xScale="time" step={STATISTICS_INTERVAL_MS} xOptions={xOptions} format={formatBytes} label="Bytes per two seconds, per protocol" height={180}>
                                    <TrafficChart.Grid/>
                                    <TrafficChart.XAxis format={formatTimeOfDay}/>
                                    <TrafficChart.YAxis/>
                                    {STATISTICS_PROTOCOLS.map(protocol => (
                                        <TrafficChart.Area key={protocol} value={protocol} label={PROTOCOL_LABELS[protocol]} curve="monotone" stack/>
                                    ))}
                                    <TrafficChart.Tooltip total/>
                                </TrafficChart.Root>
                            </Card.Body>
                        </Card.Root>
                        <Card.Root>
                            <Card.Header title="Errors and warnings" icon={ICONS.warning}/>
                            <Card.Body className="gap-4">
                                <LogChart.Root data={problems} x="at" xScale="time" step={STATISTICS_INTERVAL_MS} xOptions={xOptions} y={{integer: true}} label="Errors and warnings per two seconds" height={120}>
                                    <LogChart.Grid/>
                                    <LogChart.XAxis format={formatTimeOfDay}/>
                                    <LogChart.YAxis ticks={3}/>
                                    <LogChart.Bars stack>
                                        <LogChart.Bar value="error" label="Errors" tone="error"/>
                                        <LogChart.Bar value="warn" label="Warnings" tone="needsYou"/>
                                    </LogChart.Bars>
                                    <LogChart.Tooltip/>
                                    <LogChart.Legend/>
                                </LogChart.Root>
                            </Card.Body>
                        </Card.Root>
                    </CardGrid>
                </Chart.Group>
                <Card.Root>
                    <Card.Header title="Message types" icon={ICONS.raw}/>
                    <Card.Body className="gap-4">
                        <TypeChart.Root data={types} x="type" orientation="horizontal" rowHeight={24} y={{integer: true}} label="Most frequent message types in the last 30 minutes">
                            <TypeChart.Grid/>
                            <TypeChart.XAxis/>
                            <TypeChart.YAxis ticks={4}/>
                            <TypeChart.Bars stack>
                                <TypeChart.Bar value="in" label="Received"/>
                                <TypeChart.Bar value="out" label="Sent" valueLabels/>
                            </TypeChart.Bars>
                            <TypeChart.Tooltip total/>
                            <TypeChart.Legend/>
                        </TypeChart.Root>
                    </Card.Body>
                </Card.Root>
            </CardGrid>
        </PanelBody>
    );
}
