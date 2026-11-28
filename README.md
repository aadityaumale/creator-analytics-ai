# Creator Analytics AI

A Chrome extension that checks whether my YouTube videos deliver what their titles promise, and which title themes perform above or below my channel average.

<!--
Screenshots: add the images to docs/screenshots/, then remove this comment line and the closing one below.
Take them with sample_data.csv, never with real channel data.

![Scores grouped by title theme, compared with the channel average](docs/screenshots/scores.png)
![Video table with labels and promise check results](docs/screenshots/table.png)
![Promise check panel with a pasted transcript](docs/screenshots/promise-check.png)
-->

## Why

Tools like vidIQ, TubeBuddy and YouTube's Test & Compare help creators write titles that get more clicks. They don't check what happens after the click. This project asks two different questions:

1. Does the video actually deliver what the title promises, and how far into the video does that happen?
2. Which kinds of titles (by theme, hook and format) perform above or below my own channel average?

## Features

- **CSV upload.** Upload the "Table data.csv" file from a YouTube Studio export. The extension reads it in the browser and shows a sortable table of views, impressions, click-through rate (CTR) and average % viewed. Videos under 500 impressions are greyed out and left out of all scores.
- **Title labeling.** Claude Haiku 5.5 labels each title with a category (format), a title theme, a hook type and a one-line summary of the title's promise. The extension shows the estimated cost before sending anything, and only labels new or retitled videos.
- **Theme scores.** For each theme, hook type or category, the extension compares pooled CTR and pooled average % viewed with the channel average. Simple bars show above or below average. Text flags mark groups with fewer than 3 videos and groups where one video has most of the impressions. Clicking a group filters the table to its videos.
- **Promise check.** Paste a video's transcript from YouTube's "Show transcript" panel. Claude Sonnet 5.5 judges whether the video delivers the title's promise and quotes the passage where it does. The extension finds that quote in the transcript, works out when it happens, and flags "Most viewers leave before the payoff" when average % viewed is lower than that point.

## How it works

```mermaid
flowchart LR
    csv["YouTube Studio CSV"] --> parse["Parse in the browser"]
    parse --> label["Claude Haiku 5.5 labels each title"]
    label --> scores["Pooled CTR and avg % viewed per group vs channel average"]
    transcript["Pasted transcript"] --> check["Claude Sonnet 5.5 promise check"]
    label -- "title promise" --> check
    check --> find["Code finds the quote in the transcript"]
    find --> payoff["Payoff point vs avg % viewed"]
    parse -- "avg % viewed" --> payoff
```

Everything runs in the extension. There is no server: the extension calls the Claude API directly and stores its data in `chrome.storage.local`.

| File | What it does |
| --- | --- |
| `extension/csv.js` | Hand-written CSV parser; finds columns by header name |
| `extension/labels.js` | Label lists, labeling request and reply checks |
| `extension/scores.js` | Pooled scores, comparisons and flags |
| `extension/promise.js` | Promise check request, transcript parsing and quote search |
| `extension/claude.js` | Claude API requests and readable error messages |
| `extension/dashboard.*`, `extension/settings.*` | The two pages of the extension |

## Design decisions

- **Claude labels, real data scores.** Claude only decides which group a title belongs to. Every score comes from the YouTube numbers in the CSV, so a model's opinion never becomes a performance number.
- **Structured outputs with enums.** Labeling requests use a JSON schema, and each label must come from a fixed list (every list includes "other"). The reply is still checked in code: unknown video IDs, repeated IDs and invalid values are skipped, and those videos stay unlabeled. Schemas can't limit string length, so long text is trimmed in code.
- **The code finds the quote; the model doesn't give a timestamp.** Claude returns an exact quote, not a time or a percentage. The extension searches the transcript for it (ignoring case and extra spaces) and uses the nearest timestamp before it, or the quote's position in the text if there are no timestamps. If the quote isn't found, the result says "quote not found" instead of guessing.
- **Pooled numbers.** CTR is weighted by impressions and average % viewed by views, so a video with very few impressions doesn't count as much as a popular one.
- **No p-values.** Impressions aren't independent trials: all of a video's impressions share one title, one thumbnail and one burst of recommendations. A significance test on pooled impressions would overstate how certain the results are, so the scores are labeled as descriptive.
- **Caching with list versions.** Labels are cached by video ID, title and label-list version, so changing a list relabels everything and nothing else is paid for twice. Promise checks are cached by video ID and a hash of the transcript.
- **Refusal fallback is opt-in.** If Claude's safety checks decline a promise check, the API can rerun it on another Claude model, but only for requests that opt in. The promise check opts in and shows which model answered.
- **Revenue is ignored.** The Studio export includes an estimated revenue column. The parser never copies it into the stored data, never shows it and never logs it.

## Privacy and security

- The Claude API key is entered on the Settings page and stored in `chrome.storage.local`. Only its last 4 characters are ever shown. It isn't encrypted, so anyone with access to the Chrome profile could read it.
- The extension is meant to be loaded unpacked in developer mode by its owner. It isn't published on the Chrome Web Store.
- Video titles, video IDs and pasted transcripts are sent to the Anthropic API. The CSV's numbers are not sent.
- The repository contains no real channel data. `sample_data.csv` is synthetic: its titles and numbers are invented.
- A public release would need a small backend that holds the API key and forwards requests, because a key inside a browser extension can't be kept secret. The direct calls use Anthropic's `anthropic-dangerous-direct-browser-access` header, which exists for setups like this one where the user supplies their own key.

## Setup

1. Clone this repository.
2. In Chrome, go to `chrome://extensions`, turn on **Developer mode** and click **Load unpacked**. Choose the `extension` folder.
3. Click the extension's toolbar icon to open the dashboard, then open **Settings**. Paste a Claude API key from the Anthropic Console, then click **Save key** and **Test key**.
4. Get your data:
   - **Your own channel:** in YouTube Studio, open Analytics, choose **Advanced mode** and the **Content** tab, and set the date range to match the analysis window in Settings (90 days by default). Make sure the table includes impressions and impressions click-through rate, then export it as a CSV. Unzip the export and upload "Table data.csv".
   - **No channel:** upload `sample_data.csv` from this repository.
5. Click **Label titles**, then **Check promise** on any labeled video.

Labeling a few dozen titles costs well under one cent. A promise check costs a few cents, depending on the transcript's length. Prices are in `extension/common.js`.

## Limitations

- The scores show patterns, not causes. A theme can score high because of when those videos came out or what they covered, not because of the title.
- Most channels have only a few videos per theme, so many groups are small. The flags say so, but small groups can still mislead.
- Average % viewed below the payoff point is a hint, not proof. It's an average, so it doesn't show exactly how many viewers left before the payoff.
- Without timestamps, the payoff point comes from the quote's position in the text, which assumes a steady speaking pace.
- The label lists are tuned for a tech news and commentary channel.
- Transcripts have to be pasted by hand.

## Roadmap

- Google sign-in and the YouTube Data and Analytics APIs, to replace the CSV upload and pasted transcripts
- YouTube Reporting API reach reports
- Label lists that can be edited in Settings
- Statistical tests at the video level, where each video is one data point

## Built with

- Plain JavaScript, HTML and CSS, with no build step or frameworks
- Chrome Manifest V3
- Claude API (Claude Haiku 5.5 for labeling, Claude Sonnet 5.5 for promise checks)
- Assistance from [Claude Code](https://claude.com/claude-code)

## License

[MIT](LICENSE)
