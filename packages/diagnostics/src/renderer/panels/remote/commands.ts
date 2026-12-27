import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Circle, CornerUpLeft, LayoutGrid, type LucideIcon, Power, SkipBack, SkipForward, Tv, Volume1, Volume2, VolumeX } from 'lucide-react';
import type { CallRoot } from '@shared/contract';
import { ICONS } from '@/ui/icons';
import type { CompanionHidCommand } from '@/panels/sdk-shared';

/** How long a button stays down before its release counts as a hold instead of a tap. */
export const HOLD_MS = 500;

/** The window a second tap has to land in to become a double press. */
export const DOUBLE_MS = 250;

export type Transport = 'airplay' | 'companionLink';

export type Gesture = 'tap' | 'double' | 'hold';

export type FaceCommand = {
    readonly id: string;
    readonly label: string;
    /** The tooltip, when the label alone does not say what holding does. */
    readonly tooltip?: string;
    readonly icon: LucideIcon;
    /** The key that runs this command while the remote has focus. */
    readonly kbd?: string;
    /** USB HID usage page and usage, which is what the hold variant holds down. */
    readonly page: number;
    readonly usage: number;
    /** The `remote.<key>` path whose key a tap presses over AirPlay. */
    readonly path: string;
    /** Replaces `remote.longPress` where the SDK names the held variant, as suspend does under power. */
    readonly holdPath?: string;
    /** A tap sends two presses to open the app switcher. */
    readonly doubleTap?: boolean;
    /** Whether a quick second tap promotes this command to its double press. */
    readonly promotesToDouble?: boolean;
    /** Null when Companion Link has no such key; the command then goes over AirPlay. */
    readonly companion: CompanionHidCommand | null;
    readonly appleTvOnly?: boolean;
};

export const DPAD_DIRECTIONS: readonly FaceCommand[] = [
    {id: 'up', label: 'Up', icon: ChevronUp, kbd: '↑', page: 1, usage: 0x8c, path: 'remote.up', companion: 'Up', appleTvOnly: true},
    {id: 'right', label: 'Right', icon: ChevronRight, kbd: '→', page: 1, usage: 0x8a, path: 'remote.right', companion: 'Right', appleTvOnly: true},
    {id: 'down', label: 'Down', icon: ChevronDown, kbd: '↓', page: 1, usage: 0x8d, path: 'remote.down', companion: 'Down', appleTvOnly: true},
    {id: 'left', label: 'Left', icon: ChevronLeft, kbd: '←', page: 1, usage: 0x8b, path: 'remote.left', companion: 'Left', appleTvOnly: true}
];

export const DPAD_SELECT: FaceCommand = {
    id: 'select',
    label: 'Select',
    icon: Circle,
    kbd: 'Enter',
    page: 1,
    usage: 0x89,
    path: 'remote.select',
    companion: 'Select',
    appleTvOnly: true
};

export const FACE_COMMANDS: readonly FaceCommand[] = [
    {id: 'menu', label: 'Menu', tooltip: 'Menu, hold for the home screen', icon: CornerUpLeft, kbd: 'Esc', page: 1, usage: 0x86, path: 'remote.menu', companion: 'Menu', appleTvOnly: true},
    {id: 'home', label: 'Home', tooltip: 'Home, twice for the app switcher', icon: Tv, kbd: 'H', page: 12, usage: 0x40, path: 'remote.home', promotesToDouble: true, companion: 'Home', appleTvOnly: true},
    {id: 'appSwitcher', label: 'App switcher', icon: LayoutGrid, page: 12, usage: 0x40, path: 'remote.home', doubleTap: true, companion: 'Home', appleTvOnly: true},
    {id: 'previous', label: 'Previous', icon: SkipBack, page: 12, usage: 0xb6, path: 'remote.previous', companion: null},
    {id: 'playPause', label: 'Play or pause', icon: ICONS.playPause, kbd: 'Space', page: 12, usage: 0xb0, path: 'remote.playPause', companion: 'PlayPause'},
    {id: 'next', label: 'Next', icon: SkipForward, page: 12, usage: 0xb5, path: 'remote.next', companion: null},
    {id: 'volumeDown', label: 'Volume down', icon: Volume1, kbd: '-', page: 12, usage: 0xea, path: 'remote.volumeDown', companion: 'VolumeDown'},
    {id: 'mute', label: 'Mute', icon: VolumeX, kbd: 'M', page: 12, usage: 0xe2, path: 'remote.mute', companion: 'Mute'},
    {id: 'volumeUp', label: 'Volume up', icon: Volume2, kbd: '+', page: 12, usage: 0xe9, path: 'remote.volumeUp', companion: 'VolumeUp'}
];

export const POWER_COMMAND: FaceCommand = {
    id: 'power',
    label: 'Power',
    tooltip: 'Wake, hold to suspend',
    icon: Power,
    page: 1,
    usage: 0x83,
    path: 'remote.wake',
    holdPath: 'remote.suspend',
    companion: 'Power',
    appleTvOnly: true
};

/** Which command a key runs while the remote has focus. Scoped to the face, so no modifier. */
export const KEY_BINDINGS: Readonly<Record<string, string>> = {
    ArrowUp: 'up',
    ArrowDown: 'down',
    ArrowLeft: 'left',
    ArrowRight: 'right',
    Enter: 'select',
    Escape: 'menu',
    Backspace: 'menu',
    ' ': 'playPause',
    h: 'home',
    H: 'home',
    '+': 'volumeUp',
    '=': 'volumeUp',
    '-': 'volumeDown',
    _: 'volumeDown',
    m: 'mute',
    M: 'mute'
};

export type CallSpec = {
    readonly root: CallRoot;
    readonly path: string;
    readonly args: readonly unknown[];
};

/**
 * Maps a gesture to a protocol call.
 *
 * @param heldMs - Actual hold duration in milliseconds.
 */
export function callFor(command: FaceCommand, gesture: Gesture, transport: Transport, heldMs: number): CallSpec {
    if (transport === 'companionLink' && command.companion !== null) {
        const doubled = gesture === 'double' || (gesture === 'tap' && command.doubleTap === true);
        const press = gesture === 'hold' ? 'Hold' : (doubled ? 'DoubleTap' : 'SingleTap');

        return {root: 'companionLink', path: 'hid.press', args: [command.companion, press, heldMs]};
    }

    if (gesture === 'hold') {
        if (command.holdPath !== undefined) {
            return {root: 'device', path: 'remote.press', args: [keyOf(command.holdPath)]};
        }

        return {root: 'mediaRemote', path: 'hid.longPress', args: [command.page, command.usage, heldMs]};
    }

    if (gesture === 'double' || command.doubleTap === true) {
        return {root: 'mediaRemote', path: 'hid.doublePress', args: [command.page, command.usage]};
    }

    return {root: 'device', path: 'remote.press', args: [keyOf(command.path)]};
}

/** The key of a `remote.<key>` path, as `remote.press` takes it. */
export function keyOf(path: string): string {
    return path.replace(/^remote\./, '');
}
