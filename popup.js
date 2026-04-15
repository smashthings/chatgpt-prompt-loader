const STORAGE_KEY = 'promptsFile';
const DEFAULT_FILE = `summarize: |\n  Summarize the following text in 5 bullet points.\n\nrewrite_friendly: |\n  Rewrite this message in a friendly but direct tone.`;

const promptKeySelect = document.getElementById('promptKey');
const insertBtn = document.getElementById('insertBtn');
const statusEl = document.getElementById('status');
const openOptionsBtn = document.getElementById('openOptionsBtn');

function setStatus(message, isError = false) {
  statusEl.textContent = message;
  statusEl.style.color = isError ? '#c62828' : '';

  if (isError) {
    Logger.warn('Popup status updated with error', { message });
  } else if (message) {
    Logger.info('Popup status updated', { message });
  }
}

function parsePromptsFile(raw) {
  try {
    const trimmed = (raw || '').trim();

    Logger.info('Parsing prompts file in popup', {
      hasContent: Boolean(trimmed),
      length: raw?.length || 0
    });

    if (!trimmed) {
      Logger.warn('Prompts file is empty in popup, returning empty object');
      return {};
    }

    if (trimmed.startsWith('{')) {
      Logger.info('Detected JSON prompts file in popup');
      const parsed = JSON.parse(trimmed);

      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('JSON must be an object of key:value pairs.');
      }

      const normalized = normalizeValues(parsed);

      Logger.success('Parsed JSON prompts file in popup', {
        promptCount: Object.keys(normalized).length
      });

      return normalized;
    }

    Logger.info('Detected YAML prompts file in popup');
    const parsed = parseSimpleYaml(trimmed);

    Logger.success('Parsed YAML prompts file in popup', {
      promptCount: Object.keys(parsed).length
    });

    return parsed;
  } catch (error) {
    Logger.error('Failed to parse prompts file in popup', error, {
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

    Logger.info('Normalized popup prompt values', {
      keyCount: Object.keys(normalized).length
    });

    return normalized;
  } catch (error) {
    Logger.error('Failed to normalize popup prompt values', error, {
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

    Logger.info('Parsing simple YAML in popup', {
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

    Logger.success('Parsed simple YAML in popup successfully', {
      promptCount: Object.keys(normalized).length,
      keys: Object.keys(normalized)
    });

    return normalized;
  } catch (error) {
    Logger.error('Failed to parse simple YAML in popup', error, {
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
    Logger.info('Stripped wrapping quotes in popup', {
      original: value,
      stripped
    });
  }

  return stripped;
}

async function getStoredPrompts() {
  try {
    Logger.info('Loading stored prompts for popup');

    const data = await chrome.storage.local.get({ [STORAGE_KEY]: DEFAULT_FILE });
    const parsed = parsePromptsFile(data[STORAGE_KEY]);

    Logger.success('Loaded stored prompts for popup', {
      promptCount: Object.keys(parsed).length,
      storageKey: STORAGE_KEY
    });

    return parsed;
  } catch (error) {
    Logger.error('Failed to load stored prompts for popup', error, {
      storageKey: STORAGE_KEY
    });
    throw error;
  }
}

async function populatePromptKeys() {
  try {
    Logger.info('Populating prompt keys in popup');

    const prompts = await getStoredPrompts();
    const keys = Object.keys(prompts);

    promptKeySelect.innerHTML = '';

    if (!keys.length) {
      Logger.warn('No prompt keys found in popup');
      promptKeySelect.innerHTML = '<option value="">No prompt keys found</option>';
      insertBtn.disabled = true;
      setStatus('Add prompts in settings first.');
      return;
    }

    promptKeySelect.append(new Option('Select a prompt', ''));
    for (const key of keys) {
      promptKeySelect.append(new Option(key, key));
    }

    insertBtn.disabled = false;
    setStatus('');

    Logger.success('Prompt keys populated in popup', {
      keyCount: keys.length,
      keys
    });
  } catch (error) {
    Logger.error('Failed to populate prompt keys in popup', error);
    promptKeySelect.innerHTML = '<option value="">Invalid prompt file</option>';
    insertBtn.disabled = true;
    setStatus(error.message || 'Failed to load prompt keys.', true);
  }
}

async function getActiveChatGptTab() {
  try {
    Logger.info('Resolving active ChatGPT tab');

    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

    if (!tab?.id || !tab.url?.startsWith('https://chatgpt.com/')) {
      throw new Error('Open chatgpt.com in the active tab first.');
    }

    Logger.success('Resolved active ChatGPT tab', {
      tabId: tab.id,
      url: tab.url
    });

    return tab;
  } catch (error) {
    Logger.error('Failed to resolve active ChatGPT tab', error);
    throw error;
  }
}

async function insertSelectedPrompt() {
  try {
    const key = promptKeySelect.value;

    Logger.info('Insert selected prompt requested', { key });

    if (!key) {
      Logger.warn('Insert prompt aborted because no key was selected');
      setStatus('Choose a prompt key first.', true);
      return;
    }

    const prompts = await getStoredPrompts();
    const promptValue = prompts[key];

    if (typeof promptValue !== 'string') {
      Logger.warn('Selected prompt key has no usable value', {
        key,
        valueType: typeof promptValue
      });
      setStatus('Selected key has no usable value.', true);
      return;
    }

    const tab = await getActiveChatGptTab();

    Logger.info('Sending INSERT_PROMPT message to content script', {
      tabId: tab.id,
      key,
      promptLength: promptValue.length
    });

    const response = await chrome.tabs.sendMessage(tab.id, {
      type: 'INSERT_PROMPT',
      prompt: promptValue
    });

    if (!response?.ok) {
      throw new Error(response?.error || 'Could not insert prompt into ChatGPT.');
    }

    Logger.success('Inserted selected prompt into ChatGPT', {
      tabId: tab.id,
      key,
      promptLength: promptValue.length
    });

    setStatus(`Inserted “${key}”.`);
    window.close();
  } catch (error) {
    Logger.error('Failed to insert selected prompt', error, {
      selectedKey: promptKeySelect.value
    });
    setStatus(error.message || 'Failed to insert prompt.', true);
  }
}

openOptionsBtn.addEventListener('click', () => {
  Logger.info('Opening extension options page');
  chrome.runtime.openOptionsPage();
  window.close();
});

insertBtn.addEventListener('click', insertSelectedPrompt);
document.addEventListener('DOMContentLoaded', populatePromptKeys);

const moveToNewChatButton = document.getElementById('moveToNewChatBtn');
const defaultView = document.getElementById('defaultView');
const handoffLoadingView = document.getElementById('handoffLoadingView');
const handoffStatusText = document.getElementById('handoffStatusText');

function showHandoffLoadingState(message = 'Starting handoff…') {
  defaultView.classList.add('hidden');
  handoffLoadingView.classList.remove('hidden');
  handoffStatusText.textContent = message;
}

function updateHandoffStatus(message) {
  if (handoffStatusText) {
    handoffStatusText.textContent = message;
  }
}

function markStepComplete(stepId) {
  const el = document.getElementById(stepId);
  if (el) {
    el.classList.add('completed');
  }
}

function resetPopupState() {
  handoffLoadingView.classList.add('hidden');
  defaultView.classList.remove('hidden');
  handoffStatusText.textContent = 'Waiting to start…';
}

moveToNewChatButton?.addEventListener('click', async () => {
  try {
    showHandoffLoadingState('Asking ChatGPT to generate the continuation prompt…');

    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) {
      throw new Error('No active tab found');
    }

    const response = await chrome.tabs.sendMessage(tab.id, {
      type: 'START_MOVE_TO_NEW_CHAT'
    });

    if (!response?.ok) {
      throw new Error(response?.error || 'Move to new chat failed');
    }

    updateHandoffStatus('Handoff started. Waiting for ChatGPT and moving everything into a new chat…');
  } catch (error) {
    console.error('Move to new chat failed:', error);
    resetPopupState();
    alert(error.message || 'Move to new chat failed');
  }
});

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type !== 'MOVE_TO_NEW_CHAT_STATUS') return;

  switch (message.stage) {
    case 'starting':
      showHandoffLoadingState('Preparing handoff…');
      break;

    case 'waiting_for_response':
      markStepComplete('step1');
      updateHandoffStatus('Waiting for ChatGPT to respond…');
      break;

    case 'capturing_response':
      markStepComplete('step2');
      markStepComplete('step3');
      updateHandoffStatus('Capturing response…');
      break;

    case 'opening_new_chat':
      markStepComplete('step4');
      updateHandoffStatus('Opening new chat…');
      break;

    case 'sending_prompt':
      updateHandoffStatus('Sending prompt to new chat…');
      break;

    case 'completed':
      markStepComplete('step5');
      updateHandoffStatus('Done.');
      document.querySelector('.spinner-wrap').classList.add("hidden");
      setTimeout(() => {window.close()}, 1000);
      break;

    case 'error':
      resetPopupState();
      alert(message.error || 'Move to new chat failed');
      break;
  }
});