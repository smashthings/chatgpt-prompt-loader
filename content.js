const Logger = {
  error(title, error, context = {}) {
    console.groupCollapsed(
      `%c❌ ${title}`,
      "color: #ff4d4f; font-weight: bold;"
    );

    console.log("%cMessage:", "font-weight: bold;", error?.message || error);
    
    if (error?.stack) {
      console.log("%cStack:", "font-weight: bold;");
      console.log(error.stack);
    }

    if (Object.keys(context).length) {
      console.log("%cContext:", "font-weight: bold;", context);
    }

    console.groupEnd();
  },

  warn(title, data = {}) {
    console.groupCollapsed(
      `%c⚠️ ${title}`,
      "color: #faad14; font-weight: bold;"
    );
    console.log(data);
    console.groupEnd();
  },

  info(title, data = {}) {
    console.groupCollapsed(
      `%cℹ️ ${title}`,
      "color: #1890ff; font-weight: bold;"
    );
    console.log(data);
    console.groupEnd();
  },

  success(title, data = {}) {
    console.groupCollapsed(
      `%c✅ ${title}`,
      "color: #52c41a; font-weight: bold;"
    );
    console.log(data);
    console.groupEnd();
  }
};


const HANDOFF_STORAGE_KEY = 'pendingChatHandoff';
const HANDOFF_PROMPT = 'Please generate a prompt summarising this chat including all important points, current topic and current point of action if present. This prompt is intended for continuation of this chat in a fresh context. Only include the actual prompt itself, do not include any other text';
const BUSY_TIMEOUT_MS = 180000;
const RESPONSE_TIMEOUT_MS = 180000;
const POLL_INTERVAL_MS = 800;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function findComposer() {
  const composer =
    document.querySelector('#prompt-textarea') ||
    document.querySelector('textarea') ||
    document.querySelector('[contenteditable="true"]');

  if (!composer) {
    Logger.warn('Composer not found', {
      url: window.location.href
    });
  }

  return composer;
}

function findSendButton() {
  const sendButton =
    document.querySelector('button[data-testid="send-button"]') ||
    document.querySelector('button[aria-label*="Send"]') ||
    document.querySelector('button[aria-label*="send"]');

  if (!sendButton) {
    Logger.warn('Send button not found', {
      url: window.location.href
    });
  }

  return sendButton;
}

function insertIntoElement(element, text) {
  try {
    if (!element) {
      Logger.warn('Insert aborted because target element was missing');
      return false;
    }

    element.focus();

    if (element.tagName === 'TEXTAREA') {
      element.value = text;
      element.dispatchEvent(new Event('input', { bubbles: true }));
      element.dispatchEvent(new Event('change', { bubbles: true }));

      Logger.success('Inserted text into textarea', {
        textLength: text?.length || 0
      });

      return true;
    }

    if (element.isContentEditable) {
      const lines = String(text ?? '').split('\n');

      // Put caret at end of editor first
      const range = document.createRange();
      range.selectNodeContents(element);
      range.collapse(false);

      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);

      for (let i = 0; i < lines.length; i++) {
        if (lines[i]) {
          document.execCommand('insertText', false, lines[i]);
        }

        if (i < lines.length - 1) {
          element.dispatchEvent(new KeyboardEvent('keydown', {
            key: 'Enter',
            code: 'Enter',
            shiftKey: true,
            bubbles: true
          }));
        }
      }

      element.dispatchEvent(new InputEvent('input', {
        bubbles: true,
        inputType: 'insertText',
        data: text
      }));

      Logger.success('Inserted text into contenteditable element via execCommand', {
        textLength: text?.length || 0,
        lineCount: lines.length
      });

      return true;
    }

    Logger.warn('Insert failed because element type was unsupported', {
      tagName: element.tagName,
      isContentEditable: element.isContentEditable
    });

    return false;
  } catch (error) {
    Logger.error('Failed to insert text into element', error, {
      tagName: element?.tagName,
      isContentEditable: element?.isContentEditable,
      textLength: text?.length || 0
    });
    return false;
  }
}

