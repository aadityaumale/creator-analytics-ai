// Reads the YouTube Studio "Table data.csv" export.

// Splits CSV text into rows, and each row into fields.
// A field wrapped in quotes may contain commas and line breaks,
// and two quotes in a row ("") mean one real quote.
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;

  text = text.replace(/^﻿/, ""); // remove the invisible byte-order mark

  for (let i = 0; i < text.length; i++) {
    const char = text[i];

    if (inQuotes) {
      if (char !== '"') {
        field += char;
      } else if (text[i + 1] === '"') {
        field += '"';
        i++; // skip the second quote of the pair
      } else {
        inQuotes = false;
      }
    } else if (char === '"' && field === "") {
      inQuotes = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += char;
    }
  }

  if (inQuotes) {
    throw new Error("The file has a quoted field that never closes.");
  }

  // The last line may not end with a line break.
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  // Drop completely empty lines.
  return rows.filter((r) => r.some((value) => value.trim() !== ""));
}

// The columns we use, with the header names we accept for each.
// Any column not listed here, such as "Estimated revenue (USD)", is ignored:
// it is never copied into the video objects. Do not add revenue to this list.
const COLUMNS = {
  id: ["Content", "Content (video ID)"],
  title: ["Video title"],
  published: ["Video publish time"],
  duration: ["Duration", "Duration (seconds)"],
  views: ["Views"],
  watchHours: ["Watch time (hours)"],
  subscribers: ["Subscribers"],
  impressions: ["Thumbnail impressions"],
  ctr: ["Thumbnail click-through rate (%)"],
};

// Turns text into a number. Blank or unreadable values become null
// ("unknown"), which is different from a real zero.
function toNumber(text) {
  const cleaned = (text ?? "").replace(/,/g, "").trim();
  if (cleaned === "") return null;
  const number = Number(cleaned);
  return Number.isFinite(number) ? number : null;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun",
                "jul", "aug", "sep", "oct", "nov", "dec"];

// Turns "Oct 3, 2026" into "2026-10-03", which sorts correctly as text.
// Returns "" if the date is in some other format.
function toSortableDate(text) {
  const match = /^([A-Za-z]{3})[A-Za-z]* (\d{1,2}), (\d{4})$/.exec(text.trim());
  if (!match) return "";
  const month = MONTHS.indexOf(match[1].toLowerCase()) + 1;
  if (month === 0) return "";
  return `${match[3]}-${String(month).padStart(2, "0")}-${match[2].padStart(2, "0")}`;
}

// Turns the whole CSV text into a list of video objects.
// Throws an Error with a readable message if the file looks wrong.
function readStudioCsv(text) {
  const rows = parseCsv(text);
  if (rows.length === 0) {
    throw new Error("The file is empty.");
  }

  // Find each column by its header name, not by its position.
  const headers = rows[0].map((header) => header.trim());
  const position = {};
  const missing = [];
  for (const [key, names] of Object.entries(COLUMNS)) {
    position[key] = headers.findIndex((header) => names.includes(header));
    if (position[key] === -1) missing.push(names[0]);
  }
  if (missing.length > 0) {
    throw new Error(
      `Missing columns: ${missing.join(", ")}. Make sure you chose "Table data.csv".`
    );
  }

  const videos = [];
  for (const row of rows.slice(1)) {
    const get = (key) => (row[position[key]] ?? "").trim();
    const id = get("id");
    if (id === "" || id === "Total") continue;

    const duration = toNumber(get("duration"));
    const views = toNumber(get("views"));
    const watchHours = toNumber(get("watchHours"));

    // "> 0" is false for both zero and null, so we never divide by either.
    const avgViewDuration =
      views > 0 && watchHours !== null ? (watchHours * 3600) / views : null;
    const avgPercentViewed =
      duration > 0 && avgViewDuration !== null
        ? (avgViewDuration / duration) * 100
        : null;

    videos.push({
      id,
      title: get("title"),
      published: get("published"),
      publishedSortable: toSortableDate(get("published")),
      duration,
      views,
      watchHours,
      subscribers: toNumber(get("subscribers")),
      impressions: toNumber(get("impressions")),
      ctr: toNumber(get("ctr")),
      avgViewDuration,
      avgPercentViewed,
    });
  }

  if (videos.length === 0) {
    throw new Error("No video rows were found in this file.");
  }
  return videos;
}
