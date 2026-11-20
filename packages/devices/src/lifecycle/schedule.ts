import type { RetryPhase } from '../types';

const QUICK_DELAYS: readonly number[] = [1000, 2000, 4000];
const SLOW_DELAY = 120_000;
const SLOW_ATTEMPTS = 15;
const RARE_DELAY = 900_000;

/**
 * Both schedules start with retries after 1, 2 and 4 seconds and end with retries every
 * 15 minutes. `quickSlowRare` adds 15 retries at two-minute intervals between those phases.
 */
export type RetrySchedule = 'quickSlowRare' | 'quickRare';

export type Retry = {
    readonly delay: number;
    readonly phase: RetryPhase;
};

/** Returns the delay and phase of retry `index`, counting from 0 after a drop or after the first failed connect. */
export function nextRetry(schedule: RetrySchedule, index: number): Retry {
    if (index < QUICK_DELAYS.length) {
        return {delay: QUICK_DELAYS[index], phase: 'quick'};
    }

    if (schedule === 'quickSlowRare' && index < QUICK_DELAYS.length + SLOW_ATTEMPTS) {
        return {delay: SLOW_DELAY, phase: 'slow'};
    }

    return {delay: RARE_DELAY, phase: 'rare'};
}
