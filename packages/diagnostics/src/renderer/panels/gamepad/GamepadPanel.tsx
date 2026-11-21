import { useCallback, useEffect, useRef, useState } from 'react';
import type { GamepadState, GamepadThumbstick } from '@apple-protocols/devices';
import { Gamepad, Usb } from 'lucide-react';
import { messageOf } from '@/client';
import { useDevice, useDeviceCall } from '@/panels/hooks';
import type { PanelProps } from '@/panels/registry';
import { NotConnected } from '@/panels/sdk-shared';
import { Banner, Button, Card, CardGrid, CommandButton, ControlRow, EmptyState, ICONS, JsonView, PanelBody, StatusPill, Toggle } from '@/ui';
import { StickPad, TriggerStrip } from './Analog';
import { HoldButton, type HoldShape } from './HoldButton';
import { type PhysicalStatus, usePhysicalController } from './physical';
import { around, DPAD_CENTER, FACE_CENTER, HOME, LEFT_STICK, place, RIGHT_STICK, Silhouette, TOUCHPAD, VIEW_HEIGHT, VIEW_WIDTH } from './Silhouette';
import { CENTER, compact, sameState } from './state';

type AnalogButton = 'dpadUp' | 'dpadDown' | 'dpadLeft' | 'dpadRight' | 'buttonA' | 'buttonB' | 'buttonX' | 'buttonY' | 'leftShoulder' | 'rightShoulder' | 'leftTrigger' | 'rightTrigger';
type SystemButton = 'buttonHome' | 'buttonMenu' | 'buttonOptions';
type Trigger = 'leftTrigger' | 'rightTrigger';
type Stick = 'leftThumbstick' | 'rightThumbstick';

type Pad = {
    readonly state: GamepadState;
    readonly disabled: boolean;

    /** Applies a change and sends the full state; a throttled change waits for the next send slot. */
    update(change: (state: GamepadState) => GamepadState, throttled?: boolean): void;
};

/** Every message goes over the line, so dragging sends at most one per interval. */
const SEND_INTERVAL_MS = 30;

const FACE_KEY = 34;
const FACE_OFFSET = 36;
const DPAD_OFFSET = 33;
const DPAD_LONG = 38;
const DPAD_SHORT = 32;

function physicalLabel(status: PhysicalStatus): string {
    switch (status.kind) {
        case 'ready':
            return status.id;

        case 'unsupported':
            return `${status.id} (not supported, no standard mapping)`;

        default:
            return 'None found. Press a button on the controller to make it visible.';
    }
}

type KeyProps<T> = {
    readonly pad: Pad;
    readonly field: T;
    readonly label: string;
    readonly x: number;
    readonly y: number;
    readonly width?: number;
    readonly height?: number;
    readonly shape?: HoldShape;
};

function AnalogKey({pad, field, label, x, y, width = FACE_KEY, height = FACE_KEY, shape = 'round'}: KeyProps<AnalogButton>) {
    return (
        <HoldButton
            label={label}
            held={(pad.state[field] ?? 0) > 0}
            disabled={pad.disabled}
            onChange={down => pad.update(state => ({...state, [field]: down ? 1 : 0}))}
            shape={shape}
            style={around({x, y}, width, height)}
        />
    );
}

function SystemKey({pad, field, label, x, y, width = FACE_KEY, height = FACE_KEY, shape = 'round'}: KeyProps<SystemButton>) {
    return (
        <HoldButton
            label={label}
            held={pad.state[field] === true}
            disabled={pad.disabled}
            onChange={down => pad.update(state => ({...state, [field]: down}))}
            shape={shape}
            style={around({x, y}, width, height)}
        />
    );
}

/** The click of a stick sits in the arch between the grips, below its stick. */
function StickControls({pad, field, label, click, center}: { readonly pad: Pad; readonly field: Stick; readonly label: string; readonly click: string; readonly center: typeof LEFT_STICK }) {
    const stick = pad.state[field] ?? CENTER;
    const change = (patch: Partial<GamepadThumbstick>, throttled = false) => pad.update(state => ({...state, [field]: {...(state[field] ?? CENTER), ...patch}}), throttled);

    return (
        <>
            <StickPad label={label} x={stick.x} y={stick.y} disabled={pad.disabled} onMove={(x, y) => change({x, y}, true)} onRelease={() => change({x: 0, y: 0})} style={around(center, 88)}/>
            <HoldButton label={click} held={stick.pressed === true} disabled={pad.disabled} onChange={pressed => change({pressed})} shape="round" style={around({x: center.x, y: 362}, 40, 28)}/>
        </>
    );
}

