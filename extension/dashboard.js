// Code for the dashboard page: upload, show, sort, label, score and clear.
// CSV reading is in csv.js, Claude requests are in claude.js, the
// label lists and reply checks are in labels.js, the score
// calculations are in scores.js, and the promise check is in promise.js.

const IMPRESSION_FLOOR = 500;
const TEXT_COLUMNS = new Set(["title", "category", "title_theme", "hook_type", "promise"]);
const GROUP_NAMES = { title_theme: "theme", hook_type: "hook", category: "category" };
const MIN_BAR_SCALE = 10; // the bars' full width is at least ±10%

const csvInput = document.getElementById("csv-input");
const errorMessage = document.getElementById("error-message");
const windowDays = document.getElementById("window-days");
const results = document.getElementById("results");
const summary = document.getElementById("summary");
const videoRows = document.getElementById("video-rows");
const clearButton = document.getElementById("clear-button");
const labelButton = document.getElementById("label-button");
const labelConfirm = document.getElementById("label-confirm");
const labelConfirmText = document.getElementById("label-confirm-text");
const labelStart = document.getElementById("label-start");
const labelCancel = document.getElementById("label-cancel");
const labelStatus = document.getElementById("label-status");
const labelError = document.getElementById("label-error");
const headerCells = document.querySelectorAll("th[data-key]");
const groupBySelect = document.getElementById("group-by");
const scoresEmpty = document.getElementById("scores-empty");
const scoresWrap = document.getElementById("scores-wrap");
const scoreRows = document.getElementById("score-rows");
const filterBar = document.getElementById("filter-bar");
const filterText = document.getElementById("filter-text");
const showAllButton = document.getElementById("show-all-button");
const promiseDialog = document.getElementById("promise-dialog");
const promiseVideoTitle = document.getElementById("promise-video-title");
const promiseLabel = document.getElementById("promise-label");
const promiseResult = document.getElementById("promise-result");
const transcriptInput = document.getElementById("transcript-input");
const promiseEstimate = document.getElementById("promise-estimate");
const promiseStatus = document.getElementById("promise-status");
const promiseError = document.getElementById("promise-error");
const promiseCheckButton = document.getElementById("promise-check-button");
const promiseCloseButton = document.getElementById("promise-close-button");

const VERDICT_NAMES = {
  delivered: "Delivered",
  partly: "Partly delivered",
  not_delivered: "Not delivered",
};

let transcripts = {}; // video ID -> { text, hash }
let promiseChecks = {}; // video ID -> saved promise check result
let dialogVideoId = null; // the video shown in the promise panel
let checkingVideoId = null; // the video being checked right now, if any

let savedData = null; // { fileName, videos }
let groupBy = "title_theme";
let filter = null; // { key, value } when the table shows one group only
let labelCache = {}; // video ID -> { title, listVersion, category, title_theme, hook_type, promise }
let pendingRun = null; // { apiKey, videos } waiting for "Start labeling"
let sortKey = "views";
let sortAscending = false;

// Unknown values show as a dash.
function formatNumber(value) {
  return value === null ? "—" : value.toLocaleString("en-US");
}

function formatPercent(value, decimals = 1) {
  return value === null ? "—" : `${value.toFixed(decimals)}%`;
}

// Shows a relative difference such as "+18% vs channel" or "−7% vs channel".
function formatDifference(value) {
  if (value === null || value === undefined) return "—";
  const rounded = Math.round(value);
  const sign = rounded > 0 ? "+" : rounded < 0 ? "−" : "±";
  return `${sign}${Math.abs(rounded)}% vs channel`;
}

function groupName(value) {
  return value === null ? "unlabeled" : formatLabel(value);
}

// Shows "win_for_users" as "win for users".
function formatLabel(value) {
  return value === null ? "—" : value.replace(/_/g, " ");
}

function isBelowFloor(video) {
  return video.impressions === null || video.impressions < IMPRESSION_FLOOR;
}

