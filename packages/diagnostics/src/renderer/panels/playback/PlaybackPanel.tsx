import { useMemo, useState } from 'react';
import clsx from 'clsx';
import type { LanguageGroup, LanguageOption, Languages as LanguagesResult } from '@apple-protocols/devices';
import { Bookmark, ChevronsRight, FastForward, Languages, ListMusic, ListPlus, type LucideIcon, Pause, Play, Repeat, Rewind, RotateCcw, RotateCw, Shuffle, SkipBack, SkipForward, Square, ThumbsDown, ThumbsUp, Timer } from 'lucide-react';
import type { CallRoot } from '@shared/contract';
import { formatDuration } from '@shared/helpers';
import { type DeviceCall, useDevice, useDeviceCall, usePlayhead } from '@/panels/hooks';
import type { PanelProps } from '@/panels/registry';
import {
    MEDIA_CONTROL_ITEMS,
    NotConnected,
    NumberInput,
    numberOf,
    PanelLink,
    REPEAT_MODE_ITEMS,
    ResultBlock,
    Row,
    SHUFFLE_MODE_ITEMS
} from '@/panels/sdk-shared';
import { Button, ButtonGroup, Card, CardGrid, CommandButton, ControlRow, CountPill, Icon, IconButton, ICONS, PanelBody, Pill, Select, Slider, StatusBar, StatusPill, TextInput, Tooltip } from '@/ui';

type CommandContext = {
    readonly call: DeviceCall;
    readonly supported: readonly string[];
    readonly connected: boolean;
};

type CommandProps = CommandContext & {
    readonly label: string;
    readonly command: string;
    readonly path: string;
    readonly args?: readonly unknown[];
    readonly icon?: LucideIcon;
    /* The device for what it offers, the MRP remote for the rarer commands. */
    readonly root?: CallRoot;
};

/* Unsupported commands stay enabled so their actual device behavior can be tested; a dot marks them. */
function Unsupported({command, supported}: { readonly command: string; readonly supported: readonly string[] }) {
    return supported.includes(command) ? null : <span aria-hidden className="pointer-events-none absolute -top-px -right-px size-1.5 rounded-full bg-status-needs-you"/>;
}

function PlaybackCommand({label, command, path, args, icon, root = 'device', call, supported, connected}: CommandProps) {
    const known = supported.includes(command);
    const tooltip = root === 'device' ? path : `${root}.${path}`;

    return (
        <span className={clsx('relative inline-flex', !known && 'opacity-60')}>
            <CommandButton label={label} icon={icon} tooltip={known ? tooltip : `${tooltip}, not in supportedCommands`} run={() => call(root, path, args)} disabled={!connected}/>
            <Unsupported command={command} supported={supported}/>
        </span>
    );
}

/* The toggle is the primary key; play, pause and stop are small, for testing the separate commands. */
function TransportKey({label, command, path, icon, primary = false, small = false, call, supported, connected}: CommandProps & { readonly icon: LucideIcon; readonly primary?: boolean; readonly small?: boolean }) {
    const known = supported.includes(command);
    const name = known ? label : `${label}, not in supportedCommands`;

    return (
        <span className={clsx('relative inline-flex', !known && 'opacity-60')}>
            {primary ? (
                <Tooltip label={name}>
                    <Button variant="primary" aria-label={name} disabled={!connected} onClick={() => void call('device', path)}>
                        <Icon icon={icon} size={16}/>
                    </Button>
                </Tooltip>
            ) : (
                <IconButton icon={icon} label={name} size={small ? 'sm' : undefined} disabled={!connected} onClick={() => void call('device', path)}/>
            )}
            <Unsupported command={command} supported={supported}/>
        </span>
    );
}

