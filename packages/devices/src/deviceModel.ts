import { MAC_MODELS } from './deviceModels/mac';
import { DeviceFamily, DeviceModel, type ModelEntry } from './deviceModels/types';

const MODELS: readonly [family: DeviceFamily, entries: readonly ModelEntry[]][] = [
    [DeviceFamily.AppleTV, [
        [DeviceModel.AppleTVGen1, 'Apple TV (1st generation)', 'AppleTV1,1', 'Mac-F4228DC8'],
        [DeviceModel.AppleTVGen2, 'Apple TV (2nd generation)', 'AppleTV2,1', 'K66AP'],
        [DeviceModel.AppleTVGen3, 'Apple TV (3rd generation)', 'AppleTV3,1', 'AppleTV3,2', 'J33AP', 'J33IAP'],
        [DeviceModel.AppleTVHD, 'Apple TV HD', 'AppleTV5,3', 'J42dAP'],
        [DeviceModel.AppleTV4K, 'Apple TV 4K (1st generation)', 'AppleTV6,2', 'J105aAP'],
        [DeviceModel.AppleTV4KGen2, 'Apple TV 4K (2nd generation)', 'AppleTV11,1', 'J305AP'],
        [DeviceModel.AppleTV4KGen3, 'Apple TV 4K (3rd generation)', 'AppleTV14,1', 'J255AP'],
        [DeviceModel.AppleTV4KGen4, 'Apple TV 4K (4th generation)', 'AppleTV18,1', 'J265AP']
    ]],
    [DeviceFamily.HomePod, [
        [DeviceModel.HomePod, 'HomePod', 'AudioAccessory1,1', 'AudioAccessory1,2', 'B238aAP', 'B238AP'],
        [DeviceModel.HomePodMini, 'HomePod mini', 'AudioAccessory5,1', 'AudioAccessorySingle5,1', 'B520AP'],
        [DeviceModel.HomePodGen2, 'HomePod (2nd generation)', 'AudioAccessory6,1', 'B620AP'],
        [DeviceModel.HomePodMiniGen2, 'HomePod mini 2', 'AudioAccessory11,1', 'B525AP']
    ]],
    [DeviceFamily.AirPort, [
        [DeviceModel.AirPortExpress, 'AirPort Express', 'AirPort4,107', 'M48AP'],
        [DeviceModel.AirPortExpressGen2, 'AirPort Express (2nd generation)', 'AirPort10,115', 'K31AP'],
        [DeviceModel.AirPortExpress80211g, 'AirPort Express 802.11g', 'AirPort4,102']
    ]],
    [DeviceFamily.HomeView, [
        [DeviceModel.HomeView, 'Apple HomeView', 'HomeAccessory17,1', 'J490AP'],
        [DeviceModel.HomeViewWallMounted, 'Apple HomeView (Wall Mounted)', 'HomeAccessory17,2', 'J491AP']
    ]],
    [DeviceFamily.Mac, MAC_MODELS]
];

const modelsByIdentifier = new Map<string, DeviceModel>();
const detailsByModel = new Map<DeviceModel, {name: string; family: DeviceFamily}>();

for (const [family, entries] of MODELS) {
    for (const [model, name, ...identifiers] of entries) {
        detailsByModel.set(model, {name, family});

        for (const identifier of identifiers) {
            const key = identifier.toLowerCase();
            const existing = modelsByIdentifier.get(key);

            // Some Macs share a board identifier across different product identifiers.
            modelsByIdentifier.set(key, existing === undefined || existing === model ? model : DeviceModel.Unknown);
        }
    }
}

/** Resolves a model identifier or board code, ignoring case and surrounding whitespace. */
export function lookupDeviceModel(identifier: string): DeviceModel {
    return modelsByIdentifier.get(identifier.trim().toLowerCase()) ?? DeviceModel.Unknown;
}

/** Returns the display name, which may cover multiple revisions that share one identifier. */
export function getDeviceModelName(model: DeviceModel): string {
    return detailsByModel.get(model)?.name ?? 'Unknown';
}

/** Returns the hardware family of a model. */
export function getDeviceFamily(model: DeviceModel): DeviceFamily {
    return detailsByModel.get(model)?.family ?? DeviceFamily.Unknown;
}

export function readModelIdentifier(txt?: Readonly<Record<string, string>>): string | undefined {
    return [txt?.model, txt?.am].find(identifier => identifier?.trim());
}

/** Checks whether the model is any Apple TV generation. */
export function isAppleTV(model: DeviceModel): boolean {
    return getDeviceFamily(model) === DeviceFamily.AppleTV;
}

/** Checks whether the model is any HomePod variant. */
export function isHomePod(model: DeviceModel): boolean {
    return getDeviceFamily(model) === DeviceFamily.HomePod;
}

/** Checks whether the model is any AirPort Express generation. */
export function isAirPort(model: DeviceModel): boolean {
    return getDeviceFamily(model) === DeviceFamily.AirPort;
}
