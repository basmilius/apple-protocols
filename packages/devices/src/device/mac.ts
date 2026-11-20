import type { DeviceOptions, DeviceTarget } from '../types';
import { AppleDevice } from './device';

/** A Mac running AirPlay Receiver. Use `Mac.pair()` when the receiver requires a PIN. */
export class Mac extends AppleDevice {
    constructor(target: DeviceTarget, options: DeviceOptions = {}) {
        super(target, options, 'quickSlowRare', false, {mediaRemote: false});
    }
}
