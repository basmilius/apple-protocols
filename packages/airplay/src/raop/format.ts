import { PlaybackError, SetupError } from '@apple-protocols/core';
import { ALAC, advertisedFormats, type AudioStreamFormat, PCM, selectAudioFormat } from '../audio/format';
import { RsaAudioCipher } from './encryption';
import { EncryptionType } from './types';
import { getEncryptionTypes } from './utils';

/** `cn` TXT values of the codecs a RAOP stream can send. */
const CODEC_PCM = 0;
const CODEC_ALAC = 1;

/**
 * Picks the audio format of a RAOP stream. What `/info` lists for an audio stream decides when it
 * lists anything, because a receiver can name PCM in its `cn` TXT field and still stay silent on
 * it. Otherwise the `cn` field decides: PCM when it names PCM or is missing, ALAC when it names
 * ALAC only.
 *
 * @throws {PlaybackError} When the receiver takes neither PCM nor ALAC.
 */
export function selectRaopFormat(info: Record<string, unknown>, txt: Readonly<Record<string, string>>): AudioStreamFormat {
    if (advertisedFormats(info) !== null) {
        return selectAudioFormat(info);
    }

    if (txt.cn === undefined) {
        return PCM;
    }

    const codecs = txt.cn.split(',').map((codec) => parseInt(codec.trim(), 10));

    if (codecs.includes(CODEC_PCM)) {
        return PCM;
    }

    if (codecs.includes(CODEC_ALAC)) {
        return ALAC;
    }

    throw new PlaybackError(`The receiver takes these RAOP codecs: ${txt.cn}. A RAOP stream sends PCM or ALAC.`);
}

/**
 * Picks the encryption of the audio from the `et` TXT field: none when the receiver takes that or
 * does not say, RSA otherwise. Undefined means unencrypted.
 *
 * @throws {SetupError} When the receiver only takes FairPlay or MFi-SAP, which need keys only Apple
 *                      and its licensees hold.
 */
export function selectRaopCipher(txt: Readonly<Record<string, string>>): RsaAudioCipher | undefined {
    const types = getEncryptionTypes(new Map(Object.entries(txt)));

    if (types === EncryptionType.Unknown || (types & EncryptionType.Unencrypted) !== 0) {
        return undefined;
    }

    if ((types & EncryptionType.RSA) !== 0) {
        return new RsaAudioCipher();
    }

    throw new SetupError(`The receiver wants its audio encrypted with FairPlay or MFi-SAP (et=${txt.et}), which RAOP streams do not support.`);
}