/* Track the drag locally and seek once on release. */
function Scrubber({elapsed, duration, connected, call}: { readonly elapsed: number; readonly duration: number; readonly connected: boolean; readonly call: DeviceCall }) {
    const [dragging, setDragging] = useState<number | null>(null);
    const position = dragging ?? elapsed;
    const max = duration > 0 ? duration : 100;

    return (
        <div className="flex items-center gap-1">
            <span className="w-12 shrink-0 text-right text-xs tabular-nums text-text-muted">{formatDuration(position)}</span>
            <Slider
                label="Position"
                value={Math.min(position, max)}
                min={0}
                max={max}
                step={1}
                heading={false}
                disabled={!connected || duration <= 0}
                className="w-full"
                onValueChange={setDragging}
                onValueCommitted={next => {
                    setDragging(null);
                    void call('device', 'playback.seek', [next]);
                }}
            />
            <span className="w-12 shrink-0 text-xs tabular-nums text-text-muted">{formatDuration(duration)}</span>
        </div>
    );
}

function HoldButton({label, icon, begin, end, call, connected}: { readonly label: string; readonly icon: LucideIcon; readonly begin: string; readonly end: string; readonly call: DeviceCall; readonly connected: boolean }) {
    return (
        <Button
            size="sm"
            variant="secondary"
            disabled={!connected}
            title={`mediaRemote.${begin} on press, ${end} on release`}
            onPointerDown={() => void call('mediaRemote', begin)}
            onPointerUp={() => void call('mediaRemote', end)}
            onPointerLeave={() => void call('mediaRemote', end)}
        >
            <Icon icon={icon} size={14}/>
            {label}
        </Button>
    );
}

function optionLabel(option: LanguageOption): string {
    const name = option.name || option.id || 'unnamed';

    return option.language ? `${name} (${option.language})` : name;
}

function LanguageGroupRow({group, current, context}: { readonly group: LanguageGroup; readonly current: readonly LanguageOption[]; readonly context: CommandContext }) {
    const playing = group.options.find(option => current.some(entry => entry.id === option.id)) ?? null;
    const [selected, setSelected] = useState(playing?.id ?? group.options[0]?.id ?? '');
    const option = group.options.find(entry => entry.id === selected) ?? null;
    const items = group.options.map(entry => ({value: entry.id, label: optionLabel(entry)}));
    const currentTrack = playing ? optionLabel(playing) : 'none';

    return (
        <ControlRow
            label={group.kind === 'audio' ? 'Audio' : group.kind === 'subtitles' ? 'Subtitles' : 'Unknown'}
            icon={Languages}
            hint={<span className="wrap-anywhere">{`Current track: ${currentTrack}`}</span>}
        >
            <Select label={`${group.kind} track`} value={selected} onValueChange={setSelected} items={items} size="sm"/>
            <PlaybackCommand {...context} label="Set" command="EnableLanguageOption" path="playback.setLanguage" args={[option]}/>
            {group.allowsNone && playing && <PlaybackCommand {...context} label="Off" command="DisableLanguageOption" path="playback.disableLanguage" args={[playing]}/>}
        </ControlRow>
    );
}

/* Fetches the tracks of the current item on request; a new item needs a new fetch. */
function LanguageSection({context}: { readonly context: CommandContext }) {
    const [languages, setLanguages] = useState<LanguagesResult | null>(null);

    const load = async (): Promise<unknown> => {
        const result = await context.call('device', 'nowPlaying.languages') as LanguagesResult | null;
        setLanguages(result);

        return result === null ? 'No current item' : `${result.groups.length} groups, ${result.current.length} current`;
    };

    return (
        <Card.Root span="full">
            <Card.Header title="Languages" icon={Languages}/>
            <Card.Body className="gap-4">
                <ControlRow label="Tracks" icon={ICONS.result}>
                    <CommandButton label="Fetch" tooltip="nowPlaying.languages" run={load} disabled={!context.connected}/>
                </ControlRow>
                {languages?.groups.map((group, index) => (
                    <LanguageGroupRow key={`${group.kind}-${index}-${group.options.map(option => option.id).join()}`} group={group} current={languages.current} context={context}/>
                ))}
                {languages && languages.groups.length === 0 && <p className="text-xs text-text-muted">The app reported no audio or subtitle tracks for this item.</p>}
            </Card.Body>
        </Card.Root>
    );
}

