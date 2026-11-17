import { Plist } from '@apple-protocols/core/encoding';
import type * as Proto from './proto';

/** The fields of a language option a command carries; a `Proto.LanguageOption` from a content item fits. */
export type LanguageOptionFields = Pick<Proto.LanguageOption, 'type' | 'languageTag' | 'characteristics' | 'displayName' | 'identifier'>;

type Uid = {readonly 'CF$UID': number};

function uid(index: number): Uid {
    return {'CF$UID': index};
}

/**
 * Archives a language option for the `languageOption` field of the command options of
 * EnableLanguageOption and DisableLanguageOption. The device reads that field as a keyed archive
 * of an `MRLanguageOption`, with the keys its decoder asks for; a raw protobuf does not decode
 * there. Empty fields stay out of the archive, as the decoder reads a missing key as nil.
 */
export function archiveLanguageOption(option: LanguageOptionFields): Uint8Array {
    const objects: unknown[] = ['$null'];

    const add = (value: unknown): Uid => {
        objects.push(value);

        return uid(objects.length - 1);
    };

    const root: Record<string, unknown> = {
        kMRLanguageOptionType: option.type
    };

    objects.push(root);

    if (option.languageTag) {
        root.kMRLanguageOptionLanguageTag = add(option.languageTag);
    }

    if (option.characteristics?.length > 0) {
        const items = option.characteristics.map(characteristic => add(characteristic));
        const arrayClass = add({$classname: 'NSArray', $classes: ['NSArray', 'NSObject']});

        // The capital K is the key the decoder asks for.
        root.KMRLanguageOptionCharacteristics = add({'NS.objects': items, $class: arrayClass});
    }

    if (option.displayName) {
        root.kMRLanguageOptionDisplayName = add(option.displayName);
    }

    if (option.identifier) {
        root.kMRLanguageOptionIdentifier = add(option.identifier);
    }

    root.$class = add({$classname: 'MRLanguageOption', $classes: ['MRLanguageOption', 'NSObject']});

    const archive = Plist.serialize({
        $version: 100000,
        $archiver: 'NSKeyedArchiver',
        $top: {root: uid(1)},
        $objects: objects
    } as any) as ArrayBuffer;

    return new Uint8Array(archive);
}
