import type { CallRequest } from '@shared/contract';

type Check = (value: unknown) => boolean;
type Action = {args: readonly Check[]; optional?: number; volume?: number; confirm?: boolean};

function number(min: number, max = Number.MAX_SAFE_INTEGER): Check {
    return value => typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}

function integer(min: number, max: number): Check {
    return value => Number.isInteger(value) && number(min, max)(value);
}

function string(value: unknown): boolean {
    return typeof value === 'string' && value.length <= 8192;
}

function oneOf(...values: readonly string[]): Check {
    return value => values.includes(value as string);
}

const fraction = number(0, 1);
const actions = new Map<string, Action>();

function register(root: CallRequest['root'], path: string, action: Action): void {
    actions.set(`${root}:${path}`, action);
}

const REMOTE_KEYS = ['up', 'down', 'left', 'right', 'select', 'menu', 'home', 'topMenu', 'play', 'pause', 'playPause', 'stop', 'next', 'previous', 'channelUp', 'channelDown', 'volumeDown', 'mute', 'wake', 'suspend', 'siri', 'screensaver', 'guide', 'pageUp', 'pageDown'];

function pressOptions(value: unknown): boolean {
    if (value === null || typeof value !== 'object') {
        return false;
    }

    const {mode, holdMs} = value as {mode?: unknown; holdMs?: unknown};

    return (mode === undefined || oneOf('tap', 'double', 'hold')(mode)) && (holdMs === undefined || number(0, 10000)(holdMs));
}

const GAMEPAD_ANALOG = ['dpadUp', 'dpadDown', 'dpadLeft', 'dpadRight', 'buttonA', 'buttonB', 'buttonX', 'buttonY', 'leftShoulder', 'leftTrigger', 'rightShoulder', 'rightTrigger'];
const GAMEPAD_STICKS = ['leftThumbstick', 'rightThumbstick'];
const GAMEPAD_BUTTONS = ['buttonHome', 'buttonMenu', 'buttonOptions'];

