import { constants, createCipheriv, createPublicKey, type KeyObject, publicEncrypt, randomBytes } from 'node:crypto';

/** The AirTunes RSA public key as PKCS#1 DER; a receiver that lists `et` 1 holds its private half. */
const AIRTUNES_RSA_PUBLIC_KEY = 'MIIBCgKCAQEA59dE8qLieItsH1WgjrcFRKj6eUWqi+bGLOX1HL3U3GhC/j0Qg90u3sG/1CUtwC5vOYvfDmFI6oSFXi5ELabWJmT2dKHzBJKa3k9ok+8t9ucRqMd6DZHJ2YCCLlDRKSKv6kDqnw4UwPdpOMXziC/AMj3Z/lUVX1G7WSHCAWKf1zNS1eLvqr+boEjXuBOitnZ/bDzPHrTOZz0Dew0uowxf/+sG+NCK3eQJVxqcaJ/vEHKIVd2M+5qL71yJQ+87X6oV3eaYvt3zWZYD6z5vYTcrtij2VZ9Zmni/UAaHqn9JdsBWLUEpVviYnhimNVvYFZeCXg/IdTQ+x4IRdiXNv5hEewIDAQAB';

const AES_BLOCK_SIZE = 16;

/**
 * The AES-128 key and IV of an RSA encrypted RAOP stream. ANNOUNCE carries the key wrapped with
 * the AirTunes public key (RSA-OAEP with SHA-1) and the IV as is; every audio packet is then
 * encrypted with them.
 */
export class RsaAudioCipher {
    readonly #iv: Buffer = randomBytes(AES_BLOCK_SIZE);
    readonly #key: Buffer = randomBytes(AES_BLOCK_SIZE);

    /** The `rsaaeskey` and `aesiv` SDP attributes, in padded base64. */
    sdpAttributes(): string[] {
        const encryptedKey = publicEncrypt({
            key: publicKey(),
            padding: constants.RSA_PKCS1_OAEP_PADDING,
            oaepHash: 'sha1'
        }, this.#key);

        return [
            `a=rsaaeskey:${encryptedKey.toString('base64')}`,
            `a=aesiv:${this.#iv.toString('base64')}`
        ];
    }

    /**
     * Encrypts one packet payload with AES-128-CBC, starting from the IV for every packet. Only whole
     * blocks are encrypted; the bytes after the last whole block go as they are.
     */
    encrypt(payload: Buffer): Buffer {
        const length = payload.length - payload.length % AES_BLOCK_SIZE;

        if (length === 0) {
            return payload;
        }

        const cipher = createCipheriv('aes-128-cbc', this.#key, this.#iv).setAutoPadding(false);

        return Buffer.concat([
            cipher.update(payload.subarray(0, length)),
            cipher.final(),
            payload.subarray(length)
        ]);
    }
}

let airTunesKey: KeyObject | undefined;

function publicKey(): KeyObject {
    airTunesKey ??= createPublicKey({key: Buffer.from(AIRTUNES_RSA_PUBLIC_KEY, 'base64'), format: 'der', type: 'pkcs1'});

    return airTunesKey;
}
