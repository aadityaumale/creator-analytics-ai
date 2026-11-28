// Sends requests to the Claude API and turns failures into readable messages.

const CLAUDE_API_URL = "https://api.anthropic.com/v1";
const HAIKU_MODEL = "claude-haiku-5-5";
const SONNET_MODEL = "claude-sonnet-5-5";
const DEFAULT_RATE_LIMIT_WAIT_SECONDS = 20;
const MAX_RATE_LIMIT_WAIT_SECONDS = 60;

// An error whose message is safe to show on the page.
// It never contains the API key.
class ClaudeError extends Error {}

// extraHeaders adds headers for one request, such as a beta feature.
function claudeHeaders(apiKey, extraHeaders = {}) {
  return {
    "x-api-key": apiKey,
    "anthropic-version": "2023-06-01",
    "content-type": "application/json",
    "anthropic-dangerous-direct-browser-access": "true",
    ...extraHeaders,
  };
}

// Sends one request and returns the reply as an object.
// If the rate limit is hit (status 429), it waits and retries once.
// onWait(seconds) is called before waiting, so the page can say so.
async function claudeRequest(apiKey, path, { method = "GET", body, onWait, extraHeaders } = {}) {
  for (let attempt = 1; ; attempt++) {
    let response;
    try {
      response = await fetch(CLAUDE_API_URL + path, {
        method,
        headers: claudeHeaders(apiKey, extraHeaders),
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new ClaudeError(
        "Could not reach the Claude API. Check your internet connection, then try again."
      );
    }

    if (response.ok) {
      try {
        return await response.json();
      } catch {
        throw new ClaudeError("The Claude API sent a reply that could not be read.");
      }
    }

    if (response.status === 429 && attempt === 1) {
      const seconds = retryAfterSeconds(response);
      if (seconds <= MAX_RATE_LIMIT_WAIT_SECONDS) {
        onWait?.(seconds);
        await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
        continue;
      }
    }

    throw new ClaudeError(await describeError(response));
  }
}

// How long the API asked us to wait, from the "retry-after" header.
function retryAfterSeconds(response) {
  const seconds = Number(response.headers.get("retry-after"));
  return seconds > 0 ? Math.ceil(seconds) : DEFAULT_RATE_LIMIT_WAIT_SECONDS;
}

async function describeError(response) {
  let detail = "";
  try {
    const body = await response.json();
    detail = body?.error?.message ?? "";
  } catch {
    // The error had no readable body. The status code is enough.
  }

  const status = response.status;
  const messages = {
    400: "The Claude API rejected the request.",
    401: "The Claude API rejected your API key. Check it on the Settings page.",
    403: "Your API key isn't allowed to make this request.",
    404: "The Claude API couldn't find what was requested.",
    413: "The request was too large for the Claude API.",
    429: "The Claude API rate limit was reached. Wait a minute, then try again.",
    529: "The Claude API is overloaded right now. Try again in a few minutes.",
  };
  const message =
    messages[status] ??
    (status >= 500
      ? "The Claude API had a server problem. Try again later."
      : "The Claude API returned an error.");
  return `${message} (status ${status}${detail ? `: ${detail}` : ""})`;
}

// Checks a key by looking up the labeling model's details.
// This lookup is free, so testing a key costs nothing.
async function testApiKey(apiKey) {
  return claudeRequest(apiKey, `/models/${HAIKU_MODEL}`);
}
