import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react';
import clsx from 'clsx';
import { KEY_MOTION } from '@/panels/remote/RemoteButton';

export type HoldShape = 'round' | 'bumper' | 'trigger' | 'system' | 'dpadUp' | 'dpadDown' | 'dpadLeft' | 'dpadRight';

const KEY_IDLE = 'bg-surface-raised text-text-muted shadow-sm ring-1 ring-border-strong hover:bg-surface-hover hover:text-text disabled:text-text-faint disabled:hover:bg-surface-raised';

/** A clipped d-pad key loses its ring, so it stands out from the light shell by its fill. */
const DPAD_IDLE = 'bg-surface-active text-text-muted hover:bg-border-strong dark:bg-surface-raised dark:hover:bg-surface-hover';

const KEY_HELD = 'bg-accent-soft text-accent-on-surface ring-2 ring-accent scale-[0.94]';

/** Each d-pad key points at the center of the cross. */
const SHAPES: Record<HoldShape, string> = {
    round: 'rounded-full text-[11px]',
    bumper: 'rounded-lg text-[11px]',
    trigger: 'rounded-t-2xl rounded-b-md text-[11px]',
    system: 'rounded-full text-[9px] [writing-mode:vertical-rl]',
    dpadUp: '[clip-path:polygon(0_0,100%_0,100%_64%,50%_100%,0_64%)]',
    dpadDown: '[clip-path:polygon(50%_0,100%_36%,100%_100%,0_100%,0_36%)]',
    dpadLeft: '[clip-path:polygon(0_0,64%_0,100%_50%,64%_100%,0_100%)]',
    dpadRight: '[clip-path:polygon(36%_0,100%_0,100%_100%,36%_100%,0_50%)]'
};

type HoldButtonProps = {
    readonly label: string;
    readonly held: boolean;
    readonly disabled: boolean;
    onChange(down: boolean): void;
    readonly shape: HoldShape;
    readonly style?: CSSProperties;
};

/** A button that stays down while the pointer holds it, and goes up on release or when the pointer leaves. */
export function HoldButton({label, held, disabled, onChange, shape, style}: HoldButtonProps) {
    const press = (event: ReactPointerEvent<HTMLButtonElement>): void => {
        if (disabled || event.button !== 0) {
            return;
        }

        event.preventDefault();
        onChange(true);
    };

    const release = (): void => {
        if (held) {
            onChange(false);
        }
    };

    const dpad = shape.startsWith('dpad');

    return (
        <button
            type="button"
            aria-label={label}
            aria-pressed={held}
            disabled={disabled}
            onPointerDown={press}
            onPointerUp={release}
            onPointerLeave={release}
            onPointerCancel={release}
            style={style}
            className={clsx('absolute flex select-none items-center justify-center font-medium', KEY_MOTION, held ? KEY_HELD : dpad ? DPAD_IDLE : KEY_IDLE, SHAPES[shape])}
        >
            {!dpad && label}
        </button>
    );
}
