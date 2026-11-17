import type { GamepadState, GamepadThumbstick } from '@apple-protocols/devices';

export const CENTER: GamepadThumbstick = {x: 0, y: 0};

/** Rounds an analog value to two decimals. */
export function round(value: number): number {
    return Math.round(value * 100) / 100;
}

function compactStick(stick: GamepadThumbstick): GamepadThumbstick | null {
    if (stick.x === 0 && stick.y === 0 && stick.pressed !== true) {
        return null;
    }

    return stick.pressed === true ? {x: stick.x, y: stick.y, pressed: true} : {x: stick.x, y: stick.y};
}

/** Drops released buttons and centered sticks, which the device reads as missing anyway. */
export function compact(state: GamepadState): GamepadState {
    const entries: [string, unknown][] = [];

    for (const [key, value] of Object.entries(state)) {
        if (value !== null && typeof value === 'object') {
            const stick = compactStick(value as GamepadThumbstick);

            if (stick !== null) {
                entries.push([key, stick]);
            }

            continue;
        }

        if (value !== undefined && value !== 0 && value !== false) {
            entries.push([key, value]);
        }
    }

    return Object.fromEntries(entries.sort(([a], [b]) => a.localeCompare(b))) as GamepadState;
}

/** Compares two compacted states. */
export function sameState(a: GamepadState | null, b: GamepadState | null): boolean {
    return a !== null && b !== null && JSON.stringify(a) === JSON.stringify(b);
}
