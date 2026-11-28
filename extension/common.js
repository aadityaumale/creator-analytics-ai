// Things shared by the dashboard and settings pages.

// The names used for each item saved in chrome.storage.local.
const STORAGE = {
  videoData: "videoData",
  labels: "labelCache",
  apiKey: "claudeApiKey",
  settings: "settings",
  transcripts: "transcripts",
  promiseChecks: "promiseChecks",
};

const DEFAULT_SETTINGS = { analysisWindowDays: 90 };
const MIN_WINDOW_DAYS = 7;
const MAX_WINDOW_DAYS = 365;

// Keeps the analysis window a whole number of days within the allowed range.
function clampWindowDays(days) {
  if (!Number.isFinite(days)) return DEFAULT_SETTINGS.analysisWindowDays;
  return Math.min(MAX_WINDOW_DAYS, Math.max(MIN_WINDOW_DAYS, Math.round(days)));
}

async function loadSettings() {
  const stored = await chrome.storage.local.get(STORAGE.settings);
  const settings = { ...DEFAULT_SETTINGS, ...(stored[STORAGE.settings] ?? {}) };
  settings.analysisWindowDays = clampWindowDays(settings.analysisWindowDays);
  return settings;
}

// Returns the saved Claude API key, or null if there isn't one.
async function loadApiKey() {
  const stored = await chrome.storage.local.get(STORAGE.apiKey);
  return stored[STORAGE.apiKey] || null;
}

// Claude API prices in dollars per million tokens.
// Source: Anthropic's pricing table (https://platform.claude.com/docs/en/about-claude/pricing),
// as listed in Claude Code's Claude API reference, cached 2026-11-03.
// Copied here on 2026-11-28. Update these numbers if Anthropic changes its prices.
const PRICES = {
  "claude-haiku-5-5": { input: 0.1, output: 0.5 }, // for prompts up to 100K tokens
  "claude-sonnet-5-5": { input: 2, output: 10 },
};

function dollarsFor(model, inputTokens, outputTokens) {
  const price = PRICES[model];
  return (inputTokens * price.input + outputTokens * price.output) / 1_000_000;
}

// Shortens text to at most maxChars characters, ending with "…" if cut.
function trimText(text, maxChars) {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= maxChars) return clean;
  return clean.slice(0, maxChars - 1).trimEnd() + "…";
}

// Shows small amounts precisely, because labeling usually costs under a cent.
function formatDollars(amount) {
  if (amount >= 0.01) return `$${amount.toFixed(2)}`;
  if (amount < 0.0001) return "less than $0.0001";
  return `$${amount.toFixed(4)} (under 1 cent)`;
}

// "1 video", "2 videos".
function plural(count, word) {
  return `${count} ${count === 1 ? word : `${word}s`}`;
}

// Shows a message in a page element, or hides the element if the message is empty.
function showMessage(element, message) {
  element.textContent = message;
  element.hidden = message === "";
}