/* The session keeps these replies in its state rather than returning them. */
async function fetchThenRead(call: DeviceCall, fetch: string, read: string): Promise<unknown> {
    await call('companionLink', fetch);

    return await call('companionLink', read);
}

function CompanionMedia({call, connected}: { readonly call: DeviceCall; readonly connected: boolean }) {
    const [command, setCommand] = useState('Play');
    const [content, setContent] = useState('');
    const [contentError, setContentError] = useState<string | null>(null);

    const send = async (): Promise<unknown> => {
        const trimmed = content.trim();
        setContentError(null);

        if (trimmed.length === 0) {
            return await call('companionLink', 'media.command', [command]);
        }

        try {
            return await call('companionLink', 'media.command', [command, JSON.parse(trimmed)]);
        } catch (error) {
            setContentError(error instanceof Error ? error.message : String(error));

            throw error;
        }
    };

    return (
        <Card.Root span="full">
            <Card.Header title="Companion Link media" icon={ICONS.companionLink}/>
            <Card.Body className="gap-4">
                <Row>
                    <ResultBlock label="Now playing info" tooltip="companionLink.media.fetchNowPlayingInfo" run={() => call('companionLink', 'media.fetchNowPlayingInfo')} disabled={!connected} defaultDepth={3}/>
                    <ResultBlock label="Supported actions" tooltip="companionLink.media.fetchSupportedActions, then media.supportedActions" run={() => fetchThenRead(call, 'media.fetchSupportedActions', 'media.supportedActions')} disabled={!connected} defaultDepth={3}/>
                    <ResultBlock label="Media control status" tooltip="companionLink.media.fetchControlStatus, then media.capabilities" run={() => fetchThenRead(call, 'media.fetchControlStatus', 'media.capabilities')} disabled={!connected} defaultDepth={3}/>
                </Row>
                <ControlRow label="Media control" icon={ICONS.send}>
                    <Select label="Media control command" value={command} onValueChange={setCommand} items={MEDIA_CONTROL_ITEMS} size="sm"/>
                    <CommandButton label="Send" variant="primary" icon={ICONS.send} tooltip="companionLink.media.command" run={send} disabled={!connected}/>
                </ControlRow>
                <ControlRow label="Content (JSON)" icon={ICONS.result} hint="Optional, for example {&quot;volume&quot;:0.5}.">
                    <TextInput label="Command content as JSON" mono className="h-7 min-w-0 flex-1 basis-40" value={content} onChange={event => setContent(event.target.value)}/>
                </ControlRow>
                {contentError !== null && <p className="text-xs text-status-error">{contentError}</p>}
            </Card.Body>
        </Card.Root>
    );
}

