import { PtpNode, TimingServer } from '@apple-protocols/airplay';
import { Logger, type LogSink } from '@apple-protocols/core';

type Shared<T> = {
    readonly value: Promise<T | undefined>;
    readonly users: Set<object>;
};

type SharedService<T> = {
    acquire(user: object, sink?: LogSink): Promise<T | undefined>;
    release(user: object): void;
};

/** What a connect passes to AirPlay; it picks PTP or NTP per receiver. */
export type Timing = {
    readonly ptp?: PtpNode;
    readonly timing?: TimingServer;
};

// A node that cannot bind 319 and 320 will not bind them on the next connect either, so it does not
// retry while devices use it. A timing server that failed tries again on the next connect.
const ptp = share('ptp', logger => new PtpNode({logger}), node => node.listen(), node => node.close(), false);
const ntp = share('timing-server', logger => new TimingServer({logger}), server => server.listen(), server => server.close(), true);

/**
 * The timing a device passes to AirPlay, from its `timing` option. Omitted: the shared PTP node
 * and the shared NTP timing server, or only the server when the node cannot bind. A node: that node
 * plus the shared server for receivers without PTP. A server: only that server. `false`: nothing.
 *
 * The shared services start with the first device that uses them and close after the last one
 * releases them, so a script exits once its devices are gone.
 *
 * @param user - The device; a second call for the same device counts once.
 * @param sink - Receives the logs of the shared services while this device uses them.
 */
export async function acquireTiming(option: PtpNode | TimingServer | false | undefined, user: object, sink?: LogSink): Promise<Timing> {
    if (option === false) {
        return {};
    }

    if (option instanceof TimingServer) {
        return {timing: option};
    }

    const [node, server] = await Promise.all([
        option ?? ptp.acquire(user, sink),
        ntp.acquire(user, sink)
    ]);

    return {ptp: node, timing: server};
}

/** The NTP timing server for RAOP: the given one, or the shared one with the lifecycle of {@link acquireTiming}. */
export async function acquireTimingServer(option: PtpNode | TimingServer | false | undefined, user: object, sink?: LogSink): Promise<TimingServer | undefined> {
    if (option === false) {
        return undefined;
    }

    if (option instanceof TimingServer) {
        return option;
    }

    return await ntp.acquire(user, sink);
}

/** Ends the use by this device; closes a shared service when nobody uses it anymore. */
export function releaseTiming(user: object): void {
    ptp.release(user);
    ntp.release(user);
}

/**
 * A timing service that starts with its first user and closes after its last. Its logs go to the
 * log sinks of the devices that use it.
 *
 * @param retry - Whether the next acquire tries again after a failed start; otherwise the failure holds until the last user releases.
 */
function share<T>(name: string, create: (logger: Logger) => T, listen: (value: T) => Promise<void>, close: (value: T) => void, retry: boolean): SharedService<T> {
    const sinks: Map<object, LogSink> = new Map();

    const logger = new Logger(name, (group, args) => {
        for (const sink of sinks.values()) {
            sink(group, args);
        }
    });

    let shared: Shared<T> | undefined;

    const start = async (): Promise<T | undefined> => {
        const value = create(logger);

        try {
            await listen(value);

            return value;
        } catch (err) {
            close(value);

            if (retry) {
                logger.error('[timing]', `The shared ${name} failed to start.`, err);
                shared = undefined;
            } else {
                logger.warn('[timing]', `The shared ${name} failed to start, AirPlay falls back on NTP timing.`, err);
            }

            return undefined;
        }
    };

    return {
        async acquire(user: object, sink?: LogSink): Promise<T | undefined> {
            if (sink) {
                sinks.set(user, sink);
            }

            shared ??= {value: start(), users: new Set()};
            shared.users.add(user);

            return await shared.value;
        },

        release(user: object): void {
            sinks.delete(user);

            const current = shared;

            if (!current?.users.delete(user) || current.users.size > 0) {
                return;
            }

            shared = undefined;
            void current.value.then(value => value && close(value));
        }
    };
}
