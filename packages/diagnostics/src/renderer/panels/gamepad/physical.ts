import { useEffect, useRef, useState } from 'react';
import type { GamepadState } from '@apple-protocols/devices';
import { compact, round } from './state';

export type PhysicalStatus =
    | { readonly kind: 'none' }
    | { readonly kind: 'unsupported'; readonly id: string }
    | { readonly kind: 'ready'; readonly id: string; readonly index: number };

/** A stick at rest drifts a little; values inside this radius count as centered. */
const DEAD_ZONE = 0.08;

/**
 * Maps a gamepad with the standard layout of the Gamepad API to the protocol state. The Gamepad API
 * reports up as a negative y and the protocol as a positive one, so the y axes flip. Create counts
 * as Options and Options as Menu, as on an extended game controller.
 */
export function readStandard(gamepad: Gamepad): GamepadState {
    const value = (index: number) => round(gamepad.buttons[index]?.value ?? 0);
    const pressed = (index: number) => gamepad.buttons[index]?.pressed === true;

    const axis = (index: number, direction = 1) => {
        const position = (gamepad.axes[index] ?? 0) * direction;

        return Math.abs(position) < DEAD_ZONE ? 0 : round(position);
    };

    return compact({
        buttonA: value(0),
        buttonB: value(1),
        buttonX: value(2),
        buttonY: value(3),
        leftShoulder: value(4),
        rightShoulder: value(5),
        leftTrigger: value(6),
        rightTrigger: value(7),
        buttonOptions: pressed(8),
        buttonMenu: pressed(9),
        leftThumbstick: {x: axis(0), y: axis(1, -1), pressed: pressed(10)},
        rightThumbstick: {x: axis(2), y: axis(3, -1), pressed: pressed(11)},
        dpadUp: value(12),
        dpadDown: value(13),
        dpadLeft: value(14),
        dpadRight: value(15),
        buttonHome: pressed(16)
    });
}

function find(): PhysicalStatus {
    const gamepads = navigator.getGamepads().filter((gamepad): gamepad is Gamepad => gamepad !== null && gamepad.connected);
    const standard = gamepads.find(gamepad => gamepad.mapping === 'standard');

    if (standard) {
        return {kind: 'ready', id: standard.id, index: standard.index};
    }

    return gamepads.length > 0 ? {kind: 'unsupported', id: gamepads[0].id} : {kind: 'none'};
}

type Handlers = {
    onState(state: GamepadState): void;
    onLost(): void;
};

/**
 * Finds a connected controller and, while enabled, reads it once per animation frame. The browser
 * only reveals a controller after one of its buttons is pressed.
 */
export function usePhysicalController(enabled: boolean, handlers: Handlers): PhysicalStatus {
    const [status, setStatus] = useState<PhysicalStatus>(() => find());
    const handlersRef = useRef(handlers);

    handlersRef.current = handlers;

    useEffect(() => {
        const refresh = () => setStatus(find());

        window.addEventListener('gamepadconnected', refresh);
        window.addEventListener('gamepaddisconnected', refresh);

        return () => {
            window.removeEventListener('gamepadconnected', refresh);
            window.removeEventListener('gamepaddisconnected', refresh);
        };
    }, []);

    const index = status.kind === 'ready' ? status.index : null;

    useEffect(() => {
        if (!enabled || index === null) {
            return;
        }

        let frame = 0;

        const read = () => {
            const gamepad = navigator.getGamepads()[index];

            if (!gamepad || !gamepad.connected) {
                handlersRef.current.onLost();
                setStatus(find());

                return;
            }

            handlersRef.current.onState(readStandard(gamepad));
            frame = requestAnimationFrame(read);
        };

        frame = requestAnimationFrame(read);

        return () => {
            cancelAnimationFrame(frame);
            handlersRef.current.onLost();
        };
    }, [enabled, index]);

    return status;
}
