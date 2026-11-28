// Code for the settings page: the Claude API key and the analysis window.

const keyStatus = document.getElementById("key-status");
const keyInput = document.getElementById("key-input");
const saveKeyButton = document.getElementById("save-key-button");
const testKeyButton = document.getElementById("test-key-button");
const removeKeyButton = document.getElementById("remove-key-button");
const keyMessage = document.getElementById("key-message");
const windowInput = document.getElementById("window-input");
const saveWindowButton = document.getElementById("save-window-button");
const windowMessage = document.getElementById("window-message");
const windowDaysText = document.getElementById("window-days-text");

// Shows only the last 4 characters of the saved key.
async function showKeyStatus() {
  const key = await loadApiKey();
  keyStatus.textContent = key ? `Saved key ending in ${key.slice(-4)}.` : "No key saved.";
  removeKeyButton.disabled = !key;
}

saveKeyButton.addEventListener("click", async () => {
  const key = keyInput.value.trim();
  if (key === "") {
    showMessage(keyMessage, "Paste your key into the box first.");
    return;
  }
  await chrome.storage.local.set({ [STORAGE.apiKey]: key });
  keyInput.value = "";
  await showKeyStatus();
  showMessage(
    keyMessage,
    key.startsWith("sk-ant-")
      ? "Key saved."
      : "Key saved, but it doesn't start with sk-ant- like Claude API keys do. Use Test key to check it."
  );
});

// Tests the key in the box if there is one, otherwise the saved key.
testKeyButton.addEventListener("click", async () => {
  const typedKey = keyInput.value.trim();
  const key = typedKey || (await loadApiKey());
  if (!key) {
    showMessage(keyMessage, "There's no key to test. Paste one into the box first.");
    return;
  }

  testKeyButton.disabled = true;
  showMessage(keyMessage, "Testing…");
  try {
    await testApiKey(key);
    showMessage(
      keyMessage,
      typedKey ? "OK: this key works. Click Save key to keep it." : "OK: your saved key works."
    );
  } catch (error) {
    showMessage(keyMessage, `Test failed. ${error.message}`);
  } finally {
    testKeyButton.disabled = false;
  }
});

removeKeyButton.addEventListener("click", async () => {
  await chrome.storage.local.remove(STORAGE.apiKey);
  keyInput.value = "";
  await showKeyStatus();
  showMessage(keyMessage, "Key removed.");
});

saveWindowButton.addEventListener("click", async () => {
  const typed = Number(windowInput.value);
  if (windowInput.value.trim() === "" || !Number.isFinite(typed)) {
    showMessage(windowMessage, "Enter a number of days.");
    return;
  }

  const days = clampWindowDays(typed);
  const settings = await loadSettings();
  await chrome.storage.local.set({ [STORAGE.settings]: { ...settings, analysisWindowDays: days } });
  windowInput.value = days;
  windowDaysText.textContent = days;
  showMessage(
    windowMessage,
    days === typed
      ? `Saved. The analysis window is now ${days} days.`
      : `Saved as ${days} days, the nearest allowed value (${MIN_WINDOW_DAYS}–${MAX_WINDOW_DAYS}).`
  );
});

async function loadPage() {
  await showKeyStatus();
  const settings = await loadSettings();
  windowInput.value = settings.analysisWindowDays;
  windowDaysText.textContent = settings.analysisWindowDays;
}

loadPage();
