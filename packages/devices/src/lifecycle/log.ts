import { format } from 'node:util';
import type { LogSink } from '@apple-protocols/core';
import type { DeviceOptions, LogLevel } from '../types';

const DEFAULT_LOG_LEVELS: readonly LogLevel[] = ['error', 'warn'];

/** The sink that feeds the `log` option at its `logLevels`; undefined without a `log` option. */
export function logSinkOf(device: string, options: Pick<DeviceOptions, 'log' | 'logLevels'>): LogSink | undefined {
    if (!options.log) {
        return undefined;
    }

    const levels = options.logLevels ?? DEFAULT_LOG_LEVELS;

    return (group, args) => {
        if (!levels.includes(group)) {
            return;
        }

        options.log({level: group, device, message: format(...args), args, timestamp: Date.now()});
    };
}