// Adds a video's current labels to it, or nulls if it has none.
function withLabels(video) {
  const labels = currentLabels(video, labelCache);
  return {
    ...video,
    category: labels?.category ?? null,
    title_theme: labels?.title_theme ?? null,
    hook_type: labels?.hook_type ?? null,
    promise: labels?.promise ?? null,
  };
}

// Returns a sorted copy. Unknown values always go to the bottom.
function sortRows(rows) {
  return [...rows].sort((a, b) => {
    const x = a[sortKey];
    const y = b[sortKey];
    const xUnknown = x === null || x === "";
    const yUnknown = y === null || y === "";
    if (xUnknown || yUnknown) return xUnknown - yUnknown;

    const order = typeof x === "string" ? x.localeCompare(y) : x - y;
    return sortAscending ? order : -order;
  });
}

function render() {
  results.hidden = savedData === null;
  videoRows.replaceChildren();
  if (savedData === null) return;

  const { videos, fileName } = savedData;
  const eligible = videos.filter((video) => !isBelowFloor(video));
  const labeled = eligible.filter((video) => currentLabels(video, labelCache)).length;
  summary.textContent =
    `${videos.length} videos from ${fileName}. ` +
    `${videos.length - eligible.length} below the ${IMPRESSION_FLOOR}-impression floor. ` +
    `${labeled} of ${eligible.length} labeled.`;

  const allRows = videos.map(withLabels);
  renderScores(allRows.filter((video) => !isBelowFloor(video)));

  // When a group is selected, show only its videos (all at or above the floor).
  let shownRows = allRows;
  filterBar.hidden = filter === null;
  if (filter) {
    shownRows = allRows.filter(
      (video) => !isBelowFloor(video) && video[filter.key] === filter.value
    );
    filterText.textContent =
      `Showing ${plural(shownRows.length, "video")} with ` +
      `${GROUP_NAMES[filter.key]}: ${groupName(filter.value)}.`;
  }

  for (const video of sortRows(shownRows)) {
    const row = document.createElement("tr");
    if (isBelowFloor(video)) row.className = "below-floor";

    addCell(row, video.title, "wrap");
    addCell(row, video.published);
    addCell(row, formatNumber(video.views), "number");
    addCell(row, formatNumber(video.impressions), "number");
    addCell(row, formatPercent(video.ctr), "number");
    addCell(row, formatPercent(video.avgPercentViewed), "number");
    addCell(row, formatLabel(video.category));
    addCell(row, formatLabel(video.title_theme));
    addCell(row, formatLabel(video.hook_type));
    addCell(row, video.promise ?? "—", "wrap");
    addPromiseCell(row, video);

    videoRows.append(row);
  }

  // Show an arrow on the column being sorted.
  for (const cell of headerCells) {
    if (cell.dataset.key === sortKey) {
      cell.setAttribute("aria-sort", sortAscending ? "ascending" : "descending");
    } else {
      cell.removeAttribute("aria-sort");
    }
  }
}

// eligibleRows: videos at or above the floor, with their labels.
function renderScores(eligibleRows) {
  const { channel, groups } = buildScores(eligibleRows, groupBy);
  const hasLabels = channel.count > 0;
  scoresEmpty.hidden = hasLabels;
  scoresWrap.hidden = !hasLabels;
  scoreRows.replaceChildren();
  if (!hasLabels) return;

  // The longest bar sets the scale, so every bar fits.
  const scale = Math.max(MIN_BAR_SCALE, ...groups.map((group) => Math.abs(group.ctrVsChannel ?? 0)));

  scoreRows.append(scoreRow(channel, scale, null));
  for (const group of groups) scoreRows.append(scoreRow(group, scale, group));
}

