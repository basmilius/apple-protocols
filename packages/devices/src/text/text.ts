import { EventEmitter } from 'node:events';
import type { MediaRemote, MediaRemoteState, Proto } from '@apple-protocols/airplay/mrp';
import type { CompanionLinkSession, CompanionLinkState, TextInputState } from '@apple-protocols/companion-link';
import { UnavailableError } from '../errors';
import type { KeyboardType, ReturnKeyType, TextState } from '../types';

export type TextEventMap = {
    change: [state: TextState];
};

/** The `UIKeyboardType` values, in wire order; RTI and the MRP keyboard message share them. */
const KEYBOARD_TYPES: readonly KeyboardType[] = ['default', 'asciiCapable', 'numbersAndPunctuation', 'url', 'numberPad', 'phonePad', 'namePhonePad', 'emailAddress', 'decimalPad', 'twitter', 'webSearch', 'alphabet', 'passcodePad'];

/** The `UIReturnKeyType` values, in wire order. */
const RETURN_KEY_TYPES: readonly ReturnKeyType[] = ['default', 'go', 'google', 'join', 'next', 'route', 'search', 'send', 'yahoo', 'done', 'emergencyCall', 'continue'];

type FieldAttributes = Omit<TextState, 'active' | 'text'>;

function keyboardTypeOf(value: number): KeyboardType {
    return KEYBOARD_TYPES[value] ?? 'default';
}

function returnKeyTypeOf(value: number): ReturnKeyType {
    return RETURN_KEY_TYPES[value] ?? 'default';
}

function fromCompanionLink(state: TextInputState): TextState {
    return {
        active: state.isActive,
        text: state.documentText,
        title: state.title,
        prompt: state.prompt,
        secure: state.isSecure,
        keyboardType: keyboardTypeOf(state.keyboardType),
        returnKeyType: 'default',
        autocorrection: state.autocorrection,
        autocapitalization: state.autocapitalization
    };
}

/** The attributes of the KEYBOARD message; proto2 leaves an absent string empty. */
function fromAttributes(attributes: Proto.TextEditingAttributes | null): FieldAttributes {
    const traits = attributes?.inputTraits;

    return {
        title: attributes?.title || null,
        prompt: attributes?.prompt || null,
        secure: traits?.secureTextEntry ?? false,
        keyboardType: keyboardTypeOf(traits?.keyboardType ?? 0),
        returnKeyType: returnKeyTypeOf(traits?.returnKeyType ?? 0),
        autocorrection: traits?.autocorrection ?? false,
        autocapitalization: (traits?.autocapitalizationType ?? 0) !== 0
    };
}

function fromMediaRemote(state: MediaRemoteState): TextState {
    return {
        active: state.isKeyboardActive,
        text: '',
        ...fromAttributes(state.keyboardAttributes)
    };
}

/**
 * The Companion Link session has the field and its text, the AirPlay KEYBOARD message the full
 * traits. While both describe a field, the traits come from AirPlay, and the title and prompt from
 * whichever has them.
 */
function merge(companionLink: TextState, mediaRemote: MediaRemoteState): TextState {
    const attributes = mediaRemote.isKeyboardActive ? mediaRemote.keyboardAttributes : null;

    if (!companionLink.active || !attributes?.inputTraits) {
        return companionLink;
    }

    const traits = fromAttributes(attributes);

    return {
        ...companionLink,
        ...traits,
        title: traits.title ?? companionLink.title,
        prompt: traits.prompt ?? companionLink.prompt
    };
}

/**
 * Text input on the focused field. Companion Link goes first; without it the text goes through the
 * AirPlay RTI session. The state follows the same protocol, with the field traits from AirPlay
 * when it reports them.
 */
export interface TextControl extends EventEmitter<TextEventMap> {
    readonly state: TextState;

    /** Replaces the text of the focused field. */
    set(text: string): Promise<void>;

    append(text: string): Promise<void>;
    clear(): Promise<void>;
}

export class TextController extends EventEmitter<TextEventMap> implements TextControl {
    get state(): TextState {
        return this.#companionLink()
            ? merge(fromCompanionLink(this.#companionLinkState.textInputState), this.#mediaRemoteState)
            : fromMediaRemote(this.#mediaRemoteState);
    }

    readonly #companionLink: () => CompanionLinkSession | undefined;
    readonly #companionLinkState: CompanionLinkState;
    readonly #mediaRemoteState: MediaRemoteState;
    readonly #remote: () => MediaRemote | undefined;
    #announced: string = '';

    constructor(mediaRemoteState: MediaRemoteState, remote: () => MediaRemote | undefined, companionLinkState: CompanionLinkState, companionLink: () => CompanionLinkSession | undefined) {
        super();

        this.#companionLink = companionLink;
        this.#companionLinkState = companionLinkState;
        this.#mediaRemoteState = mediaRemoteState;
        this.#remote = remote;

        companionLinkState.on('textInputChanged', () => this.#announce());
        mediaRemoteState.on('keyboardChanged', () => this.#announce());
    }

    /** Replaces the text of the focused field. */
    async set(text: string): Promise<void> {
        const companionLink = this.#companionLink();

        if (companionLink) {
            await companionLink.text.set(text);
        } else {
            await this.#keyboard().set(text);
        }
    }

    async append(text: string): Promise<void> {
        const companionLink = this.#companionLink();

        if (companionLink) {
            await companionLink.text.append(text);
        } else {
            await this.#keyboard().append(text);
        }
    }

    async clear(): Promise<void> {
        const companionLink = this.#companionLink();

        if (companionLink) {
            await companionLink.text.clear();
        } else {
            await this.#keyboard().clear();
        }
    }

    /**
     * Announces the state when a protocol connected or ended. The state reads the Companion Link
     * session, which is not there yet while its startup reports the focused field.
     */
    sync(): void {
        this.#announce();
    }

    /** Both protocols report the same field, so only a state that differs from the last one counts. */
    #announce(): void {
        const state = this.state;
        const key = JSON.stringify(state);

        if (key === this.#announced) {
            return;
        }

        this.#announced = key;
        this.emit('change', state);
    }

    #keyboard(): MediaRemote['keyboard'] {
        const remote = this.#remote();

        if (!remote) {
            throw new UnavailableError('text', 'disconnected');
        }

        return remote.keyboard;
    }
}