/** The pressure strip stands outside the shell, next to its trigger. */
function TriggerControls({pad, field, label, x, stripX}: { readonly pad: Pad; readonly field: Trigger; readonly label: string; readonly x: number; readonly stripX: number }) {
    const value = pad.state[field] ?? 0;

    return (
        <>
            <AnalogKey pad={pad} field={field} label={value > 0 && value < 1 ? `${label} ${value.toFixed(2)}` : label} x={x} y={40} width={100} height={32} shape="trigger"/>
            <TriggerStrip label={`${label} pressure`} value={value} disabled={pad.disabled} onMove={next => pad.update(state => ({...state, [field]: next}), true)} onRelease={() => pad.update(state => ({...state, [field]: 0}))} style={place(stripX, 6, 14, 80)}/>
        </>
    );
}

/** A DualSense seen from the front: every control sits where it does on the real one, over a silhouette that scales with the panel. */
function Controller({pad, active}: { readonly pad: Pad; readonly active: boolean }) {
    return (
        <div className="relative mx-auto w-full max-w-[720px]" style={{aspectRatio: `${VIEW_WIDTH} / ${VIEW_HEIGHT}`}}>
            <Silhouette/>

            <TriggerControls pad={pad} field="leftTrigger" label="L2" x={157} stripX={53}/>
            <AnalogKey pad={pad} field="leftShoulder" label="L1" x={159} y={77} width={120} height={28} shape="bumper"/>
            <TriggerControls pad={pad} field="rightTrigger" label="R2" x={563} stripX={653}/>
            <AnalogKey pad={pad} field="rightShoulder" label="R1" x={561} y={77} width={120} height={28} shape="bumper"/>

            <AnalogKey pad={pad} field="dpadUp" label="Up" x={DPAD_CENTER.x} y={DPAD_CENTER.y - DPAD_OFFSET} width={DPAD_SHORT} height={DPAD_LONG} shape="dpadUp"/>
            <AnalogKey pad={pad} field="dpadDown" label="Down" x={DPAD_CENTER.x} y={DPAD_CENTER.y + DPAD_OFFSET} width={DPAD_SHORT} height={DPAD_LONG} shape="dpadDown"/>
            <AnalogKey pad={pad} field="dpadLeft" label="Left" x={DPAD_CENTER.x - DPAD_OFFSET} y={DPAD_CENTER.y} width={DPAD_LONG} height={DPAD_SHORT} shape="dpadLeft"/>
            <AnalogKey pad={pad} field="dpadRight" label="Right" x={DPAD_CENTER.x + DPAD_OFFSET} y={DPAD_CENTER.y} width={DPAD_LONG} height={DPAD_SHORT} shape="dpadRight"/>

            <AnalogKey pad={pad} field="buttonY" label="Y" x={FACE_CENTER.x} y={FACE_CENTER.y - FACE_OFFSET}/>
            <AnalogKey pad={pad} field="buttonA" label="A" x={FACE_CENTER.x} y={FACE_CENTER.y + FACE_OFFSET}/>
            <AnalogKey pad={pad} field="buttonX" label="X" x={FACE_CENTER.x - FACE_OFFSET} y={FACE_CENTER.y}/>
            <AnalogKey pad={pad} field="buttonB" label="B" x={FACE_CENTER.x + FACE_OFFSET} y={FACE_CENTER.y}/>

            <div className="absolute flex items-center justify-center" style={place(TOUCHPAD.x, TOUCHPAD.y, TOUCHPAD.width, TOUCHPAD.height)}>
                <StatusPill status={active ? 'ok' : 'off'}>{active ? 'active' : 'stopped'}</StatusPill>
            </div>
            <SystemKey pad={pad} field="buttonOptions" label="Options" x={226} y={106} width={26} height={48} shape="system"/>
            <SystemKey pad={pad} field="buttonMenu" label="Menu" x={494} y={106} width={26} height={48} shape="system"/>
            <SystemKey pad={pad} field="buttonHome" label="Home" x={HOME.x} y={HOME.y} width={30} height={30}/>

            <StickControls pad={pad} field="leftThumbstick" label="Left stick" click="L3" center={LEFT_STICK}/>
            <StickControls pad={pad} field="rightThumbstick" label="Right stick" click="R3" center={RIGHT_STICK}/>
        </div>
    );
}

