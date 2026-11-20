import type { DeviceOptions, DeviceTarget } from '../types';
import { AppleDevice } from './device';

/** An Apple HomeView, with AirPlay and its Media Remote tunnel. */
export class HomeView extends AppleDevice {
    constructor(target: DeviceTarget, options: DeviceOptions = {}) {
        super(target, options, 'quickSlowRare', false);
    }
}
