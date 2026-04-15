const STORAGE_KEY = 'promptsFile';
const SYNC_URL_KEY = 'promptsSyncUrl';
const DEFAULT_FILE = `summarize: |\n  Summarize the following text in 5 bullet points.\n\nrewrite_friendly: |\n  Rewrite this message in a friendly but direct tone.`;

const editor = document.getElementById('editor');
const saveBtn = document.getElementById('saveBtn');
const resetBtn = document.getElementById('resetBtn');
const statusEl = document.getElementById('status');
const syncUrlInput = document.getElementById('syncUrl');
const syncFromUrlBtn = document.getElementById('syncFromUrlBtn');

function parsePromptsFile(raw) {
  try {
    const trimmed = (raw || '').trim();

    Logger.info('Parsing prompts file', {
      hasContent: Boolean(trimmed),
      length: raw?.length || 0
    });

    if (!trimmed) {
      Logger.warn('Prompts file is empty, returning empty object');
      return {};
    }

    if (trimmed.startsWith('{')) {
      Logger.info('Detected JSON prompts file');
      const parsed = JSON.parse(trimmed);

      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('JSON must be an object of key:value pairs.');
      }

      const normalized = normalizeValues(parsed);

      Logger.success('Parsed JSON prompts file', {
        promptCount: Object.keys(normalized).length
      });

      return normalized;
    }

    Logger.info('Detected YAML prompts file');
    const parsed = parseSimpleYaml(trimmed);

    Logger.success('Parsed YAML prompts file', {
      promptCount: Object.keys(parsed).length
    });

    return parsed;
  } catch (error) {
    Logger.error('Failed to parse prompts file', error, {
      preview: raw?.slice?.(0, 200)
    });
    throw error;
  }
}

function normalizeValues(obj) {
  try {
    const normalized = Object.fromEntries(
      Object.entries(obj).map(([key, value]) => [key, value == null ? '' : String(value)])
    );

    Logger.info('Normalized prompt values', {
      keyCount: Object.keys(normalized).length
    });

    return normalized;
  } catch (error) {
    Logger.error('Failed to normalize prompt values', error, {
      inputType: typeof obj,
      isArray: Array.isArray(obj)
    });
    throw error;
  }
}

