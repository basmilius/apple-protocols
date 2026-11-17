import { type CSSProperties, type PointerEvent as ReactPointerEvent, useState } from 'react';
import clsx from 'clsx';

type StickPadProps = {
    readonly label: string;
    readonly x: number;
    readonly y: number;
    readonly disabled: boolean;
    onMove(x: number, y: number): void;
    onRelease(): void;
    readonly style: CSSProperties;
};

type TriggerStripProps = {
    readonly label: string;
    readonly value: number;
    readonly disabled: boolean;
    onMove(value: number): void;
    onRelease(): void;
    readonly style: CSSProperties;
};

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

/**
 * A round pad to drag a thumbstick. The pointer position gives x and y from -1 to 1, with up as a
 * positive y as in the protocol; letting go springs back to the center. It sits on the dark middle
 * of the controller in both themes, so its colors are fixed.
 */
export function StickPad({label, x, y, disabled, onMove, onRelease, style}: StickPadProps) {
    const [dragging, setDragging] = useState(false);

    const move = (event: ReactPointerEvent<HTMLDivElement>): void => {
        const box = event.currentTarget.getBoundingClientRect();
        let dx = ((event.clientX - box.left) / box.width) * 2 - 1;
        let dy = 1 - ((event.clientY - box.top) / box.height) * 2;
        const length = Math.hypot(dx, dy);

        if (length > 1) {
            dx /= length;
            dy /= length;
        }

        onMove(Math.round(dx * 100) / 100, Math.round(dy * 100) / 100);
    };

    const down = (event: ReactPointerEvent<HTMLDivElement>): void => {
        if (disabled || event.button !== 0) {
            return;
        }

        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        setDragging(true);
        move(event);
    };

    const up = (): void => {
        if (!dragging) {
            return;
        }

        setDragging(false);
        onRelease();
    };

    return (
        <div
            role="slider"
            aria-label={label}
            aria-valuetext={`x ${x.toFixed(2)}, y ${y.toFixed(2)}`}
            aria-disabled={disabled}
            onPointerDown={down}
            onPointerMove={event => dragging && move(event)}
            onPointerUp={up}
            onPointerCancel={up}
            style={style}
            className={clsx('absolute touch-none select-none rounded-full bg-black/30', !disabled && 'cursor-grab', dragging ? 'cursor-grabbing ring-2 ring-accent' : 'ring-1 ring-white/15')}
        >
            <div
                className={clsx('pointer-events-none absolute left-1/2 top-1/2 size-[44%] rounded-full bg-neutral-700 shadow-sm ring-1 ring-white/20', !dragging && 'transition-transform duration-150')}
                style={{transform: `translate(calc(-50% + ${x * 70}%), calc(-50% + ${-y * 70}%))`}}
            />
        </div>
    );
}

/** A narrow strip to pull a trigger part of the way: lower is further pressed. Letting go releases it. */
export function TriggerStrip({label, value, disabled, onMove, onRelease, style}: TriggerStripProps) {
    const [dragging, setDragging] = useState(false);

    const move = (event: ReactPointerEvent<HTMLDivElement>): void => {
        const box = event.currentTarget.getBoundingClientRect();

        onMove(Math.round(clamp((event.clientY - box.top) / box.height, 0, 1) * 100) / 100);
    };

    const down = (event: ReactPointerEvent<HTMLDivElement>): void => {
        if (disabled || event.button !== 0) {
            return;
        }

        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        setDragging(true);
        move(event);
    };

    const up = (): void => {
        if (!dragging) {
            return;
        }

        setDragging(false);
        onRelease();
    };

    return (
        <div
            role="slider"
            aria-label={label}
            aria-valuemin={0}
            aria-valuemax={1}
            aria-valuenow={value}
            aria-disabled={disabled}
            onPointerDown={down}
            onPointerMove={event => dragging && move(event)}
            onPointerUp={up}
            onPointerCancel={up}
            style={style}
            className={clsx('absolute touch-none select-none overflow-hidden rounded-full bg-surface-raised', !disabled && 'cursor-ns-resize', dragging ? 'ring-2 ring-accent' : 'ring-1 ring-border')}
        >
            <div className="pointer-events-none absolute inset-x-0 top-0 bg-accent" style={{height: `${value * 100}%`}}/>
        </div>
    );
}
