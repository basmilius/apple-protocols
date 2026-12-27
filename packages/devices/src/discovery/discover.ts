import { AIRPLAY_SERVICE, getAuthPlan, isReceiving } from '@apple-protocols/airplay';
import { RAOP_SERVICE } from '@apple-protocols/airplay/raop';
import { COMPANION_LINK_SERVICE } from '@apple-protocols/companion-link';
import { type DiscoverOptions, Discovery, type DiscoveryResult } from '@apple-protocols/core/discovery';
import { AppleTV, type AppleTVOptions, HomePod, HomeView, Mac, Receiver } from '../device';
import { getDeviceFamily, lookupDeviceModel, readModelIdentifier } from '../deviceModel';
import { DeviceFamily, type DeviceModel } from '../deviceModels/types';
import { macOf } from '../lifecycle/resolve';
import type { DiscoveredDevice, ServiceRecord } from '../types';

type Services = {
    airplay?: DiscoveryResult;
    companionLink?: DiscoveryResult;
    raop?: DiscoveryResult;
};

/** Returns the family from the model table, or from the identifier for a model the table does not know yet. */
function familyOf(model: DeviceModel, modelName: string): DeviceFamily {
    const family = getDeviceFamily(model);

    if (family !== DeviceFamily.Unknown) {
        return family;
    }

    const identifier = modelName.trim();

    if (/^AppleTV/i.test(identifier)) {
        return DeviceFamily.AppleTV;
    }

    if (/^AudioAccessory/i.test(identifier)) {
        return DeviceFamily.HomePod;
    }

    if (/^(?:Mac(?:Book(?:Air|Pro)?|mini|Pro)?|iMac(?:Pro)?|Xserve)\d+,\d+$/i.test(identifier)) {
        return DeviceFamily.Mac;
    }

    return DeviceFamily.Unknown;
}

function recordOf(result: DiscoveryResult | undefined): ServiceRecord | undefined {
    return result ? {name: result.fqdn, port: result.service.port, txt: result.txt} : undefined;
}

function describe(address: string, services: Services): DiscoveredDevice {
    const primary = services.airplay ?? services.companionLink ?? services.raop;
    const companion = services.companionLink?.txt;
    const modelName = readModelIdentifier(services.airplay?.txt)
        ?? readModelIdentifier(companion)
        ?? (companion?.rpMd?.trim() ? companion.rpMd : undefined)
        ?? readModelIdentifier(services.raop?.txt)
        ?? '';
    const model = lookupDeviceModel(modelName);

    return {
        id: primary.id,
        name: primary.fqdn,
        address,
        addresses: [...new Set([services.airplay, services.companionLink, services.raop].flatMap((result) => result?.addresses ?? []))],
        model,
        modelName,
        family: familyOf(model, modelName),
        mac: macOf(services.airplay?.txt ?? primary.txt),
        auth: services.airplay ? getAuthPlan(services.airplay.txt) : undefined,
        isReceiving: services.airplay ? isReceiving(services.airplay.txt) : false,
        target: {address, port: services.airplay?.service.port, txt: services.airplay?.txt, id: primary.id},
        services: {
            airplay: recordOf(services.airplay),
            companionLink: recordOf(services.companionLink),
            raop: recordOf(services.raop)
        }
    };
}

/** One multicast scan for AirPlay, Companion Link and RAOP; the services of one host merge by address. */
export async function discover(options: DiscoverOptions = {}): Promise<DiscoveredDevice[]> {
    const results = await Discovery.findServices([AIRPLAY_SERVICE, COMPANION_LINK_SERVICE, RAOP_SERVICE], options.useCache ?? true);
    const hosts = new Map<string, Services>();

    const add = (kind: keyof Services, result: DiscoveryResult): void => {
        const services = hosts.get(result.address) ?? {};

        services[kind] ??= result;
        hosts.set(result.address, services);
    };

    for (const result of results.get(AIRPLAY_SERVICE) ?? []) {
        add('airplay', result);
    }

    for (const result of results.get(COMPANION_LINK_SERVICE) ?? []) {
        add('companionLink', result);
    }

    for (const result of results.get(RAOP_SERVICE) ?? []) {
        add('raop', result);
    }

    return [...hosts].map(([address, services]) => describe(address, services));
}

/**
 * Creates the device for a known family. A Mac or HomeView with an AirPlay service gets a
 * persistent AirPlay session. A generic `Receiver` gets the services discovery found, so one
 * with only RAOP streams over RAOP.
 */
export function createDevice(found: DiscoveredDevice, options: AppleTVOptions = {}): AppleTV | HomePod | HomeView | Mac | Receiver {
    if (found.family === DeviceFamily.AppleTV) {
        return new AppleTV(found.target, options);
    }

    if (found.family === DeviceFamily.HomePod) {
        return new HomePod(found.target, options);
    }

    const {airplay, raop} = found.services;

    if (airplay && found.family === DeviceFamily.HomeView) {
        return new HomeView(found.target, options);
    }

    if (airplay && found.family === DeviceFamily.Mac) {
        return new Mac(found.target, options);
    }

    return new Receiver({
        address: found.address,
        id: found.id,
        airplay: airplay ? {port: airplay.port, txt: airplay.txt} : undefined,
        raop: raop ? {port: raop.port, txt: raop.txt} : undefined
    }, {
        credentials: options.credentials,
        identity: options.identity,
        log: options.log,
        logLevels: options.logLevels,
        timing: options.timing
    });
}