function parseSimpleYaml(yaml) {
  try {
    const lines = yaml.replace(/\r\n/g, '\n').split('\n');
    const result = {};
    let i = 0;

    Logger.info('Parsing simple YAML', {
      lineCount: lines.length
    });

    while (i < lines.length) {
      const rawLine = lines[i];

      if (!rawLine.trim() || rawLine.trim().startsWith('#')) {
        i += 1;
        continue;
      }

      const match = rawLine.match(/^([^:#][^:]*):\s*(.*)$/);
      if (!match) {
        throw new Error(`Invalid YAML line: ${rawLine}`);
      }

      const key = match[1].trim();
      const valuePart = match[2] || '';

      if (valuePart === '|') {
        i += 1;
        const blockLines = [];

        while (i < lines.length) {
          const blockLine = lines[i];

          if (/^\s+/.test(blockLine)) {
            blockLines.push(blockLine.replace(/^\s{2}/, ''));
            i += 1;
            continue;
          }

          if (!blockLine.trim()) {
            blockLines.push('');
            i += 1;
            continue;
          }

          break;
        }

        result[key] = blockLines.join('\n').trimEnd();
        continue;
      }

      result[key] = stripWrappingQuotes(valuePart.trim());
      i += 1;
    }

    const normalized = normalizeValues(result);

    Logger.success('Parsed simple YAML successfully', {
      promptCount: Object.keys(normalized).length,
      keys: Object.keys(normalized)
    });

    return normalized;
  } catch (error) {
    Logger.error('Failed to parse simple YAML', error, {
      preview: yaml?.slice?.(0, 200)
    });
    throw error;
  }
}

function stripWrappingQuotes(value) {
  const stripped =
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
      ? value.slice(1, -1)
      : value;

  if (stripped !== value) {
    Logger.info('Stripped wrapping quotes', {
      original: value,
      stripped
    });
  }

  return stripped;
}

function setStatus(message, isError = false) {
  statusEl.textContent = message;
  statusEl.style.color = isError ? '#c62828' : '';

  if (isError) {
    Logger.warn('Status updated with error', { message });
  } else {
    Logger.info('Status updated', { message });
  }
}

async function loadSavedSettings() {
  try {
    Logger.info('Loading saved settings');

    const data = await chrome.storage.local.get({
      [STORAGE_KEY]: DEFAULT_FILE,
      [SYNC_URL_KEY]: ''
    });

    editor.value = data[STORAGE_KEY];
    syncUrlInput.value = data[SYNC_URL_KEY];

    Logger.success('Loaded saved settings', {
      hasPromptsFile: Boolean(data[STORAGE_KEY]),
      promptsLength: data[STORAGE_KEY]?.length || 0,
      syncUrl: data[SYNC_URL_KEY] || ''
    });
  } catch (error) {
    Logger.error('Failed to load saved settings', error);
    setStatus('Failed to load saved settings.', true);
  }
}

async function saveFile() {
  try {
    Logger.info('Saving prompts file', {
      length: editor.value?.length || 0
    });

    parsePromptsFile(editor.value);

    await chrome.storage.local.set({ [STORAGE_KEY]: editor.value });

    Logger.success('Saved prompts file', {
      storageKey: STORAGE_KEY,
      length: editor.value?.length || 0
    });

    setStatus('Saved.');
  } catch (error) {
    Logger.error('Failed to save prompts file', error, {
      storageKey: STORAGE_KEY,
      length: editor.value?.length || 0
    });
    setStatus(error.message || 'Failed to save file.', true);
  }
}

async function resetExample() {
  try {
    Logger.info('Resetting prompts file to default example');

    editor.value = DEFAULT_FILE;

    await chrome.storage.local.set({ [STORAGE_KEY]: DEFAULT_FILE });

    Logger.success('Reset prompts file to default example', {
      storageKey: STORAGE_KEY,
      length: DEFAULT_FILE.length
    });

    setStatus('Reset to example.');
  } catch (error) {
    Logger.error('Failed to reset prompts file', error, {
      storageKey: STORAGE_KEY
    });
    setStatus('Failed to reset to example.', true);
  }
}

async function syncPromptsFromUrl() {
  const url = syncUrlInput.value.trim();

  if (!url) {
    Logger.warn('Sync aborted because URL was empty');
    setStatus('Enter a URL first.', true);
    return;
  }

  try {
    Logger.info('Starting prompts sync from URL', { url });

    const parsedUrl = new URL(url);

    if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
      throw new Error('Only http:// or https:// URLs are supported.');
    }

    setStatus('Syncing...');

    const response = await fetch(parsedUrl.toString(), { cache: 'no-store' });

    if (!response.ok) {
      throw new Error(`Fetch failed with status ${response.status}.`);
    }

    const remoteText = await response.text();

    Logger.info('Fetched remote prompts file', {
      url: parsedUrl.toString(),
      status: response.status,
      length: remoteText.length
    });

    parsePromptsFile(remoteText);

    editor.value = remoteText;

    await chrome.storage.local.set({
      [STORAGE_KEY]: remoteText,
      [SYNC_URL_KEY]: parsedUrl.toString()
    });

    Logger.success('Synced prompts from URL', {
      url: parsedUrl.toString(),
      storageKey: STORAGE_KEY,
      syncUrlKey: SYNC_URL_KEY,
      length: remoteText.length
    });

    setStatus('Synced prompts from URL.');
  } catch (error) {
    Logger.error('Failed to sync prompts from URL', error, {
      url
    });
    setStatus(error.message || 'Failed to sync prompts from URL.', true);
  }
}

saveBtn.addEventListener('click', saveFile);
resetBtn.addEventListener('click', resetExample);
syncFromUrlBtn.addEventListener('click', syncPromptsFromUrl);
document.addEventListener('DOMContentLoaded', loadSavedSettings);