function sendComposerContents() {
  try {
    const sendButton = findSendButton();

    if (sendButton && !sendButton.disabled) {
      sendButton.click();

      Logger.success('Sent composer contents using send button');
      return true;
    }

    const composer = findComposer();
    if (!composer) {
      Logger.warn('Send failed because composer was not found');
      return false;
    }

    composer.focus();
    composer.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Enter',
      code: 'Enter',
      which: 13,
      keyCode: 13,
      bubbles: true
    }));
    composer.dispatchEvent(new KeyboardEvent('keyup', {
      key: 'Enter',
      code: 'Enter',
      which: 13,
      keyCode: 13,
      bubbles: true
    }));

    Logger.success('Sent composer contents using Enter key fallback');
    return true;
  } catch (error) {
    Logger.error('Failed to send composer contents', error);
    return false;
  }
}

function getAssistantMessages() {
  const selectors = [
    '[data-message-author-role="assistant"]',
    'div[data-message-author-role="assistant"]',
    'article[data-message-author-role="assistant"]'
  ];

  const seen = new Set();
  const messages = [];

  for (const selector of selectors) {
    for (const node of document.querySelectorAll(selector)) {
      if (!seen.has(node)) {
        seen.add(node);
        messages.push(node);
      }
    }
  }

  return messages;
}

function getLatestAssistantMessageText() {
  const messages = getAssistantMessages();
  const latest = messages[messages.length - 1];
  const text = latest?.innerText?.trim() || '';

  if (!text && messages.length) {
    Logger.warn('Latest assistant message was empty', {
      assistantMessageCount: messages.length
    });
  }

  return text;
}

function isChatBusy() {
  const stopSelectors = [
    'button[data-testid="stop-button"]',
    'button[aria-label*="Stop"]',
    'button[aria-label*="stop"]'
  ];

  return stopSelectors.some((selector) => document.querySelector(selector));
}

async function waitForChatIdle(timeoutMs = BUSY_TIMEOUT_MS) {
  const start = Date.now();

  Logger.info('Waiting for chat to become idle', {
    timeoutMs
  });

  while (Date.now() - start < timeoutMs) {
    if (!isChatBusy()) {
      await sleep(1000);
      if (!isChatBusy()) {
        Logger.success('Chat became idle', {
          waitedMs: Date.now() - start
        });
        return true;
      }
    }

    await sleep(POLL_INTERVAL_MS);
  }

  Logger.error('Timed out waiting for chat to become idle', new Error('Timed out waiting for ChatGPT to become idle.'), {
    timeoutMs
  });

  throw new Error('Timed out waiting for ChatGPT to become idle.');
}

async function waitForAssistantResponseComplete(previousAssistantCount, timeoutMs = RESPONSE_TIMEOUT_MS) {
  const start = Date.now();
  let lastText = '';
  let stableSince = 0;

  Logger.info('Waiting for assistant response to complete', {
    previousAssistantCount,
    timeoutMs
  });

  while (Date.now() - start < timeoutMs) {
    const currentCount = getAssistantMessages().length;
    const currentText = getLatestAssistantMessageText();
    const busy = isChatBusy();

    if (currentCount > previousAssistantCount) {
      if (currentText !== lastText) {
        lastText = currentText;
        stableSince = Date.now();
      }

      if (!busy && currentText && stableSince && Date.now() - stableSince >= 2500) {
        Logger.success('Assistant response completed', {
          waitedMs: Date.now() - start,
          currentCount,
          responseLength: currentText.length
        });
        return currentText;
      }
    }

    await sleep(POLL_INTERVAL_MS);
  }

  Logger.error('Timed out waiting for assistant response', new Error('Timed out waiting for ChatGPT summary response.'), {
    previousAssistantCount,
    timeoutMs
  });

  throw new Error('Timed out waiting for ChatGPT summary response.');
}