// group is null for the channel average row.
function scoreRow(stats, scale, group) {
  const row = document.createElement("tr");
  const nameCell = document.createElement("td");

  if (group === null) {
    row.className = "channel-row";
    nameCell.textContent = "Channel average";
  } else {
    const selected = filter?.key === groupBy && filter.value === group.value;
    if (selected) row.className = "selected";
    const button = document.createElement("button");
    button.type = "button";
    button.className = "group-button";
    button.textContent = groupName(group.value);
    button.setAttribute("aria-pressed", String(selected));
    button.addEventListener("click", () => {
      filter = { key: groupBy, value: group.value };
      render();
    });
    nameCell.append(button);
  }
  row.append(nameCell);

  addCell(row, String(stats.count), "number");
  addCell(row, formatNumber(stats.impressions), "number");
  addCell(row, formatPercent(stats.ctr, 2), "number");
  addCell(row, formatDifference(stats.ctrVsChannel), "number");
  row.append(barCell(stats.ctrVsChannel, scale));
  addCell(row, formatPercent(stats.avgPercentViewed), "number");
  addCell(row, formatDifference(stats.viewedVsChannel), "number");
  addCell(row, flagText(stats));
  return row;
}

function flagText(stats) {
  const flags = [];
  if (stats.lowConfidence) flags.push(`Low confidence (only ${plural(stats.count, "video")})`);
  if (stats.drivenByOne) {
    flags.push(`Driven by one video (${Math.round(stats.topShare * 100)}% of impressions)`);
  }
  return flags.length > 0 ? flags.join("; ") : "—";
}

// A bar that starts at the center line (the channel average) and goes
// right for above average or left for below. The number is in the
// "CTR vs channel" column, so the bar is hidden from screen readers.
function barCell(difference, scale) {
  const cell = document.createElement("td");
  const track = document.createElement("div");
  track.className = "bar-track";
  track.setAttribute("aria-hidden", "true");
  if (difference !== null && difference !== undefined) {
    const bar = document.createElement("div");
    bar.className = difference >= 0 ? "bar above" : "bar below";
    bar.style.width = `${Math.min(50, (Math.abs(difference) / scale) * 50)}%`;
    track.append(bar);
  }
  cell.append(track);
  return cell;
}

// Returns the saved promise check for a video, or null if there is none or
// it's out of date (the transcript, title or title promise changed).
function currentPromiseCheck(video) {
  const labels = currentLabels(video, labelCache);
  const check = promiseChecks[video.id];
  const transcript = transcripts[video.id];
  if (!labels || !check || !transcript) return null;
  if (
    check.transcriptHash !== transcript.hash ||
    check.title !== video.title ||
    check.promise !== labels.promise
  ) {
    return null;
  }
  return check;
}

// Turns a promise check into a short line of text, plus a warning flag if needed.
function describePromiseCheck(check, video) {
  const name = VERDICT_NAMES[check.verdict];
  if (check.verdict === "not_delivered") return { text: name, flag: null };
  if (!check.quoteGiven) return { text: `${name} (no quote given)`, flag: null };
  if (!check.location) return { text: `${name} (quote not found)`, flag: null };

  const point = deliveryPoint(check.location, video.duration);
  let text;
  if (point.seconds !== null) {
    text = `${name} at ${formatTimestamp(point.seconds)}`;
    if (point.percent !== null) text += ` (~${Math.round(point.percent)}% in)`;
  } else {
    text = `${name} at ~${Math.round(point.percent)}% of the transcript`;
  }

  let flag = null;
  if (point.percent !== null && point.percent > 100) {
    flag = "This timestamp is after the video's end. Is this the right transcript?";
  } else if (
    point.percent !== null &&
    video.avgPercentViewed !== null &&
    video.avgPercentViewed < point.percent
  ) {
    flag =
      "Most viewers leave before the payoff " +
      `(average ${video.avgPercentViewed.toFixed(1)}% viewed, payoff at ~${Math.round(point.percent)}%)`;
  }
  return { text, flag };
}

// The "Promise" column: the result (if any) and a button for the panel.
// Only labeled videos can be checked, because the check needs the title promise.
function addPromiseCell(row, video) {
  const cell = document.createElement("td");
  cell.className = "wrap";
  if (video.promise === null) {
    cell.textContent = "—";
    row.append(cell);
    return;
  }

  const check = currentPromiseCheck(video);
  if (check) {
    const { text, flag } = describePromiseCheck(check, video);
    const line = document.createElement("div");
    line.textContent = text;
    cell.append(line);
    if (flag) {
      const flagLine = document.createElement("div");
      flagLine.className = "payoff-flag";
      flagLine.textContent = flag;
      cell.append(flagLine);
    }
  }

  const button = document.createElement("button");
  button.type = "button";
  button.className = "btn btn-secondary btn-small";
  button.textContent = check ? "Details" : "Check promise";
  button.addEventListener("click", () => openPromiseDialog(video.id));
  cell.append(button);
  row.append(cell);
}

