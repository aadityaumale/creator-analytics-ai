// Code for the dashboard page: upload, save, show, sort, and clear.
// The CSV reading itself lives in csv.js.

const IMPRESSION_FLOOR = 500;
const STORAGE_KEY = "videoData";

const csvInput = document.getElementById("csv-input");
const errorMessage = document.getElementById("error-message");
const results = document.getElementById("results");
const summary = document.getElementById("summary");
const videoRows = document.getElementById("video-rows");
const clearButton = document.getElementById("clear-button");
const headerCells = document.querySelectorAll("th[data-key]");

let savedData = null; // { fileName, videos }
let sortKey = "views";
let sortAscending = false;

function showError(message) {
  errorMessage.textContent = message;
  errorMessage.hidden = message === "";
}

// Unknown values show as a dash.
function formatNumber(value) {
  return value === null ? "—" : value.toLocaleString("en-US");
}

function formatPercent(value) {
  return value === null ? "—" : `${value.toFixed(1)}%`;
}

// Returns a sorted copy. Unknown values always go to the bottom.
function sortVideos(videos) {
  return [...videos].sort((a, b) => {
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
  const belowFloor = videos.filter(isBelowFloor).length;
  summary.textContent =
    `${videos.length} videos from ${fileName}. ` +
    `${belowFloor} below the ${IMPRESSION_FLOOR}-impression floor.`;

  for (const video of sortVideos(videos)) {
    const row = document.createElement("tr");
    if (isBelowFloor(video)) row.className = "below-floor";

    addCell(row, video.title);
    addCell(row, video.published);
    addCell(row, formatNumber(video.views), "number");
    addCell(row, formatNumber(video.impressions), "number");
    addCell(row, formatPercent(video.ctr), "number");
    addCell(row, formatPercent(video.avgPercentViewed), "number");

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

function isBelowFloor(video) {
  return video.impressions === null || video.impressions < IMPRESSION_FLOOR;
}

// textContent shows text exactly as written, so a title can never run as code.
function addCell(row, text, className) {
  const cell = document.createElement("td");
  cell.textContent = text;
  if (className) cell.className = className;
  row.append(cell);
}

csvInput.addEventListener("change", async () => {
  const file = csvInput.files[0];
  if (!file) return;
  showError("");

  try {
    const videos = readStudioCsv(await file.text());
    const newData = { fileName: file.name, videos };
    await chrome.storage.local.set({ [STORAGE_KEY]: newData });
    savedData = newData;
    render();
  } catch (error) {
    // Any data that was already loaded stays as it was.
    showError(`Could not load that file. ${error.message}`);
  }

  csvInput.value = ""; // lets you choose the same file again
});

clearButton.addEventListener("click", async () => {
  // Removes only the video data, not other things saved later.
  await chrome.storage.local.remove(STORAGE_KEY);
  savedData = null;
  showError("");
  render();
});

for (const cell of headerCells) {
  cell.querySelector("button").addEventListener("click", () => {
    const key = cell.dataset.key;
    if (key === sortKey) {
      sortAscending = !sortAscending;
    } else {
      sortKey = key;
      sortAscending = key === "title"; // text starts A-Z, others high-to-low
    }
    render();
  });
}

// When the page opens, load whatever was saved last time.
async function loadSavedData() {
  try {
    const stored = await chrome.storage.local.get(STORAGE_KEY);
    savedData = stored[STORAGE_KEY] ?? null;
    render();
  } catch (error) {
    showError(`Could not load saved data. ${error.message}`);
  }
}

loadSavedData();