async function savePendingHandoff(summaryText) {
  try {
    await chrome.storage.local.set({
      [HANDOFF_STORAGE_KEY]: {
        status: 'ready_to_resume',
        prompt: summaryText,
        savedAt: Date.now()
      }
    });

    Logger.success('Saved pending handoff', {
      storageKey: HANDOFF_STORAGE_KEY,
      promptLength: summaryText?.length || 0
    });
  } catch (error) {
    Logger.error('Failed to save pending handoff', error, {
      storageKey: HANDOFF_STORAGE_KEY,
      promptLength: summaryText?.length || 0
    });
    throw error;
  }
}

async function clearPendingHandoff() {
  try {
    await chrome.storage.local.remove(HANDOFF_STORAGE_KEY);

    Logger.info('Cleared pending handoff', {
      storageKey: HANDOFF_STORAGE_KEY
    });
  } catch (error) {
    Logger.error('Failed to clear pending handoff', error, {
      storageKey: HANDOFF_STORAGE_KEY
    });
    throw error;
  }
}

async function readPendingHandoff() {
  try {
    const data = await chrome.storage.local.get(HANDOFF_STORAGE_KEY);
    const pending = data[HANDOFF_STORAGE_KEY] || null;

    Logger.info('Read pending handoff', {
      storageKey: HANDOFF_STORAGE_KEY,
      exists: Boolean(pending),
      status: pending?.status || null
    });

    return pending;
  } catch (error) {
    Logger.error('Failed to read pending handoff', error, {
      storageKey: HANDOFF_STORAGE_KEY
    });
    throw error;
  }
}

async function navigateToFreshChat() {
  Logger.info('Navigating to fresh chat', {
    from: window.location.href,
    to: 'https://chatgpt.com/'
  });

  window.location.href = 'https://chatgpt.com/';
}

function sendHandoffStatus(stage, error = null) {
  chrome.runtime.sendMessage({
    type: 'MOVE_TO_NEW_CHAT_STATUS',
    stage,
    error
  }).catch(() => {});
}

async function startMoveToNewChatWorkflow() {
  Logger.info('Starting move-to-new-chat workflow', {
    url: window.location.href
  });

  sendHandoffStatus('starting');

  const existing = await readPendingHandoff();
  if (existing?.status === 'in_progress') {
    Logger.warn('Move-to-new-chat workflow already in progress', {
      existing
    });
    sendHandoffStatus('error', 'A move-to-new-chat handoff is already in progress.');
    throw new Error('A move-to-new-chat handoff is already in progress.');
  }

  await chrome.storage.local.set({
    [HANDOFF_STORAGE_KEY]: {
      status: 'in_progress',
      prompt: '',
      savedAt: Date.now()
    }
  });

  Logger.info('Marked handoff as in progress', {
    storageKey: HANDOFF_STORAGE_KEY
  });

  try {
    await waitForChatIdle();

    const composer = findComposer();
    if (!composer) {
      throw new Error('Could not find the ChatGPT input box on this page.');
    }

    const previousAssistantCount = getAssistantMessages().length;

    Logger.info('Preparing to send handoff prompt', {
      previousAssistantCount,
      promptLength: HANDOFF_PROMPT.length
    });

    sendHandoffStatus('waiting_for_response');

    const inserted = insertIntoElement(composer, HANDOFF_PROMPT);
    if (!inserted) {
      throw new Error('Could not write the handoff prompt into ChatGPT.');
    }

    await sleep(250);

    if (!sendComposerContents()) {
      throw new Error('Could not send the handoff prompt to ChatGPT.');
    }

    const summaryText = await waitForAssistantResponseComplete(previousAssistantCount);
    if (!summaryText) {
      throw new Error('ChatGPT returned an empty handoff summary.');
    }

    Logger.success('Received handoff summary', {
      summaryLength: summaryText.length
    });

    sendHandoffStatus('capturing_response');

    await savePendingHandoff(summaryText);

    sendHandoffStatus('opening_new_chat');

    await navigateToFreshChat();
  } catch (error) {
    Logger.error('Move-to-new-chat workflow failed', error, {
      url: window.location.href
    });

    await clearPendingHandoff();
    sendHandoffStatus('error', error.message);
    throw error;
  }
}

