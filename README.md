# ChatGPT Prompt Loader Chrome Extension

A small Chrome extension that stores a JSON or YAML prompts file in Chrome storage, lets you edit it in the extension settings page, and inserts a selected prompt into ChatGPT on `chatgpt.com`.

## Features

- Store prompt templates as key:value pairs in Chrome storage
- Edit them the extension settings page
- When on ChatGPT.com open the extension popup, pick a key, and insert its value into ChatGPT
- Built with plain HTML, CSS, and JavaScript
- Open Source



## Supported prompt file formats

### JSON

```json
{
  "summarize": "Summarize this text in 5 bullet points.",
  "rewrite_friendly": "Rewrite this in a friendly but direct tone."
}
```

### YAML

```yaml
summarize: "Summarize this text in 5 bullet points."
rewrite_friendly: |
  Rewrite this in a friendly but direct tone.
  Keep it concise.
```

Note: the YAML parser in this version is intentionally simple. It supports flat key:value pairs and multiline `|` blocks, not full YAML features.


## Release / package

For a manual release:

1. Make sure the folder contains the final files
2. Zip the folder contents
3. Upload it to the Chrome Web Store developer dashboard
4. Fill in store listing, screenshots, privacy details, and host permissions explanation

Because this project has no build step, the release artifact is just the source folder or a zip of it.

## Caveats

- ChatGPT’s DOM can change. If OpenAI changes the composer structure, we may need to update.
- Best effort support, we use the extension ourselves but this is not a commercial endeavour.
- No synchronised storage. Chrome offers this but it's limited, the prompt storage is local only but much larger.
- ChatGPT's UI is built on React which means it's slow overengineered garbage. Whilst inputting prompts it might get laggy or break. Use the `Move to new chat` option to get a working summary prompt and restart the whole thing