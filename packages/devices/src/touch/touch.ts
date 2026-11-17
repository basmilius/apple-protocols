import { type CompanionLinkSession, HidTouchPhase } from '@apple-protocols/companion-link';
import { requireSession } from '../errors';
import type { SwipeDirection, TouchPhase, TouchSample } from '../types';

/** The touch surface of the session runs from 0 to 1000 on both axes. */
const TOUCH_RANGE = 1000;

const PHASES: Record<TouchPhase, number> = {
    began: HidTouchPhase.Began,
    moved: HidTouchPhase.Moved,
    stationary: HidTouchPhase.Stationary,
    ended: HidTouchPhase.Ended,
    cancelled: HidTouchPhase.Cancelled
};

/**
 * The touch surface of an Apple TV, over Companion Link. AirPlay has no touch: tvOS drops the MRP
 * session on a virtual touch event.
 */
export interface TouchControl {
    /** Selects what has focus; held when `holdMs` is given. */
    tap(holdMs?: number): Promise<void>;

    /**
     * Swipes across the touch surface.
     *
     * @param durationMs - The length of the swipe in milliseconds, 200 when omitted.
     */
    swipe(direction: SwipeDirection, durationMs?: number): Promise<void>;

    /**
     * Sends one touch sample, for a gesture of your own: `began`, `moved` samples, then `ended` or
     * `cancelled`. The surface reports contact and position only, so a touch that lands and lifts
     * selects nothing; use {@link tap} for that.
     */
    send(sample: TouchSample): void;
}

export class TouchController implements TouchControl {
    readonly #companionLink: () => CompanionLinkSession | undefined;

    constructor(companionLink: () => CompanionLinkSession | undefined) {
        this.#companionLink = companionLink;
    }

    /** Selects what has focus; held when `holdMs` is given. */
    async tap(holdMs?: number): Promise<void> {
        await requireSession(this.#companionLink(), 'touch').touch.tap(holdMs);
    }

    /**
     * Swipes across the touch surface.
     *
     * @param durationMs - The length of the swipe in milliseconds, 200 when omitted.
     */
    async swipe(direction: SwipeDirection, durationMs?: number): Promise<void> {
        await requireSession(this.#companionLink(), 'touch').touch.swipe(direction, durationMs);
    }

    /**
     * Sends one touch sample, for a gesture of your own: `began`, `moved` samples, then `ended` or
     * `cancelled`. The surface reports contact and position only, so a touch that lands and lifts
     * selects nothing; use {@link tap} for that.
     */
    send(sample: TouchSample): void {
        if (!Number.isFinite(sample.x) || !Number.isFinite(sample.y) || !(sample.phase in PHASES)) {
            throw new RangeError('A touch sample needs a known phase and a finite position.');
        }

        const session = requireSession(this.#companionLink(), 'touch');
        const clamp = (value: number): number => Math.round(Math.min(1, Math.max(0, value)) * TOUCH_RANGE);

        session.touch.sendHid(sample.finger ?? 1, PHASES[sample.phase], clamp(sample.x), clamp(sample.y));
    }
}