async function resumePendingHandoffIfAny() {
  try {
    Logger.info('Checking for pending handoff to resume', {
      url: window.location.href,
      pathname: window.location.pathname
    });

    const pending = await readPendingHandoff();

    if (!pending || pending.status !== 'ready_to_resume' || !pending.prompt) {
      Logger.info('No resumable handoff found');
      return;
    }

    const isFreshChatLike =
      window.location.pathname === '/' ||
      /^\/c\/[a-z0-9-]+$/i.test(window.location.pathname) === false;

    if (!isFreshChatLike) {
      Logger.info('Current page is not fresh-chat-like, skipping resume', {
        pathname: window.location.pathname
      });
      return;
    }

    const startedAt = Date.now();

    while (Date.now() - startedAt < 30000) {
      const composer = findComposer();

      if (composer) {
        Logger.info('Composer found for handoff resume', {
          waitedMs: Date.now() - startedAt
        });

        sendHandoffStatus('sending_prompt');

        const inserted = insertIntoElement(composer, pending.prompt);
        if (!inserted) {
          Logger.warn('Failed to insert resumed handoff prompt, clearing pending handoff');
          await clearPendingHandoff();
          sendHandoffStatus('error', 'Failed to insert the saved handoff prompt into the new chat.');
          return;
        }

        await sleep(250);

        // Uncomment this to also send the handoff prompt
        // if (!sendComposerContents()) {
        //   await clearPendingHandoff();
        //   sendHandoffStatus('error', 'Failed to send the saved handoff prompt in the new chat.');
        //   return;
        // }

        await clearPendingHandoff();

        Logger.success('Resumed pending handoff successfully', {
          promptLength: pending.prompt.length
        });

        sendHandoffStatus('completed');
        return;
      }

      await sleep(500);
    }

    Logger.warn('Timed out waiting for composer while resuming handoff', {
      waitedMs: Date.now() - startedAt
    });

    sendHandoffStatus('error', 'Timed out waiting for the new chat input box to appear.');
  } catch (error) {
    Logger.error('Failed while resuming pending handoff', error, {
      url: window.location.href
    });

    sendHandoffStatus('error', error.message);
    throw error;
  }
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  Logger.info('Received runtime message in content script', {
    type: message?.type
  });

  switch (message?.type) {
    case 'INSERT_PROMPT': {
      try {
        const composer = findComposer();

        if (!composer) {
          Logger.warn('INSERT_PROMPT failed because composer was not found');
          sendResponse({
            ok: false,
            error: 'Could not find the ChatGPT input box on this page.'
          });
          return false;
        }

        const success = insertIntoElement(composer, message.prompt || '');

        if (!success) {
          Logger.warn('INSERT_PROMPT failed because text could not be inserted', {
            promptLength: message?.prompt?.length || 0
          });
          sendResponse({
            ok: false,
            error: 'Found an input element, but could not write to it.'
          });
          return false;
        }

        Logger.success('INSERT_PROMPT completed', {
          promptLength: message?.prompt?.length || 0
        });

        sendResponse({ ok: true });
        return false;
      } catch (error) {
        Logger.error('INSERT_PROMPT handler failed', error, {
          promptLength: message?.prompt?.length || 0
        });
        sendResponse({
          ok: false,
          error: error.message || 'Failed to insert prompt.'
        });
        return false;
      }
    }

    case 'MOVE_TO_NEW_CHAT':
    case 'START_MOVE_TO_NEW_CHAT': {
      startMoveToNewChatWorkflow()
        .then(() => {
          Logger.success(`${message.type} completed`);
          sendResponse({ ok: true });
        })
        .catch((error) => {
          Logger.error(`${message.type} failed`, error);
          sendResponse({
            ok: false,
            error: error.message || 'Move to new chat failed.'
          });
        });

      return true;
    }

    case 'MOVE_TO_NEW_CHAT_STATUS': {
      Logger.info('Ignoring popup status message in content script', {
        stage: message?.stage
      });
      return false;
    }

    default: {
      Logger.info('Ignoring runtime message not handled by content script', {
        type: message?.type
      });
      return false;
    }
  }
});

resumePendingHandoffIfAny().catch((error) => {
  Logger.error('Initial handoff resume check failed', error, {
    url: window.location.href
  });
});