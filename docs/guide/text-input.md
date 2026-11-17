# Text input

`tv.text` types into the focused text field of an Apple TV, such as a search field or a sign-in form.

```ts
tv.text.on('change', state => {
    if (state.active) {
        console.log('a keyboard is up', state.secure ? '(password)' : '', state.text);
    }
});

await tv.text.set('The Bear');
await tv.text.append(' season 2');
await tv.text.clear();
```

| Method | Meaning |
| --- | --- |
| `set(text)` | Replaces the text of the focused field |
| `append(text)` | Adds text at the end |
| `clear()` | Empties the field |

## Which protocol types

Companion Link goes first. Without it the text goes through the remote text input session over AirPlay. The state follows the same protocol. The methods throw `UnavailableError` only when both protocols are down.

## State

`text.state` is a `TextState`:

| Field | Meaning |
| --- | --- |
| `active` | Whether a text field has focus |
| `text` | The current text; always empty over AirPlay |
| `title`, `prompt` | The title of the field and the prompt above it, or null when the field has none |
| `secure` | Whether the field is a password field |
| `keyboardType` | The keyboard the field asks for, such as `emailAddress` or `numberPad` |
| `returnKeyType` | The label of the return key, such as `search`, `next` or `done` |
| `autocorrection`, `autocapitalization` | The traits of the field |

```ts
tv.text.on('change', state => {
    if (state.active && state.keyboardType === 'emailAddress') {
        console.log(`${state.title ?? 'A field'} wants an email address`);
    }
});
```

`active` and `text` come from Companion Link when it is connected. The AirPlay keyboard message carries the full traits of the field, so while it reports a field, `secure`, `keyboardType`, `returnKeyType`, `autocorrection` and `autocapitalization` come from there. Without it, the Companion Link session supplies the title and prompt, and `returnKeyType` stays `default`.

`change` fires when a keyboard appears or goes away, when Companion Link reports a new text, and when the AirPlay keyboard message changes the traits. It fires only when the state differs from the last one it announced.

## What it cannot do

A remote cannot press the return key of a field: the remote keyboard has no return key action over Companion Link. Move to the button on the screen with `remote.press()` instead. Reading or moving the cursor and the selection is not supported either.
