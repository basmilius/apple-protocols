/** Per device, how to stop what streams audio to it now: its own stream or a group stream. */
const owners = new WeakMap<object, () => void>();

/**
 * Makes `stop` the owner of the device's audio and stops the previous owner, so a new stream of
 * the device takes it out of a group and joining a group ends the device's own stream.
 *
 * @param device - The `Receiver`, or the media controller of an Apple TV or HomePod.
 */
export function claimAudio(device: object, stop: () => void): void {
    const previous = owners.get(device);

    owners.set(device, stop);

    if (previous && previous !== stop) {
        previous();
    }
}

/** Forgets `stop` as the owner, unless another one took over. */
export function releaseAudio(device: object, stop: () => void): void {
    if (owners.get(device) === stop) {
        owners.delete(device);
    }
}