// textContent shows text exactly as written, so a title can never run as code.
function addCell(row, text, className) {
  const cell = document.createElement("td");
  cell.textContent = text;
  if (className) cell.className = className;
  row.append(cell);
}

function setBusy(busy) {
  labelButton.disabled = busy;
  clearButton.disabled = busy;
  csvInput.disabled = busy;
}

function resetLabelMessages() {
  pendingRun = null;
  labelConfirm.hidden = true;
  showMessage(labelStatus, "");
  showMessage(labelError, "");
}

csvInput.addEventListener("change", async () => {
  const file = csvInput.files[0];
  if (!file) return;
  showMessage(errorMessage, "");
  resetLabelMessages();

  try {
    const videos = readStudioCsv(await file.text());
    const newData = { fileName: file.name, videos };
    await chrome.storage.local.set({ [STORAGE.videoData]: newData });
    savedData = newData;
    filter = null;
    render();
  } catch (error) {
    // Any data that was already loaded stays as it was.
    showMessage(errorMessage, `Could not load that file. ${error.message}`);
  }

  csvInput.value = ""; // lets you choose the same file again
});

clearButton.addEventListener("click", async () => {
  // Removes the video data, labels, transcripts and promise checks,
  // which all contain your channel's data. The API key and settings stay.
  await chrome.storage.local.remove([
    STORAGE.videoData,
    STORAGE.labels,
    STORAGE.transcripts,
    STORAGE.promiseChecks,
  ]);
  savedData = null;
  labelCache = {};
  transcripts = {};
  promiseChecks = {};
  filter = null;
  showMessage(errorMessage, "");
  resetLabelMessages();
  render();
});

// Step 1: work out what would be labeled and show the cost. Nothing is sent yet.
labelButton.addEventListener("click", async () => {
  resetLabelMessages();
  const apiKey = await loadApiKey();
  if (!apiKey) {
    showMessage(labelError, "Add your Claude API key on the Settings page first.");
    return;
  }

  const videos = savedData.videos;
  const eligible = videos.filter((video) => !isBelowFloor(video));
  const toLabel = eligible.filter((video) => !currentLabels(video, labelCache));
  if (toLabel.length === 0) {
    showMessage(labelStatus, `All ${eligible.length} videos above the floor are already labeled.`);
    return;
  }

  const { batches, cost } = estimateLabelCost(toLabel);
  labelConfirmText.textContent =
    `Label ${plural(toLabel.length, "video")} in ${plural(batches, "request")}? ` +
    `Estimated cost: about ${formatDollars(cost)}. ` +
    `Already labeled: ${eligible.length - toLabel.length}. ` +
    `Skipped because they're below the floor: ${videos.length - eligible.length}.`;
  pendingRun = { apiKey, videos: toLabel };
  labelConfirm.hidden = false;
});

labelCancel.addEventListener("click", resetLabelMessages);

// Step 2: send the batches one at a time, saving after each one.
labelStart.addEventListener("click", () => {
  const run = pendingRun;
  resetLabelMessages();
  if (run) runLabeling(run);
});