export function GamepadPanel({deviceId}: PanelProps) {
    const {snapshot, connected} = useDevice(deviceId);
    const call = useDeviceCall(deviceId);
    const companionConnected = snapshot?.connection.companionLink.connected === true;

    const [active, setActive] = useState(false);
    const [state, setState] = useState<GamepadState>({});
    const [lastSent, setLastSent] = useState<GamepadState | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [physical, setPhysical] = useState(false);
    const stateRef = useRef<GamepadState>({});
    const sentRef = useRef<GamepadState | null>(null);
    const activeRef = useRef(false);
    const lastSendAt = useRef(0);
    const timer = useRef<number | null>(null);

    activeRef.current = active;

    const refresh = useCallback(async (): Promise<void> => {
        try {
            setActive((await call('device', 'gamepad.active')) === true);
        } catch {
            setActive(false);
        }
    }, [call]);

    useEffect(() => {
        void refresh();
    }, [refresh, companionConnected]);

    useEffect(() => () => {
        if (timer.current !== null) {
            window.clearTimeout(timer.current);
        }
    }, []);

    const flush = useCallback((): void => {
        if (timer.current !== null) {
            window.clearTimeout(timer.current);
            timer.current = null;
        }

        const next = stateRef.current;

        if (!activeRef.current || sameState(next, sentRef.current)) {
            return;
        }

        sentRef.current = next;
        lastSendAt.current = performance.now();

        call('device', 'gamepad.send', [next])
            .then(() => {
                setLastSent(next);
                setError(null);
            })
            .catch(failure => {
                sentRef.current = null;
                setError(messageOf(failure));
                void refresh();
            });
    }, [call, refresh]);

    const update = useCallback(
        (change: (current: GamepadState) => GamepadState, throttled = false): void => {
            const next = compact(change(stateRef.current));

            stateRef.current = next;
            setState(next);

            if (!throttled) {
                flush();

                return;
            }

            if (timer.current === null) {
                timer.current = window.setTimeout(flush, Math.max(0, SEND_INTERVAL_MS - (performance.now() - lastSendAt.current)));
            }
        },
        [flush]
    );

    const clear = (): void => {
        if (timer.current !== null) {
            window.clearTimeout(timer.current);
            timer.current = null;
        }

        stateRef.current = {};
        sentRef.current = null;
        setState({});
    };

    const status = usePhysicalController(physical, {
        onState(next) {
            if (!sameState(next, stateRef.current)) {
                update(() => next, true);
            }
        },
        onLost() {
            if (Object.keys(stateRef.current).length > 0) {
                update(() => ({}));
            }
        }
    });

    const start = async (): Promise<void> => {
        await call('device', 'gamepad.start');
        clear();
        setError(null);
        await refresh();
    };

    const stop = async (): Promise<void> => {
        try {
            await call('device', 'gamepad.stop');
        } finally {
            clear();
            await refresh();
        }
    };

    const ready = connected && companionConnected;
    const mirroring = physical && status.kind === 'ready';
    const pad: Pad = {state, disabled: !ready || !active || mirroring, update};

    return (
        <PanelBody>
            <CardGrid columns={1}>
                {!connected && <NotConnected/>}
                {connected && !companionConnected && (
                    <Banner placement="inline" tone="attention" icon={ICONS.companionLink} message="Companion Link is not connected, so the gamepad cannot start."/>
                )}
                {error !== null && <Banner placement="inline" tone="error" icon={ICONS.warning} message={error}/>}

                <Card.Root>
                    <Card.Header title="Session" icon={Gamepad}/>
                    <Card.Body className="gap-4">
                        <ControlRow label="Controller" icon={Gamepad} hint="Stop releases every control; the controller stays on the Apple TV.">
                            <div className="flex flex-wrap gap-1">
                                <CommandButton label="Start" variant="primary" tooltip="gamepad.start" run={start} showResult={false} disabled={!ready}/>
                                <CommandButton label="Stop" tooltip="gamepad.stop" run={stop} showResult={false} disabled={!ready || !active}/>
                                <Button size="sm" variant="ghost" disabled={pad.disabled} onClick={() => update(() => ({}))}>Release all</Button>
                            </div>
                        </ControlRow>
                        <ControlRow label="Physical controller" icon={Usb} hint={physicalLabel(status)}>
                            <Toggle label="Use a connected controller" checked={physical} onCheckedChange={setPhysical}/>
                        </ControlRow>
                    </Card.Body>
                </Card.Root>

                <Card.Root>
                    <Card.Header title="Controller" icon={Gamepad}/>
                    <Card.Body className="gap-4">
                        <Controller pad={pad} active={active}/>
                    </Card.Body>
                </Card.Root>

                <Card.Root>
                    <Card.Header title="Last sent state" icon={ICONS.result}/>
                    <Card.Body className="gap-4">
                        {lastSent === null ? (
                            <EmptyState icon={ICONS.result}>Nothing sent yet. The Traffic panel shows the full _hidGC event.</EmptyState>
                        ) : (
                            <JsonView value={lastSent} defaultDepth={2}/>
                        )}
                    </Card.Body>
                </Card.Root>
            </CardGrid>
        </PanelBody>
    );
}