export function PlaybackPanel({deviceId}: PanelProps) {
    const {snapshot, connected} = useDevice(deviceId);
    const call = useDeviceCall(deviceId);

    const [skipSeconds, setSkipSeconds] = useState('15');
    const [shuffleMode, setShuffleMode] = useState('off');
    const [repeatMode, setRepeatMode] = useState('off');
    const [rate, setRate] = useState('1');
    const [sleepSeconds, setSleepSeconds] = useState('1800');
    const [queueLength, setQueueLength] = useState('10');

    const supported = snapshot?.supportedCommands ?? [];
    const nowPlaying = snapshot?.nowPlaying ?? null;
    const elapsed = usePlayhead(nowPlaying, snapshot?.updatedAt);
    const playing = nowPlaying?.playbackState.toLowerCase() === 'playing';
    const companionConnected = snapshot?.connection.companionLink.connected === true;
    const context: CommandContext = {call, supported, connected};

    const modes = useMemo(() => {
        const player = snapshot?.clients.flatMap(client => client.players).find(entry => entry.isActive) ?? null;

        return {shuffle: player?.shuffleMode ?? '-', repeat: player?.repeatMode ?? '-'};
    }, [snapshot]);

    return (
        <PanelBody>
            <CardGrid columns={1}>
                <StatusBar banner={!connected && <NotConnected/>}>
                    <StatusPill status={playing ? 'ok' : 'off'}>{nowPlaying?.playbackState || 'unknown'}</StatusPill>
                    <CountPill>{`${supported.length} supported commands`}</CountPill>
                    {nowPlaying?.title && <span className="truncate text-text-muted">{nowPlaying.title}</span>}
                    <PanelLink panel="nowplaying" label="Now playing"/>
                </StatusBar>

                <CardGrid flow="masonry">
                    <Card.Root span="full">
                        <Card.Header title="Transport" icon={Play}/>
                        <Card.Body className="gap-4">
                            <Scrubber elapsed={elapsed} duration={nowPlaying?.duration ?? 0} connected={connected} call={call}/>
                            <div className="flex flex-wrap items-center gap-3">
                                <ButtonGroup>
                                    <TransportKey {...context} label="Previous" command="PreviousTrack" path="playback.previous" icon={SkipBack}/>
                                    <TransportKey {...context} primary label="Play or pause" command="TogglePlayPause" path="playback.togglePlayPause" icon={ICONS.playPause}/>
                                    <TransportKey {...context} label="Next" command="NextTrack" path="playback.next" icon={SkipForward}/>
                                </ButtonGroup>
                                <ButtonGroup>
                                    <TransportKey {...context} small label="Play" command="Play" path="playback.play" icon={Play}/>
                                    <TransportKey {...context} small label="Pause" command="Pause" path="playback.pause" icon={Pause}/>
                                    <TransportKey {...context} small label="Stop" command="Stop" path="playback.stop" icon={Square}/>
                                </ButtonGroup>
                                <HoldButton label="Rewind" icon={Rewind} begin="commands.beginRewind" end="commands.endRewind" call={call} connected={connected}/>
                                <HoldButton label="Fast forward" icon={FastForward} begin="commands.beginFastForward" end="commands.endFastForward" call={call} connected={connected}/>
                            </div>
                            <ControlRow label="Skip (seconds)" icon={RotateCw}>
                                <NumberInput label="Skip seconds" value={skipSeconds} onValueChange={setSkipSeconds}/>
                                <PlaybackCommand {...context} label="Back" icon={RotateCcw} command="SkipBackward" path="playback.skipBackward" args={[numberOf(skipSeconds, 15)]}/>
                                <PlaybackCommand {...context} label="Forward" icon={RotateCw} command="SkipForward" path="playback.skipForward" args={[numberOf(skipSeconds, 15)]}/>
                            </ControlRow>
                            <ControlRow label="Chapter" icon={ListMusic}>
                                <PlaybackCommand {...context} root="mediaRemote" label="Previous" command="PreviousChapter" path="commands.previousChapter"/>
                                <PlaybackCommand {...context} root="mediaRemote" label="Next" command="NextChapter" path="commands.nextChapter"/>
                            </ControlRow>
                            <p className="text-xs text-text-muted">A dot marks a command the device does not list in its supported commands. You can still run it to see what the device does.</p>
                        </Card.Body>
                    </Card.Root>
                </CardGrid>

                <CardGrid flow="masonry" title="Modes, library and queue" icon={ListMusic}>
                    <Card.Root>
                        <Card.Header title="Modes" icon={Shuffle}/>
                        <Card.Body className="gap-4">
                            <ControlRow label="Shuffle" icon={Shuffle} value={modes.shuffle}>
                                <Select label="Shuffle mode" value={shuffleMode} onValueChange={setShuffleMode} items={SHUFFLE_MODE_ITEMS} size="sm"/>
                                <PlaybackCommand {...context} label="Set" command="ChangeShuffleMode" path="playback.setShuffle" args={[shuffleMode]}/>
                                <PlaybackCommand {...context} root="mediaRemote" label="Advance" command="AdvanceShuffleMode" path="commands.advanceShuffleMode"/>
                            </ControlRow>
                            <ControlRow label="Repeat" icon={Repeat} value={modes.repeat}>
                                <Select label="Repeat mode" value={repeatMode} onValueChange={setRepeatMode} items={REPEAT_MODE_ITEMS} size="sm"/>
                                <PlaybackCommand {...context} label="Set" command="ChangeRepeatMode" path="playback.setRepeat" args={[repeatMode]}/>
                                <PlaybackCommand {...context} root="mediaRemote" label="Advance" command="AdvanceRepeatMode" path="commands.advanceRepeatMode"/>
                            </ControlRow>
                            <ControlRow label="Rate" icon={ChevronsRight} value={nowPlaying ? `${nowPlaying.playbackRate}x` : undefined}>
                                <NumberInput label="Playback rate" value={rate} onValueChange={setRate} className="w-16"/>
                                <PlaybackCommand {...context} label="Set" command="ChangePlaybackRate" path="playback.setRate" args={[numberOf(rate, 1)]}/>
                                <CommandButton label="Rates" tooltip="nowPlaying.rates, the rates the app lists" run={() => call('device', 'nowPlaying.rates')} disabled={!connected}/>
                            </ControlRow>
                            <ControlRow label="Sleep timer" icon={Timer} hint="Seconds until playback pauses, or the end of the chapter or item.">
                                <NumberInput label="Sleep timer seconds" value={sleepSeconds} onValueChange={setSleepSeconds}/>
                                <PlaybackCommand {...context} label="Set" command="SetSleepTimer" path="playback.setSleepTimer" args={[numberOf(sleepSeconds, 1800)]}/>
                                <PlaybackCommand {...context} label="Chapter end" command="SetSleepTimer" path="playback.setSleepTimer" args={['endOfChapter']}/>
                                <PlaybackCommand {...context} label="Item end" command="SetSleepTimer" path="playback.setSleepTimer" args={['endOfItem']}/>
                                <PlaybackCommand {...context} label="Cancel" command="SetSleepTimer" path="playback.cancelSleepTimer"/>
                            </ControlRow>
                        </Card.Body>
                    </Card.Root>

                    <Card.Root>
                        <Card.Header title="Library and queue" icon={ListMusic}/>
                        <Card.Body className="gap-4">
                            <ControlRow label="Current item" icon={ICONS.nowPlaying}>
                                <PlaybackCommand {...context} root="mediaRemote" label="Like" icon={ThumbsUp} command="LikeTrack" path="commands.likeTrack"/>
                                <PlaybackCommand {...context} root="mediaRemote" label="Dislike" icon={ThumbsDown} command="DislikeTrack" path="commands.dislikeTrack"/>
                                <PlaybackCommand {...context} root="mediaRemote" label="Bookmark" icon={Bookmark} command="BookmarkTrack" path="commands.bookmarkTrack"/>
                                <PlaybackCommand {...context} root="mediaRemote" label="Add to library" icon={ListPlus} command="AddNowPlayingItemToLibrary" path="commands.addNowPlayingItemToLibrary"/>
                            </ControlRow>
                            <ControlRow label="Queue length" icon={ListMusic}>
                                <NumberInput label="Queue length" value={queueLength} onValueChange={setQueueLength}/>
                                <PlaybackCommand {...context} root="mediaRemote" label="Request queue" command="GetPlaybackQueue" path="playbackQueue.request" args={[numberOf(queueLength, 10)]}/>
                            </ControlRow>
                        </Card.Body>
                    </Card.Root>

                    <LanguageSection context={context}/>
                </CardGrid>

                {companionConnected && (
                    <CardGrid flow="masonry" title="Companion Link" icon={ICONS.companionLink}>
                        <CompanionMedia call={call} connected={connected}/>
                    </CardGrid>
                )}
            </CardGrid>
        </PanelBody>
    );
}
