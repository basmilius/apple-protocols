import type { CSSProperties } from 'react';

/** The coordinate space of the controller; every control is placed in it as well. */
export const VIEW_WIDTH = 720;
export const VIEW_HEIGHT = 460;

export const DPAD_CENTER = {x: 170, y: 192};
export const FACE_CENTER = {x: 550, y: 192};
export const LEFT_STICK = {x: 272, y: 270};
export const RIGHT_STICK = {x: 448, y: 270};
export const HOME = {x: 360, y: 290};
export const TOUCHPAD = {x: 244, y: 66, width: 232, height: 122};

const STICK_RING_RADIUS = 52;

/** The light shell: both wings with their grips, and the arch between the grips. */
const SHELL = 'M 360 98 C 420 98 470 90 530 86 C 602 81 652 92 674 132 C 694 168 699 236 693 302 C 687 364 674 420 644 438 C 614 455 576 446 562 422 C 542 388 532 352 516 330 C 486 342 420 340 360 340 C 300 340 234 342 204 330 C 188 352 178 388 158 422 C 144 446 106 455 76 438 C 46 420 33 364 27 302 C 21 236 26 168 46 132 C 68 92 118 81 190 86 C 250 90 300 98 360 98 Z';

/** The dark middle: narrow under the touchpad, wide and round around both sticks. */
const MIDDLE = 'M 360 188 C 378 188 390 188 402 190 C 446 198 500 222 520 252 C 536 278 532 312 516 330 C 486 342 420 340 360 340 C 300 340 234 342 204 330 C 188 312 184 278 200 252 C 220 222 274 198 318 190 C 330 188 342 188 360 188 Z';

/** Wider at the top than at the bottom. */
const TOUCHPAD_PATH = 'M 256 66 L 464 66 Q 476 66 474 78 L 458 176 Q 456 188 444 188 L 276 188 Q 264 188 262 176 L 246 78 Q 244 66 256 66 Z';

const LEFT_TRIGGER = 'M 92 30 Q 100 14 150 12 Q 210 12 222 30 L 230 72 L 88 72 Z';
const RIGHT_TRIGGER = 'M 628 30 Q 620 14 570 12 Q 510 12 498 30 L 490 72 L 632 72 Z';

/** Places a box given in controller coordinates as percentages, so it scales with the silhouette. */
export function place(x: number, y: number, width: number, height: number): CSSProperties {
    return {
        left: `${(x / VIEW_WIDTH) * 100}%`,
        top: `${(y / VIEW_HEIGHT) * 100}%`,
        width: `${(width / VIEW_WIDTH) * 100}%`,
        height: `${(height / VIEW_HEIGHT) * 100}%`
    };
}

/** Places a box of the given size around a center point. */
export function around(center: {readonly x: number; readonly y: number}, width: number, height: number = width): CSSProperties {
    return place(center.x - width / 2, center.y - height / 2, width, height);
}

/**
 * The front of a DualSense under the controls: a light shell with grips, a dark middle around the
 * sticks, and the triggers, bumpers and touchpad. The middle stays dark in both themes.
 */
export function Silhouette() {
    return (
        <svg viewBox={`0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`} aria-hidden="true" className="absolute inset-0 size-full">
            <path d={LEFT_TRIGGER} className="fill-surface-active stroke-border-strong" strokeWidth={1.5} strokeLinejoin="round"/>
            <path d={RIGHT_TRIGGER} className="fill-surface-active stroke-border-strong" strokeWidth={1.5} strokeLinejoin="round"/>
            <rect x={84} y={62} width={150} height={30} rx={12} className="fill-surface-active stroke-border-strong" strokeWidth={1.5}/>
            <rect x={486} y={62} width={150} height={30} rx={12} className="fill-surface-active stroke-border-strong" strokeWidth={1.5}/>
            <path d={SHELL} className="fill-surface-hover stroke-border-strong dark:fill-text/20" strokeWidth={1.5} strokeLinejoin="round"/>
            <path d={MIDDLE} className="fill-text/90 dark:fill-surface-sunken"/>
            <path d={TOUCHPAD_PATH} className="fill-surface-active stroke-border-strong" strokeWidth={1.5} strokeLinejoin="round"/>
            <line x1={240} y1={80} x2={256} y2={182} className="stroke-accent opacity-70" strokeWidth={3} strokeLinecap="round"/>
            <line x1={480} y1={80} x2={464} y2={182} className="stroke-accent opacity-70" strokeWidth={3} strokeLinecap="round"/>
            {[LEFT_STICK, RIGHT_STICK].map(center => (
                <circle key={center.x} cx={center.x} cy={center.y} r={STICK_RING_RADIUS} className="fill-none stroke-white/20" strokeWidth={2}/>
            ))}
            <rect x={HOME.x - 14} y={HOME.y + 26} width={28} height={6} rx={3} className="fill-white/25"/>
        </svg>
    );
}
