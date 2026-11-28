// Code for the dashboard page: upload, show, sort, label and clear.
// CSV reading is in csv.js, Claude requests are in claude.js, and the
// label lists and reply checks are in labels.js.

const IMPRESSION_FLOOR = 500;
const TEXT_COLUMNS = new Set(["title", "category", "title_theme", "hook_type", "promise"]);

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

let savedData = null; // { fileName, videos }
let labelCache = {}; // video ID -> { title, listVersion, category, title_theme, hook_type, promise }
let pendingRun = null; // { apiKey, videos } waiting for "Start labeling"
let sortKey = "views";
let sortAscending = false;

// Unknown values show as a dash.
function formatNumber(value) {
  return value === null ? "—" : value.toLocaleString("en-US");
}

function formatPercent(value) {
  return value === null ? "—" : `${value.toFixed(1)}%`;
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

  for (const video of sortRows(videos.map(withLabels))) {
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
    render();
  } catch (error) {
    // Any data that was already loaded stays as it was.
    showMessage(errorMessage, `Could not load that file. ${error.message}`);
  }

  csvInput.value = ""; // lets you choose the same file again
});

clearButton.addEventListener("click", async () => {
  // Removes the video data and the labels, which contain your titles.
  // The API key and settings stay.
  await chrome.storage.local.remove([STORAGE.videoData, STORAGE.labels]);
  savedData = null;
  labelCache = {};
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
    const stored = await chrome.storage.local.get([STORAGE.videoData, STORAGE.labels]);
    savedData = stored[STORAGE.videoData] ?? null;
    labelCache = stored[STORAGE.labels] ?? {};
    await showWindowDays();
    render();
  } catch (error) {
    showMessage(errorMessage, `Could not load saved data. ${error.message}`);
  }
}

loadSavedData();