function isRecord(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function boolean(value: unknown): boolean {
    return typeof value === 'boolean';
}

function thumbstick(value: unknown): boolean {
    if (!isRecord(value)) {
        return false;
    }

    const {x, y, pressed, ...rest} = value;

    return Object.keys(rest).length === 0 && number(-1, 1)(x) && number(-1, 1)(y) && (pressed === undefined || boolean(pressed));
}

/** A `GamepadState` with known fields only, each within its range. */
function gamepadState(value: unknown): boolean {
    if (!isRecord(value)) {
        return false;
    }

    return Object.entries(value).every(([key, field]) => {
        if (GAMEPAD_ANALOG.includes(key)) {
            return fraction(field);
        }

        if (GAMEPAD_STICKS.includes(key)) {
            return thumbstick(field);
        }

        return GAMEPAD_BUTTONS.includes(key) && boolean(field);
    });
}

/** A `TouchSample`: a known phase, a position from 0 to 1 and an optional finger. */
function touchSample(value: unknown): boolean {
    if (!isRecord(value)) {
        return false;
    }

    const {phase, x, y, finger, ...rest} = value;

    return Object.keys(rest).length === 0 && oneOf('began', 'moved', 'stationary', 'ended', 'cancelled')(phase) && fraction(x) && fraction(y) && (finger === undefined || integer(1, 10)(finger));
}

/** A `QueueRange`: whole item counts before and after the current item. */
function queueRange(value: unknown): boolean {
    if (!isRecord(value)) {
        return false;
    }

    const {before, after, ...rest} = value;

    return Object.keys(rest).length === 0 && (before === undefined || integer(0, 100)(before)) && (after === undefined || integer(0, 100)(after));
}

/** A `QueuePosition`: exactly one of `after` and `before`, holding an item id. */
function queuePosition(value: unknown): boolean {
    if (!isRecord(value)) {
        return false;
    }

    const keys = Object.keys(value);

    return keys.length === 1 && (keys[0] === 'after' || keys[0] === 'before') && string(value[keys[0]]);
}

/** A `LanguageOption` as `nowPlaying.languages` returns it. */
function languageOption(value: unknown): boolean {
    if (!isRecord(value)) {
        return false;
    }

    const {id, kind, language, name, characteristics, ...rest} = value;

    return Object.keys(rest).length === 0
        && string(id)
        && oneOf('audio', 'subtitles')(kind)
        && string(language)
        && string(name)
        && Array.isArray(characteristics)
        && characteristics.length <= 32
        && characteristics.every(string);
}

// `volumeUp` raises the volume, so it needs a confirm like `volume.up`; checkAction asks for it.
register('device', 'remote.press', {args: [oneOf(...REMOTE_KEYS, 'volumeUp'), pressOptions], optional: 1});

// A key stays down on the device until keyUp; volumeUp held down raises the volume, so it is left out.
register('device', 'remote.keyDown', {args: [oneOf(...REMOTE_KEYS)]});
register('device', 'remote.keyUp', {args: [oneOf(...REMOTE_KEYS, 'volumeUp')]});
register('device', 'volume.set', {args: [fraction], volume: 0});
register('device', 'volume.fade', {args: [fraction, number(0, 60000)], volume: 0});

for (const name of ['down', 'mute']) {
    register('device', `volume.${name}`, {args: []});
}

for (const name of ['up', 'unmute', 'toggleMute']) {
    register('device', `volume.${name}`, {args: [], confirm: true});
}

for (const name of ['play', 'pause', 'togglePlayPause', 'stop', 'next', 'previous']) {
    register('device', `playback.${name}`, {args: []});
}

for (const name of ['skipForward', 'skipBackward']) {
    register('device', `playback.${name}`, {args: [number(0, 3600)], optional: 1});
}

register('device', 'playback.seek', {args: [number(0)]});
register('device', 'playback.setRate', {args: [number(0, 4)]});
register('device', 'playback.setShuffle', {args: [oneOf('off', 'albums', 'songs')]});
register('device', 'playback.setRepeat', {args: [oneOf('off', 'one', 'all')]});
register('device', 'playback.setSleepTimer', {args: [value => number(1, 86400)(value) || oneOf('endOfChapter', 'endOfItem')(value)]});
register('device', 'playback.cancelSleepTimer', {args: []});
register('device', 'playback.setLanguage', {args: [languageOption]});
register('device', 'playback.disableLanguage', {args: [languageOption]});
register('device', 'nowPlaying.lyrics', {args: []});
register('device', 'nowPlaying.languages', {args: []});
register('device', 'nowPlaying.supports', {args: [oneOf('play', 'pause', 'togglePlayPause', 'stop', 'next', 'previous', 'skipForward', 'skipBackward', 'seek', 'repeat', 'shuffle', 'rate', 'sleepTimer', 'language')]});
register('device', 'queue.refresh', {args: [queueRange], optional: 1});
register('device', 'queue.supports', {args: [oneOf('play', 'remove', 'move', 'clearUpNext', 'endAction')]});
register('device', 'queue.play', {args: [string]});
register('device', 'queue.move', {args: [string, queuePosition]});
register('device', 'queue.setEndAction', {args: [oneOf('clear', 'none', 'reset', 'autoplay')]});

// Removing items cannot be undone from here, so both need the user's agreement.
register('device', 'queue.remove', {args: [string], confirm: true});
register('device', 'queue.clearUpNext', {args: [], confirm: true});

register('device', 'system.setCaptions', {args: [boolean]});
register('device', 'system.toggleCaptions', {args: []});
register('device', 'system.getCaptionMode', {args: []});
register('device', 'system.setCaptionMode', {args: [oneOf('automatic', 'alwaysOn', 'forcedOnly')]});

for (const name of ['wake', 'sleep']) {
    register('device', `power.${name}`, {args: []});
}

for (const name of ['set', 'append']) {
    register('device', `text.${name}`, {args: [string]});
}

register('device', 'text.clear', {args: []});

for (const name of ['apps', 'accounts']) {
    register('device', `${name}.list`, {args: []});
}

for (const name of ['launch', 'openUrl']) {
    register('device', `apps.${name}`, {args: [string]});
}

register('device', 'accounts.switch', {args: [string]});
register('device', 'touch.swipe', {args: [oneOf('up', 'down', 'left', 'right'), number(50, 2000)], optional: 1});
register('device', 'touch.tap', {args: [number(0, 2000)], optional: 1});
register('device', 'touch.send', {args: [touchSample]});
register('device', 'gamepad.start', {args: []});
register('device', 'gamepad.send', {args: [gamepadState]});
register('device', 'gamepad.stop', {args: []});
register('device', 'multiroom.getVolume', {args: [string]});
register('device', 'multiroom.setVolume', {args: [string, fraction], volume: 1});
register('device', 'multiroom.mute', {args: [string]});
register('device', 'multiroom.unmute', {args: [string], confirm: true});

const reads = new Map<string, readonly string[]>([
    ['device', ['id', 'name', 'address', 'model', 'modelName', 'status', 'nowPlaying.current', 'nowPlaying.elapsed', 'nowPlaying.rates', 'nowPlaying.participants', 'volume.level', 'volume.muted', 'volume.available', 'volume.mode', 'power.state', 'text.state', 'gamepad.active', 'multiroom.clusterId', 'multiroom.isLeader', 'multiroom.isClusterAware', 'multiroom.outputs', 'queue.items', 'queue.endAction', 'queue.supportedEndActions']],
    ['airplay', ['isOpen', 'info', 'features', 'supportsUrlPlayback']],
    ['mediaRemote', ['state.volume', 'state.volumeAvailable', 'state.volumeCapabilities', 'state.outputDeviceUID', 'state.outputDevices', 'state.nowPlayingClient', 'state.keyboardState', 'state.keyboardAttributes', 'state.clusterID', 'state.isClusterLeader']],
    ['companionLink', ['isOpen', 'sourceVersion', 'state']]
]);

/** Agent calls use exact actions; arbitrary protocol methods never cross this boundary. */
export function checkAction(body: Record<string, unknown>): {error?: string; volume?: number; confirm?: boolean} {
    if (typeof body.root !== 'string' || typeof body.path !== 'string' || typeof body.deviceId !== 'string') {
        return {error: 'A call needs deviceId, root and path strings.'};
    }

    const action = actions.get(`${body.root}:${body.path}`);

    if (!action) {
        return body.args === undefined && reads.get(body.root)?.includes(body.path) ? {} : {error: `Agent action '${body.root}:${body.path}' is not registered. Use the app for raw protocol experiments.`};
    }

    const args = body.args === undefined ? [] : body.args;

    if (!Array.isArray(args) || args.length < action.args.length - (action.optional ?? 0) || args.length > action.args.length || args.some((value, index) => !action.args[index](value))) {
        return {error: `Invalid arguments for '${body.root}:${body.path}'.`};
    }

    const confirm = action.confirm || (body.root === 'device' && body.path === 'remote.press' && args[0] === 'volumeUp');

    return {volume: action.volume === undefined ? undefined : args[action.volume] as number, confirm};
}
