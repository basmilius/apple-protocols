import { Gamepad2, Joystick, ListOrdered, ListTree, Music, Play, Tv, Volume2 } from 'lucide-react';
import { ICONS } from '@/ui/icons';
import type { PanelContext, PanelDefinition } from './registry';
import { RemotePanel } from './remote/RemotePanel';
import { NowPlayingPanel } from './now-playing/NowPlayingPanel';
import { PlaybackPanel } from './playback/PlaybackPanel';
import { QueuePanel } from './queue/QueuePanel';
import { VolumePanel } from './volume/VolumePanel';
import { MultiroomPanel } from './multiroom/MultiroomPanel';
import { StatePanel } from './state/StatePanel';
import { AppleTVPanel } from './appletv/AppleTVPanel';
import { GamepadPanel } from './gamepad/GamepadPanel';

/** A receiver only takes audio streams, so the panels that need the remote control session leave it out. */
function hasRemoteControl(context: PanelContext): boolean {
    return context.device !== null && context.device.deviceType !== 'receiver';
}

export const SDK_PANELS: readonly PanelDefinition[] = [
    {
        id: 'remote',
        title: 'Remote',
        icon: Gamepad2,
        appliesTo: hasRemoteControl,
        component: RemotePanel
    },
    {
        id: 'nowplaying',
        title: 'Now playing',
        icon: Music,
        appliesTo: hasRemoteControl,
        component: NowPlayingPanel
    },
    {
        id: 'playback',
        title: 'Playback',
        icon: Play,
        appliesTo: hasRemoteControl,
        component: PlaybackPanel
    },
    {
        id: 'queue',
        title: 'Queue',
        icon: ListOrdered,
        appliesTo: hasRemoteControl,
        component: QueuePanel
    },
    {
        id: 'volume',
        title: 'Volume',
        icon: Volume2,
        appliesTo: hasRemoteControl,
        component: VolumePanel
    },
    {
        id: 'multiroom',
        title: 'Multiroom',
        icon: ICONS.multiroom,
        appliesTo: hasRemoteControl,
        component: MultiroomPanel
    },
    {
        id: 'state',
        title: 'State',
        icon: ListTree,
        appliesTo: hasRemoteControl,
        component: StatePanel
    },
    {
        id: 'appletv',
        title: 'Apple TV',
        icon: Tv,
        appliesTo: context => context.device?.deviceType === 'appletv',
        component: AppleTVPanel
    },
    {
        id: 'gamepad',
        title: 'Gamepad',
        icon: Joystick,
        appliesTo: context => context.device?.deviceType === 'appletv',
        component: GamepadPanel
    }
];