async function runLabeling({ apiKey, videos }) {
  setBusy(true);
  const batchCount = Math.ceil(videos.length / LABEL_BATCH_SIZE);
  let labeled = 0;
  let missing = 0;
  let cost = 0;

  try {
    for (let start = 0; start < videos.length; start += LABEL_BATCH_SIZE) {
      const batch = videos.slice(start, start + LABEL_BATCH_SIZE);
      const progress = `Labeling batch ${start / LABEL_BATCH_SIZE + 1} of ${batchCount}…`;
      showMessage(labelStatus, progress);

      const result = await labelBatch(apiKey, batch, (seconds) => {
        showMessage(labelStatus, `Rate limit reached. Waiting ${seconds} seconds, then retrying once…`);
      });
      cost += result.cost;

      for (const video of batch) {
        const labels = result.labels.get(video.id);
        if (!labels) {
          missing++;
          continue;
        }
        labelCache[video.id] = { title: video.title, listVersion: LABEL_LIST_VERSION, ...labels };
        labeled++;
      }
      await chrome.storage.local.set({ [STORAGE.labels]: labelCache });
      render();
    }

    let message = `Done. Labeled ${plural(labeled, "video")}. Actual cost: ${formatDollars(cost)}.`;
    if (missing > 0) {
      message +=
        ` ${plural(missing, "video")} ${missing === 1 ? "was" : "were"} missing or invalid` +
        " in Claude's reply. Click Label titles again to retry.";
    }
    showMessage(labelStatus, message);
  } catch (error) {
    let message = error.message;
    if (labeled > 0) {
      message += ` ${plural(labeled, "video")} labeled before this happened ${labeled === 1 ? "is" : "are"} saved.`;
    }
    showMessage(labelStatus, "");
    showMessage(labelError, message);
  } finally {
    setBusy(false);
  }
}

for (const cell of headerCells) {
  cell.querySelector("button").addEventListener("click", () => {
    const key = cell.dataset.key;
    if (key === sortKey) {
      sortAscending = !sortAscending;
    } else {
      sortKey = key;
      sortAscending = TEXT_COLUMNS.has(key); // text starts A-Z, numbers high-to-low
    }
    render();
  });
}

groupBySelect.addEventListener("change", () => {
  groupBy = groupBySelect.value;
  filter = null; // a group from the old grouping no longer applies
  render();
});

showAllButton.addEventListener("click", () => {
  filter = null;
  render();
});

// The video in the promise panel, with its labels.
function dialogVideo() {
  const video = savedData?.videos.find((v) => v.id === dialogVideoId);
  return video ? withLabels(video) : null;
}

function openPromiseDialog(videoId) {
  dialogVideoId = videoId;
  const video = dialogVideo();
  promiseVideoTitle.textContent = video.title;
  promiseLabel.textContent = video.promise;
  transcriptInput.value = transcripts[videoId]?.text ?? "";
  showMessage(promiseStatus, checkingVideoId === videoId ? "Checking…" : "");
  showMessage(promiseError, "");
  showPromiseResult();
  updatePromiseEstimate();
  promiseDialog.showModal();
}

// Shows the saved result in the panel, if there is a current one.
function showPromiseResult() {
  const video = dialogVideo();
  const check = video ? currentPromiseCheck(video) : null;
  promiseResult.replaceChildren();
  promiseResult.hidden = check === null;
  if (!check) return;

  const { text, flag } = describePromiseCheck(check, video);
  const addLine = (label, value, className) => {
    const p = document.createElement("p");
    if (className) p.className = className;
    if (label) {
      const strong = document.createElement("strong");
      strong.textContent = `${label} `;
      p.append(strong);
    }
    p.append(value);
    promiseResult.append(p);
  };
  addLine("Result:", text);
  if (flag) addLine("", flag, "payoff-flag");
  if (check.quoteGiven) addLine("Quote:", `“${check.evidenceQuote}”`);
  addLine("Why:", check.explanation);
  if (check.answeredBy !== PROMISE_MODEL) {
    addLine("Note:", `Answered by ${check.answeredBy} because Claude Sonnet 5.5 declined.`);
  }
}

