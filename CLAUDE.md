# Creator Analytics AI

A Chrome extension for my own YouTube channel. It takes video data from a YouTube Studio CSV and transcripts that I paste in, uses the Claude API to label each title (category, title theme, hook type, the promise the title makes), and checks whether the transcript delivers that promise. It then shows which themes perform above or below my channel average.

## How to work with me
- I'm a beginner programmer.
- After creating or changing each file, explain what it does in 2-3 plain sentences.
- Work in small steps. Stop after each milestone so I can test it in Chrome.
- After I confirm a milestone works, commit with a clear message and push to `origin main`.

## Security and privacy (strict)
- I enter the Claude API key on a settings page. Store it in `chrome.storage.local`. Never log or display the full key; show only its last 4 characters.
- Never hardcode keys. Never commit keys, `.env` files, or real channel data.
- The repo will be public later. The only data file to commit is a synthetic `sample_data.csv`. Never commit my real titles, transcripts or analytics, including as examples in code, comments, or docs.
- Before every commit, list the files being committed and flag anything that looks like data or a secret.

## Tech
- Chrome extension, Manifest V3, plain HTML/CSS/JavaScript.
- The extension lives in `extension/`. The repo root also has room for a README, `analysis/`, and sample data.
- No build step, no frameworks, no CDN scripts (MV3 forbids remote code). Bundle any library locally.
- The main UI is a full extension page (`dashboard.html`), not a popup, because popups close mid-request.
- Loaded unpacked in Chrome developer mode only. No Web Store publishing.

## Data sources (current)
- Don't build Google sign-in or YouTube API calls yet (see Later).
- Video data: I upload `Table data.csv` from the YouTube Studio export zip. Parse it with a hand-written parser, and skip the row where Content is `Total`.
- Find columns by header name, not position. Tolerate extra or reordered columns.
- Ignore `Estimated revenue (USD)` completely: never store, display, or log it. Never log raw CSV text or rows.
- Per video: average view duration = watch hours × 3600 / views. Average % viewed = that / duration × 100. Guard against divide-by-zero.
- The CSV's date range must match the analysis window. Show a reminder about this on both the CSV upload and settings screens.

## Claude API
- Call it directly from the extension. Headers: `x-api-key`, `anthropic-version: 2023-06-01`, `content-type: application/json`, `anthropic-dangerous-direct-browser-access: true`.
- Title labeling: `claude-haiku-5-5`. Transcript promise check: `claude-sonnet-5-5`. Prices live in `extension/common.js`, with their source and date.
- Use structured outputs (`output_config.format` with a `json_schema`), with enums for fixed choices.
- Schemas can't set min/max or string lengths, so clamp numbers and trim strings in code.
- Check `stop_reason` before parsing: a refusal or a `max_tokens` cutoff may not match the schema.
- Find the reply by the `text` block type, not by position, because thinking blocks can come first.

## Title labeling
- Only label videos at or above the impression floor. Show the video count and estimated cost before running.
- Batches of about 25 titles, effort `low`. Match results back by `video_id`. Trim the promise to 120 characters in code.
- Cache labels in `chrome.storage.local`. A label is reused only if the video ID, title and `LABEL_LIST_VERSION` all match.
- The enum lists in `extension/labels.js` are tuned for a tech news and commentary channel (privacy, policy, big-company decisions). Make them configurable later. Every list includes `other`.
- Bump `LABEL_LIST_VERSION` whenever a list or its descriptions change. Examples in code use invented titles only.

## Promise check
- I choose which labeled videos to check and paste each transcript (from YouTube's "Show transcript"). No top-20 limit. Show the estimated cost (about 4 characters per token) before sending.
- Store transcripts in `chrome.storage.local` by video ID. Clear data removes them. Never log transcript text.
- Claude returns a verdict (`delivered`, `partly`, `not_delivered`), an exact evidence quote and a short explanation. Never ask Claude for a timestamp or percentage.
- Effort `high`. Refusal fallback is opt-in on the API, and we opt in: `fallbacks: "default"` plus `anthropic-beta: server-side-fallback-2026-07-01` (`USE_REFUSAL_FALLBACK` in `promise.js`). Show which model answered if it wasn't Sonnet.
- Find the quote in the transcript in code (case and whitespace normalized). Use the nearest timestamp before it, or its position as a % of the text. If it isn't found, say "quote not found"; never guess.
- Flag "Most viewers leave before the payoff" when average % viewed is lower than the delivery point.
- Cache results by video ID and a hash of the transcript; also redo them if the title or its promise changes.

## Scoring
- Scores come from real YouTube data, never from Claude. Claude only labels titles and checks promises.
- Compare each group's (theme, hook type or category) pooled CTR and retention with the channel average, as a relative difference.
- Pooled means weighted by volume (CTR by impressions, retention by views), not a plain average of per-video percentages.
- Analysis window: the last 90 days by default, configurable on the settings page.
- Impression floor: 500 impressions in the analysis window. Videos below it are excluded from theme scores and the channel average (both CTR and retention), but still listed.
- The channel average uses labeled videos only. Unlabeled videos form their own "unlabeled" group.
- Flags, shown as text: "Low confidence" if a group has fewer than 3 videos that meet the floor; "Driven by one video" if one video has over 50% of its impressions (also checked for the channel average).
- Scores are descriptive only. No significance tests for now: impressions aren't independent trials (one video's impressions share a title, thumbnail and algorithm push), so a z-test on pooled impressions would overstate certainty. Video-level tests can come later.

## Later: Google OAuth and YouTube APIs
Postponed because a Google account check blocked Google Cloud sign-in.
- Sign-in: `chrome.identity`, trying `getAuthToken` first. My channel is a Brand Account, so verify that `channels.list?mine=true` returns the right channel; if not, switch to `launchWebAuthFlow`.
- YouTube Data API v3: video list, `captions.list` and `captions.download` (needs `youtube.force-ssl`; 200 quota units per call). Test one download before fetching more.
- API transcript downloads only (not pasted ones): top 20 videos by views in the analysis window, cached in `chrome.storage.local`. If auto-generated captions can't be downloaded, fall back to pasting.
- YouTube Analytics API v2: per-video `views`, `averageViewDuration`, `averageViewPercentage`. Also try `videoThumbnailImpressions` and `videoThumbnailImpressionsClickRate`; if they fail, use the Studio CSV for CTR.
