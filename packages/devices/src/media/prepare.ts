type Prepare = (signal: AbortSignal) => Promise<void>;

/** What a device needs before it takes media, per media capability. */
const preparations = new WeakMap<object, Prepare>();

/** Runs `prepare` before every URL, stream and group stream that starts on this media capability. */
export function onPrepareMedia(media: object, prepare: Prepare): void {
    preparations.set(media, prepare);
}

export async function prepareMedia(media: object, signal: AbortSignal): Promise<void> {
    await preparations.get(media)?.(signal);
}