// Shows the estimated cost for the transcript in the box. Nothing is sent.
function updatePromiseEstimate() {
  const video = dialogVideo();
  if (!video) return;
  const raw = transcriptInput.value.trim();
  promiseCheckButton.disabled = true;

  if (raw === "") {
    promiseEstimate.textContent = "Paste a transcript to see the estimated cost.";
    return;
  }
  if (currentPromiseCheck(video) && transcripts[video.id]?.text === raw) {
    promiseEstimate.textContent =
      "This transcript was already checked, so there's nothing to send. Change the transcript to check again.";
    return;
  }

  const transcript = parseTranscript(raw);
  const { inputTokens, cost } = estimatePromiseCost(video.title, video.promise, transcript.text);
  promiseEstimate.textContent =
    `Estimated cost: about ${formatDollars(cost)} ` +
    `(about ${inputTokens.toLocaleString("en-US")} tokens sent to Claude Sonnet 5.5, plus its reply). ` +
    (transcript.hasTimestamps
      ? "Timestamps found."
      : "No timestamps found, so the payoff point will be estimated from the quote's position in the text.");
  promiseCheckButton.disabled = checkingVideoId !== null;
}

transcriptInput.addEventListener("input", updatePromiseEstimate);

promiseCloseButton.addEventListener("click", () => promiseDialog.close());

// True if the panel is open and showing this video. A check can finish
// after the panel was closed or switched to another video.
function panelShows(videoId) {
  return promiseDialog.open && dialogVideoId === videoId;
}

promiseCheckButton.addEventListener("click", async () => {
  const id = dialogVideoId;
  const video = dialogVideo();
  if (!video || video.promise === null || checkingVideoId !== null) return;
  const raw = transcriptInput.value.trim();
  showMessage(promiseStatus, "");
  showMessage(promiseError, "");

  const apiKey = await loadApiKey();
  if (!apiKey) {
    showMessage(promiseError, "Add your Claude API key on the Settings page first.");
    return;
  }
  if (parseTranscript(raw).text === "") {
    showMessage(promiseError, "No transcript text found. Paste the text from YouTube's transcript panel.");
    return;
  }

  // The same transcript is never checked twice.
  const hash = await hashText(raw);
  const existing = currentPromiseCheck(video);
  if (existing && existing.transcriptHash === hash) {
    showMessage(promiseStatus, "This transcript was already checked. Nothing was sent.");
    return;
  }

  checkingVideoId = id;
  setBusy(true);
  promiseCheckButton.disabled = true;
  transcriptInput.readOnly = true;
  showMessage(promiseStatus, "Checking… This can take a minute.");

  try {
    transcripts[id] = { text: raw, hash };
    await chrome.storage.local.set({ [STORAGE.transcripts]: transcripts });

    const { result, cost } = await checkPromise(apiKey, video.title, video.promise, raw, (seconds) => {
      if (panelShows(id)) {
        showMessage(promiseStatus, `Rate limit reached. Waiting ${seconds} seconds, then retrying once…`);
      }
    });
    promiseChecks[id] = { ...result, transcriptHash: hash, title: video.title, promise: video.promise };
    await chrome.storage.local.set({ [STORAGE.promiseChecks]: promiseChecks });
    if (panelShows(id)) showMessage(promiseStatus, `Done. Actual cost: ${formatDollars(cost)}.`);
  } catch (error) {
    if (panelShows(id)) {
      showMessage(promiseStatus, "");
      showMessage(promiseError, error.message);
    }
  } finally {
    checkingVideoId = null;
    setBusy(false);
    transcriptInput.readOnly = false;
    render();
    if (panelShows(id)) {
      showPromiseResult();
      updatePromiseEstimate();
    }
  }
});

async function showWindowDays() {
  const settings = await loadSettings();
  windowDays.textContent = settings.analysisWindowDays;
}

// If the window is changed on the Settings page, update the reminder here too.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes[STORAGE.settings]) showWindowDays();
});

// When the page opens, load whatever was saved last time.
async function loadSavedData() {
  try {
    const stored = await chrome.storage.local.get([
      STORAGE.videoData,
      STORAGE.labels,
      STORAGE.transcripts,
      STORAGE.promiseChecks,
    ]);
    savedData = stored[STORAGE.videoData] ?? null;
    labelCache = stored[STORAGE.labels] ?? {};
    transcripts = stored[STORAGE.transcripts] ?? {};
    promiseChecks = stored[STORAGE.promiseChecks] ?? {};
    await showWindowDays();
    render();
  } catch (error) {
    showMessage(errorMessage, `Could not load saved data. ${error.message}`);
  }
}

loadSavedData();
