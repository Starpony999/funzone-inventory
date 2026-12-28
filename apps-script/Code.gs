/**
 * Fun Zone Inventory — Google Apps Script web app.
 *
 * Cassidy deploys this once. The phone site calls it. The script runs as
 * Cassidy, so staff do not sign in with Google. A PIN in Script properties
 * (FUNZONE_PIN) is the only password.
 *
 * Setup steps are in SETUP.md at the root of the funzone-inventory repo.
 *
 * The count math in mapCountOntoRow_ must stay in step with
 * js/sheetmap.js mapCountOntoRow. That function is the one place that
 * decides which cells a count changes.
 *
 * Count columns (F, G, J, K, L, U) can replace a plain number or hand math
 * such as =72*2-12. A formula that names a cell or a function is left alone.
 * Column D is never replaced when it already has a formula.
 *
 * Do not add @OnlyCurrentDoc. This script opens the inventory file and the
 * barcodes file by id, and it creates next year's inventory file in the Fun
 * Zone Information folder. If the project is limited to the current
 * spreadsheet, saves fail with "Specified permissions are not sufficient to
 * call SpreadsheetApp.openById". The scopes to put in appsscript.json are in
 * SETUP.md. Creating that yearly file needs Drive write access, not
 * drive.readonly.
 */

var FOLDER_ID = "11ba7qa03V3YR4frWvtsp6R0wtxvH-j0T";
var INVENTORY_2026_ID = "1Y2YfTxk5BmEvXTbjAyW5V61rKVwlxpTRx5mz9q5bme4";
var BARCODES_ID = "1GmgIaz8z2V-zBXUak8iGjzDGNsWRVIITrLJ98GXiIdc";
var TIMEZONE = "America/Chicago";

// Same names as js/sheetmap.js MONTH_ABBR.
var MONTH_ABBR = {
  1: "Jan",
  2: "Feb",
  3: "Mar",
  4: "Apr",
  5: "May",
  6: "June",
  7: "July",
  8: "Aug",
  9: "Sept",
  10: "Oct",
  11: "Nov",
  12: "Dec"
};

var MONTH_INDEX = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12
};

// Plain count inputs blanked on a brand-new month tab, and nowhere else.
// Same columns as MONTH_RESET_COLUMNS in js/sheetmap.js: F G J K L U.
// Formulas in these columns are left alone. Every other column stays as copied.
var CLEAR_COLS = [6, 7, 10, 11, 12, 21]; // F G J K L U

var SECTION_COL = { Front: 10, Back: 11, "Break Room": 12 }; // J K L

// Bump this when the app needs a new paste-and-deploy. The phone compares it
// with EXPECTED_SCRIPT_VERSION in js/data.js.
// Version 6 returns each item's current Front, Back, Break Room, weight,
// bin, and Total counts so the session cards can show the sheet, including
// counts other people entered.
// Version 7 adds a missing item to the current month tab when a count,
// pieces-per-ounce, or bin measure is saved for that name, using Guru
// tickets from Barcodes columns G/H when those cells have a whole number.
// Version 8 writes applyCount to the named month tab when the phone sends
// one, skips a negative leftover aimed at an earlier month, and ignores a
// repeated jobId so a retried save is not added twice.
// Version 9 stores Pieces per inner and Pieces per case on the Barcodes tab.
// Those sizes are shared by WPR and CPR. Pack Sizes stays as a fallback for
// items that do not have a barcode row yet.
// Version 10 creates FunZone Inventory <year> in the Fun Zone Information
// folder when a new year starts, seeds each store's January tab from that
// store's latest tab in the previous year's file, and removes the blank
// Sheet1 that Google adds to a brand-new spreadsheet.
var SCRIPT_VERSION = 10;
var APPLIED_JOBS_KEY = "FZ_APPLIED_JOBS";
var APPLIED_JOBS_MAX = 250;

function doGet(e) {
  var params = (e && e.parameter) || {};
  return respond_(handle_({
    pin: params.pin || "",
    action: params.action || "ping",
    store: params.store || ""
  }));
}

function doPost(e) {
  try {
    var body = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    return respond_(handle_(body));
  } catch (err) {
    return respond_({ ok: false, error: "bad-json", message: "The app sent something this script could not read." });
  }
}

function respond_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function handle_(body) {
  var result = dispatch_(body);
  if (result && typeof result === "object") result.scriptVersion = SCRIPT_VERSION;
  return result;
}

function dispatch_(body) {
  body = body || {};
  var expected = PropertiesService.getScriptProperties().getProperty("FUNZONE_PIN") || "";
  if (!expected) {
    return {
      ok: false,
      error: "pin-not-set",
      message: "The script does not have a PIN yet. Add Script property FUNZONE_PIN."
    };
  }
  if (!pinsMatch_(body.pin, expected)) {
    return { ok: false, error: "bad-pin", message: "That PIN doesn't match." };
  }
  var action = String(body.action || "");
  if (action === "ping") return { ok: true, message: "Connected." };
  try {
    if (action === "getCatalog") return withLock_(function () { return getCatalog_(body); });
    if (action === "applyCount") return withLock_(function () { return applyCount_(body); });
    if (action === "saveBarcode") return withLock_(function () { return saveBarcode_(body); });
    if (action === "addItem") return withLock_(function () { return addItem_(body); });
    if (action === "savePerOz") return withLock_(function () { return savePerOz_(body); });
    if (action === "saveFullBin") return withLock_(function () { return saveMeasure_(body, 20); });
    if (action === "saveFrontCount") return withLock_(function () { return saveMeasure_(body, 9); });
    if (action === "savePackSize") return withLock_(function () { return savePackSize_(body); });
    if (action === "saveContainer") return withLock_(function () { return saveContainer_(body); });
    if (action === "saveBackFull") return withLock_(function () { return saveBackFull_(body); });
    if (action === "undoBarcode") return withLock_(function () { return undoBarcode_(body); });
    if (action === "saveQuickGroup") return withLock_(function () { return saveQuickGroup_(body); });
    if (action === "copyStoreName") return withLock_(function () { return copyStoreName_(body); });
  } catch (err) {
    return { ok: false, error: err.code || "script-error", message: err.message || String(err) };
  }
  return { ok: false, error: "unknown-action", message: "Unknown action." };
}

// Nested waitLock is safe in Apps Script, but a nested releaseLock drops the
// outer lock. Depth keeps one acquire/release pair for the whole request.
var LOCK_DEPTH_ = 0;

function withLock_(fn) {
  if (LOCK_DEPTH_ > 0) return fn();
  var lock = LockService.getScriptLock();
  // Yearly file creation and a cross-spreadsheet tab copy can take longer
  // than a count write. The second phone on Jan 1 waits for the first.
  lock.waitLock(60000);
  LOCK_DEPTH_ = 1;
  try {
    return fn();
  } finally {
    LOCK_DEPTH_ = 0;
    lock.releaseLock();
  }
}

function pinsMatch_(given, expected) {
  given = String(given || "");
  expected = String(expected || "");
  if (!expected || given.length !== expected.length) return false;
  var mismatch = 0;
  for (var i = 0; i < expected.length; i++) {
    mismatch |= given.charCodeAt(i) ^ expected.charCodeAt(i);
  }
  return mismatch === 0;
}

function storeNow_() {
  var stamp = Utilities.formatDate(new Date(), TIMEZONE, "yyyy-M");
  var parts = stamp.split("-");
  return { year: Number(parts[0]), month: Number(parts[1]) };
}

function parseTab_(name) {
  var match = String(name || "").trim().match(/^(WPR|CPR)\s*-?\s*([A-Za-z]+)\s+(\d{4})$/);
  if (!match) return null;
  var month = MONTH_INDEX[match[2].toLowerCase()];
  if (!month) return null;
  return { store: match[1], month: month, year: Number(match[3]), name: String(name).trim() };
}

function inventoryName_(year) {
  return "FunZone Inventory " + year;
}

function inventoryFolder_() {
  return DriveApp.getFolderById(FOLDER_ID);
}

function findInventoryFile_(year) {
  var files = inventoryFolder_().getFilesByName(inventoryName_(year));
  if (files.hasNext()) return files.next();
  return null;
}

// Open an existing yearly file. Never creates one. 2026 still falls back to
// the known spreadsheet id when the folder lookup misses.
function findInventory_(year) {
  try {
    var file = findInventoryFile_(year);
    if (file) return SpreadsheetApp.open(file);
  } catch (err) {
    // Fall through to the known 2026 file if Drive lookup fails.
  }
  if (String(year) === "2026") {
    try {
      return SpreadsheetApp.openById(INVENTORY_2026_ID);
    } catch (err2) {
      return null;
    }
  }
  return null;
}

function createYearlyInventory_(year) {
  var name = inventoryName_(year);
  var folder = inventoryFolder_();
  var ss = SpreadsheetApp.create(name);
  try {
    DriveApp.getFileById(ss.getId()).moveTo(folder);
  } catch (err) {
    try {
      DriveApp.getFileById(ss.getId()).setTrashed(true);
    } catch (ignored) {}
    var moveFail = new Error("Could not put " + name + " in the Fun Zone Information folder.");
    moveFail.code = "no-spreadsheet";
    throw moveFail;
  }
  return ss;
}

function openInventory_(year) {
  var found = findInventory_(year);
  if (found) return found;
  // 2026 already has a known file. Do not create a second FunZone Inventory 2026.
  if (String(year) === "2026") {
    var missing2026 = new Error("There's no spreadsheet named " + inventoryName_(year) + " in the Fun Zone Information folder.");
    missing2026.code = "no-spreadsheet";
    throw missing2026;
  }
  return withLock_(function () {
    var again = findInventory_(year);
    if (again) return again;
    try {
      return createYearlyInventory_(year);
    } catch (err) {
      if (err && err.code) throw err;
      var error = new Error("There's no spreadsheet named " + inventoryName_(year) + " in the Fun Zone Information folder.");
      error.code = "no-spreadsheet";
      throw error;
    }
  });
}

function currentMonthSheet_(ss, store, now) {
  var sheets = ss.getSheets();
  for (var i = 0; i < sheets.length; i++) {
    var info = parseTab_(sheets[i].getName());
    if (info && info.store === store && info.year === now.year && info.month === now.month) {
      return ss.getSheetByName(info.name);
    }
  }
  return null;
}

function latestEarlierTab_(ss, store, cursor) {
  var sheets = ss.getSheets();
  var best = null;
  for (var i = 0; i < sheets.length; i++) {
    var info = parseTab_(sheets[i].getName());
    if (!info || info.store !== store) continue;
    var score = info.year * 12 + info.month;
    if (score < cursor && (!best || score > best.score)) {
      best = { score: score, name: info.name };
    }
  }
  return best ? ss.getSheetByName(best.name) : null;
}

// Prefer an earlier tab in this year's file. In January that file is empty,
// so copy the store's latest tab from FunZone Inventory <year - 1>.
function sourceTabForMonth_(ss, store, now) {
  var cursor = now.year * 12 + now.month;
  var local = latestEarlierTab_(ss, store, cursor);
  if (local) return local;
  var previous = findInventory_(now.year - 1);
  if (!previous) return null;
  return latestEarlierTab_(previous, store, cursor);
}

function sheetIsUnused_(sheet) {
  return sheet.getLastRow() === 0 && sheet.getLastColumn() === 0;
}

// A brand-new spreadsheet starts with a blank Sheet1. Drop it once a real
// month tab is in the file. Leave Sheet1 if it has data or is the only sheet.
function removeDefaultSheet1_(ss) {
  var sheet1 = ss.getSheetByName("Sheet1");
  if (!sheet1) return;
  if (ss.getSheets().length < 2) return;
  if (!sheetIsUnused_(sheet1)) return;
  ss.deleteSheet(sheet1);
}

function ensureMonth_(ss, store) {
  if (store !== "WPR" && store !== "CPR") {
    var bad = new Error("Unknown store.");
    bad.code = "bad-store";
    throw bad;
  }
  var now = storeNow_();
  var desired = store + " - " + MONTH_ABBR[now.month] + " " + now.year;
  var existing = currentMonthSheet_(ss, store, now);
  if (existing) return existing;
  return withLock_(function () {
    var again = currentMonthSheet_(ss, store, now);
    if (again) return again;
    var source = sourceTabForMonth_(ss, store, now);
    if (!source) {
      var missing = new Error("No earlier month tab to copy for " + store + ".");
      missing.code = "no-previous-tab";
      throw missing;
    }
    // Measure the previous tab first. getLastRow() on a sheet that copyTo()
    // just returned is often 0 until the copy finishes, and the old clear
    // then skipped every column. September's Front / Back / Break Room
    // numbers stayed on October. The previous tab is only read.
    // Cross-spreadsheet copyTo names the new tab "Copy of <original name>".
    // setName replaces that. Formulas, formatting, and headers come across
    // with the copy; only the count inputs on the copy are cleared.
    var lastRow = source.getLastRow();
    var masks = countInputFormulaMask_(source, lastRow);
    var copy = source.copyTo(ss);
    copy.setName(desired);
    ss.setActiveSheet(copy);
    ss.moveActiveSheet(1);
    clearPlainCountInputs_(copy, masks);
    removeDefaultSheet1_(ss);
    SpreadsheetApp.flush();
    return copy;
  });
}

// True when a count formula names a cell or a function and must be kept.
// Same test as keepsCountFormula in js/sheetmap.js. Hand math has no letters
// after "=" (=72*2-12, =6*12-1, =(7*4+7+36)*12, =100+1200) and is not kept.
function keepsCountFormula_(formula) {
  var text = String(formula || "").replace(/^\s+|\s+$/g, "");
  if (!text || text.charAt(0) !== "=") return false;
  return /[A-Za-z]/.test(text.substring(1));
}

// True where a count-input cell on the source tab must be kept.
// Index i of the result matches CLEAR_COLS[i]. Row 0 of each mask is sheet row 2.
function countInputFormulaMask_(sheet, lastRow) {
  var masks = [];
  var height = lastRow - 1;
  for (var i = 0; i < CLEAR_COLS.length; i++) {
    var mask = [];
    if (height >= 1 && CLEAR_COLS[i] <= sheet.getMaxColumns()) {
      var formulas = sheet.getRange(2, CLEAR_COLS[i], height, 1).getFormulas();
      for (var r = 0; r < formulas.length; r++) mask.push(keepsCountFormula_(formulas[r][0]));
    }
    masks.push(mask);
  }
  return masks;
}

// Blank plain values and hand-math formulas in F, G, J, K, L, and U on the
// copied tab only. masks come from the previous tab. A true entry names a
// cell or a function and is not cleared.
// Same run rules as plainCountRuns in js/sheetmap.js.
function clearPlainCountInputs_(sheet, masks) {
  for (var i = 0; i < CLEAR_COLS.length; i++) {
    var runs = plainCountRuns_(masks[i] || []);
    for (var j = 0; j < runs.length; j++) {
      sheet.getRange(runs[j].startRow, CLEAR_COLS[i], runs[j].numRows, 1).clearContent();
    }
  }
}

function plainCountRuns_(formulaMask) {
  var runs = [];
  var start = -1;
  var mask = formulaMask || [];
  for (var r = 0; r <= mask.length; r++) {
    var keep = r < mask.length && mask[r];
    if (r < mask.length && !keep) {
      if (start < 0) start = r;
    } else if (start >= 0) {
      runs.push({ startRow: start + 2, numRows: r - start });
      start = -1;
    }
  }
  return runs;
}

function getCatalog_(body) {
  var store = body.store === "CPR" ? "CPR" : "WPR";
  var now = storeNow_();
  var ss = openInventory_(now.year);
  var sheet = ensureMonth_(ss, store);
  syncBarcodePacksFromPackSizes_();
  return {
    ok: true,
    tab: sheet.getName(),
    spreadsheet: ss.getName(),
    items: readItems_(sheet),
    locations: readLocations_(sheet),
    barcodes: readBarcodes_(),
    binItems: readBinItems_(),
    packSizes: readPackSizes_(),
    containers: readContainers_(),
    backContainers: readBackContainers_(),
    quickGroups: readQuickGroups_()
  };
}

function readItems_(sheet) {
  var last = sheet.getLastRow();
  if (last < 2) return [];
  var values = sheet.getRange(2, 1, last - 1, 21).getValues();
  var items = [];
  for (var i = 0; i < values.length; i++) {
    var name = String(values[i][0] || "").replace(/\s+$/g, "").replace(/^\s+/g, "");
    if (!name) continue;
    var perOz = numOrNull_(values[i][3]); // D
    var counts = countsFromRow_(values[i]);
    items.push({
      row: i + 2,
      name: name,
      tickets: numOrNull_(values[i][1]),
      perOz: perOz != null && perOz > 0 ? perOz : null,
      fullBin: positiveCount_(values[i][19]), // T
      frontCount: positiveCount_(values[i][8]), // I, how many in front
      pounds: counts.pounds,
      ounces: counts.ounces,
      weightPieces: counts.weightPieces,
      howManyInFront: counts.howManyInFront,
      front: counts.front,
      back: counts.back,
      breakRoom: counts.breakRoom,
      binPieces: counts.binPieces,
      binQuarters: counts.binQuarters,
      total: counts.total
    });
  }
  return items;
}

// Location columns on both stores: J Front, K Back, L Break Room.
// Headers come from row 1 so the phone can show the sheet's own names.
function readLocations_(sheet) {
  var headers = sheet.getRange(1, 10, 1, 3).getDisplayValues()[0];
  var fallback = ["Front", "Back", "Break Room"];
  var keys = ["front", "back", "breakRoom"];
  var columns = ["J", "K", "L"];
  var locations = [];
  for (var i = 0; i < 3; i++) {
    var label = String(headers[i] || "").replace(/^\s+|\s+$/g, "");
    locations.push({
      key: keys[i],
      column: columns[i],
      name: label || fallback[i]
    });
  }
  return locations;
}

// Blank count cells are 0. A formula cell is read as its current value.
function countCell_(value) {
  if (value === "" || value == null || typeof value === "boolean") return 0;
  var n = Number(value);
  return isFinite(n) ? n : 0;
}

function countsFromRow_(row) {
  var weightPieces = countCell_(row[7]); // H
  var howManyInFront = countCell_(row[8]); // I
  var front = countCell_(row[9]); // J
  var back = countCell_(row[10]); // K
  var breakRoom = countCell_(row[11]); // L
  var binPieces = countCell_(row[12]); // M
  var total = countCell_(row[13]); // N
  // Older tabs, or a blank Total cell, still add up the same way the sheet does:
  // weight pieces + how many in front + Front + Back + Break Room + bins.
  if (!total && (weightPieces || howManyInFront || front || back || breakRoom || binPieces)) {
    total = weightPieces + howManyInFront + front + back + breakRoom + binPieces;
  }
  return {
    pounds: countCell_(row[5]),
    ounces: countCell_(row[6]),
    weightPieces: weightPieces,
    howManyInFront: howManyInFront,
    front: front,
    back: back,
    breakRoom: breakRoom,
    binPieces: binPieces,
    binQuarters: countCell_(row[20]),
    total: total
  };
}

function readItemCounts_(sheet, row) {
  var values = sheet.getRange(row, 1, 1, 21).getValues()[0];
  return countsFromRow_(values);
}

function numOrNull_(value) {
  if (value === "" || value == null || typeof value === "boolean") return null;
  var n = Number(value);
  return isFinite(n) ? n : null;
}

// Blank, spaces, and 0 are not a saved front-of-bin or full-bin count.
function positiveCount_(value) {
  if (value == null || typeof value === "boolean") return null;
  if (typeof value === "string" && value.replace(/^\s+|\s+$/g, "") === "") return null;
  var n = Number(value);
  if (!isFinite(n) || n <= 0) return null;
  return n;
}

function collapsedName_(value) {
  return String(value || "").replace(/^\s+|\s+$/g, "").replace(/\s+/g, " ").toLowerCase();
}

// Quick Count Groups tab on the barcodes spreadsheet.
// Cassidy edits this tab to add a button. Missing tab is created with the
// five groups the app started with.
function readQuickGroups_() {
  var ss;
  try { ss = barcodesBook_(); } catch (err) { return []; }
  var sheet = ss.getSheetByName("Quick Count Groups");
  if (!sheet) sheet = createQuickGroups_(ss);
  if (!sheet || sheet.getLastRow() < 2) return [];
  var values = sheet.getRange(2, 1, sheet.getLastRow() - 1, 7).getValues();
  var order = [];
  var map = {};
  for (var i = 0; i < values.length; i++) {
    var label = String(values[i][0] || "").replace(/^\s+|\s+$/g, "");
    if (!label) continue;
    var key = label.toLowerCase();
    var style = /counter/i.test(String(values[i][1] || "")) ? "counter" : "circles";
    var store = String(values[i][4] || "Both").replace(/^\s+|\s+$/g, "").toUpperCase();
    if (store !== "WPR" && store !== "CPR") store = "Both";
    if (!map[key]) {
      map[key] = {
        id: slugGroup_(label),
        label: label,
        style: style,
        keywords: [],
        excludeWords: [],
        names: [],
        store: store,
        noun: "item",
        nouns: "items",
        side: "count"
      };
      order.push(map[key]);
    }
    appendWords_(map[key].keywords, splitWords_(values[i][2], ","));
    appendWords_(map[key].excludeWords, splitWords_(values[i][3], ","));
    appendWords_(map[key].names, splitNamePieces_(values[i][5]));
  }
  return order;
}

function createQuickGroups_(ss) {
  var sheet = ss.insertSheet("Quick Count Groups");
  var rows = [
    ["Group", "Style", "Match words", "Exclude words", "Store", "Also include", "Notes"],
    ["Legos", "Circles", "lego", "", "Both", "", "Style is Circles (tap 0, 1, 2, or 3+) or Counter (minus and plus). Match words and Exclude words are pieces of the product name, separated by commas. Store is WPR, CPR, or Both. Also include is extra pieces of a product name, separated by commas or semicolons."],
    ["Monopoly", "Circles", "monopoly", "", "Both", "", "Same circles as Legos."],
    ["Squishmallows", "Counter", "squishmallow", "", "Both", "", "Minus and plus. The number starts at 0, or at how many are already counted in this section. Minus stops at 0."],
    ["Melissa & Doug Animals", "Circles", "melissa, m&d, m & d", "dress-up shoes, rug", "Both", "", "Circles. The shoes and the rug are left out because they are not animals."],
    ["Plush", "Counter", "plush", "squishmallow, melissa, m&d, m & d", "Both", "", "Minus and plus. Squishmallows and Melissa & Doug are left out so an item is only on one list."]
  ];
  sheet.getRange(1, 1, rows.length, 7).setValues(rows);
  sheet.setFrozenRows(1);
  sheet.getRange(1, 1, 1, 7).setFontWeight("bold");
  sheet.setColumnWidth(1, 220);
  sheet.setColumnWidth(2, 110);
  sheet.setColumnWidth(3, 240);
  sheet.setColumnWidth(4, 280);
  sheet.setColumnWidth(5, 90);
  sheet.setColumnWidth(6, 220);
  sheet.setColumnWidth(7, 420);
  sheet.getRange(1, 2).setNote("Type Circles or Counter. Circles are 0, 1, 2, and 3+. Counter is a minus button, the number, and a plus button.");
  return sheet;
}

// Also include accepts commas or semicolons. Each piece is matched inside the
// product name, so "life" matches "Game of Life".
function splitNamePieces_(value) {
  return splitWords_(String(value || "").replace(/;/g, ","), ",");
}

function findGroupRow_(sheet, label) {
  var want = String(label || "").replace(/^\s+|\s+$/g, "").toLowerCase();
  if (!want || sheet.getLastRow() < 2) return 0;
  var values = sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getValues();
  for (var i = 0; i < values.length; i++) {
    if (String(values[i][0] || "").replace(/^\s+|\s+$/g, "").toLowerCase() === want) return i + 2;
  }
  return 0;
}

function joinPieces_(value) {
  var parts = splitNamePieces_(Array.isArray(value) ? value.join(",") : value);
  return parts.join(", ");
}

function saveQuickGroup_(body) {
  var group = body.group || {};
  var ss = barcodesBook_();
  var sheet = ss.getSheetByName("Quick Count Groups");
  if (!sheet) sheet = createQuickGroups_(ss);
  var label = String(group.label || "").replace(/^\s+|\s+$/g, "");
  var previous = String(group.previousLabel || label).replace(/^\s+|\s+$/g, "");
  if (group.remove) {
    if (!previous) return { ok: false, error: "need-name", message: "That group has no name." };
    var drop = findGroupRow_(sheet, previous);
    if (drop) sheet.deleteRow(drop);
    return { ok: true, quickGroups: readQuickGroups_() };
  }
  if (!label) return { ok: false, error: "need-name", message: "Type a group name." };
  var style = /circle/i.test(String(group.style || "")) ? "Circles" : "Counter";
  var store = String(group.store || "Both").replace(/^\s+|\s+$/g, "").toUpperCase();
  if (store !== "WPR" && store !== "CPR") store = "Both";
  var existing = findGroupRow_(sheet, previous) || findGroupRow_(sheet, label);
  var notes = group.notes == null && existing ? sheet.getRange(existing, 7).getValue() : (group.notes || "");
  var row = [[
    label,
    style,
    joinPieces_(group.keywords),
    joinPieces_(group.excludeWords),
    store,
    joinPieces_(group.names),
    notes
  ]];
  if (existing) sheet.getRange(existing, 1, 1, 7).setValues(row);
  else sheet.appendRow(row[0]);
  return { ok: true, quickGroups: readQuickGroups_() };
}

function splitWords_(value, separator) {
  var text = String(value || "");
  var parts = text.split(separator);
  var out = [];
  for (var i = 0; i < parts.length; i++) {
    var word = parts[i].replace(/^\s+|\s+$/g, "");
    if (word) out.push(word);
  }
  return out;
}

function appendWords_(dest, words) {
  for (var i = 0; i < words.length; i++) {
    var found = false;
    for (var j = 0; j < dest.length; j++) {
      if (dest[j].toLowerCase() === words[i].toLowerCase()) { found = true; break; }
    }
    if (!found) dest.push(words[i]);
  }
}

function slugGroup_(label) {
  var slug = String(label || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return slug || "group";
}

// Bin Items tab on the barcodes spreadsheet. Missing tab means no bins.
function readBinItems_() {
  var ss;
  try {
    ss = SpreadsheetApp.openById(BARCODES_ID);
  } catch (err) {
    return [];
  }
  var sheet = ss.getSheetByName("Bin Items");
  if (!sheet || sheet.getLastRow() < 2) return [];
  var values = sheet.getRange(2, 1, sheet.getLastRow() - 1, 5).getValues();
  var rows = [];
  for (var i = 0; i < values.length; i++) {
    var wpr = String(values[i][1] || "").replace(/^\s+|\s+$/g, "");
    var cpr = String(values[i][2] || "").replace(/^\s+|\s+$/g, "");
    if (!wpr && !cpr) continue;
    rows.push({
      short: String(values[i][0] || "").replace(/^\s+|\s+$/g, ""),
      WPR: wpr,
      CPR: cpr,
      doubleBin: isDoubleBin_(values[i][3]),
      notes: String(values[i][4] || "").replace(/^\s+|\s+$/g, "")
    });
  }
  return rows;
}

function isDoubleBin_(value) {
  if (value === true) return true;
  var text = String(value == null ? "" : value).replace(/^\s+|\s+$/g, "").toLowerCase();
  return text === "yes" || text === "true" || text === "y";
}

// Write a whole number into T (full bin) or I (front of the bin).
// A blank cell or a plain number can be set. Any formula is left alone.
function saveMeasure_(body, col) {
  var store = body.store === "CPR" ? "CPR" : "WPR";
  var pieces = Number(body.pieces);
  if (!isFinite(pieces) || pieces <= 0 || Math.round(pieces) !== pieces) {
    return { ok: false, error: "bad-measure", message: "Enter a whole number of pieces." };
  }
  var now = storeNow_();
  var ss = openInventory_(now.year);
  var sheet = ensureMonth_(ss, store);
  var ensured = ensureMonthItem_(sheet, store, body);
  var row = ensured.row;
  if (!row) {
    return {
      ok: false,
      error: "not-on-sheet",
      message: String(body.item || "That item") + " is not on " + sheet.getName() + "."
    };
  }
  var cell = sheet.getRange(row, col);
  if (cell.getFormula()) {
    return { ok: true, skipped: "formula", tab: sheet.getName() };
  }
  cell.setValue(pieces);
  return { ok: true, pieces: pieces, tab: sheet.getName() };
}

// Pack sizes live on a Pack Sizes tab in the barcodes spreadsheet.
// Store, Item, Size, and Unit are the original single size.
// Inner used to be called bag, and case used to be called box.
// Pieces per inner and Pieces per case hold both sizes. The old headers
// Pieces per bag and Pieces per box are read the same way, then renamed.
// A row that only has Size and Unit still counts as that one size.
// A missing tab is created on the first save. Reading a missing tab returns
// nothing and does not fail.
function packWhole_(value) {
  if (value === "" || value == null) return null;
  var n = Number(value);
  if (!isFinite(n) || n <= 0 || Math.round(n) !== n) return null;
  return n;
}

function isInnerUnit_(unit) {
  var text = String(unit || "").replace(/^\s+|\s+$/g, "").toLowerCase();
  return text === "bag" || text === "inner";
}

function packHeaderKind_(text) {
  var header = String(text || "").replace(/^\s+|\s+$/g, "").toLowerCase();
  if (!header) return "";
  if (header.indexOf("inner") !== -1 || header.indexOf("bag") !== -1) return "inner";
  if (header.indexOf("case") !== -1 || header.indexOf("box") !== -1) return "case";
  return "";
}

function packSizeColumns_(sheet) {
  var lastCol = Math.max(sheet.getLastColumn(), 6);
  var headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  var innerCol = 0;
  var caseCol = 0;
  for (var c = 4; c < headers.length; c++) {
    var kind = packHeaderKind_(headers[c]);
    if (kind === "inner" && !innerCol) innerCol = c + 1;
    if (kind === "case" && !caseCol) caseCol = c + 1;
  }
  if (!innerCol) innerCol = 5;
  if (!caseCol) caseCol = 6;
  if (innerCol === caseCol) caseCol = innerCol === 6 ? 5 : 6;
  return { innerCol: innerCol, caseCol: caseCol };
}

function migratePackLabels_(sheet) {
  var cols = packSizeColumns_(sheet);
  if (String(sheet.getRange(1, cols.innerCol).getValue() || "") !== "Pieces per inner") {
    sheet.getRange(1, cols.innerCol).setValue("Pieces per inner");
  }
  if (String(sheet.getRange(1, cols.caseCol).getValue() || "") !== "Pieces per case") {
    sheet.getRange(1, cols.caseCol).setValue("Pieces per case");
  }
  var last = sheet.getLastRow();
  if (last >= 2) {
    var units = sheet.getRange(2, 4, last - 1, 1).getValues();
    var changed = false;
    for (var i = 0; i < units.length; i++) {
      var raw = String(units[i][0] || "").replace(/^\s+|\s+$/g, "").toLowerCase();
      if (raw === "bag") {
        units[i][0] = "inner";
        changed = true;
      } else if (raw === "box") {
        units[i][0] = "case";
        changed = true;
      }
    }
    if (changed) sheet.getRange(2, 4, last - 1, 1).setValues(units);
  }
  return cols;
}

function ensurePackSheet_(ss) {
  var sheet = ss.getSheetByName("Pack Sizes");
  if (!sheet) {
    sheet = ss.insertSheet("Pack Sizes");
    sheet.getRange(1, 1, 1, 6).setValues([[
      "Store", "Item", "Size", "Unit", "Pieces per inner", "Pieces per case"
    ]]);
    sheet.setFrozenRows(1);
    return sheet;
  }
  var width = sheet.getLastColumn();
  if (width < 4) {
    sheet.getRange(1, 1, 1, 4).setValues([["Store", "Item", "Size", "Unit"]]);
  }
  migratePackLabels_(sheet);
  return sheet;
}

function readPackSizes_() {
  var ss;
  try {
    ss = SpreadsheetApp.openById(BARCODES_ID);
  } catch (err) {
    return [];
  }
  var sheet = ss.getSheetByName("Pack Sizes");
  if (!sheet || sheet.getLastRow() < 2) return [];
  var cols;
  try {
    cols = migratePackLabels_(sheet);
  } catch (err) {
    cols = packSizeColumns_(sheet);
  }
  var width = Math.max(sheet.getLastColumn(), cols.innerCol, cols.caseCol, 4);
  var values = sheet.getRange(2, 1, sheet.getLastRow() - 1, width).getValues();
  var rows = [];
  for (var i = 0; i < values.length; i++) {
    var store = String(values[i][0] || "").replace(/^\s+|\s+$/g, "").toUpperCase();
    var item = String(values[i][1] || "").replace(/^\s+|\s+$/g, "");
    if ((store !== "WPR" && store !== "CPR") || !item) continue;
    var bag = packWhole_(values[i][cols.innerCol - 1]);
    var box = packWhole_(values[i][cols.caseCol - 1]);
    var size = packWhole_(values[i][2]);
    var unit = isInnerUnit_(values[i][3]) ? "inner" : "case";
    // The inner and case columns are the pair. A row that never filled them
    // still has the old single Size and Unit, and the phone may already know
    // the other size. Leave those keys off the reply so that other size stays.
    if (bag == null && box == null) {
      if (!size) continue;
      rows.push({ store: store, item: item, size: size, unit: unit });
      continue;
    }
    rows.push({
      store: store,
      item: item,
      size: box || bag,
      unit: box ? "case" : "inner",
      bag: bag,
      box: box,
      inner: bag,
      case: box
    });
  }
  return rows;
}

function findPackRow_(sheet, store, name) {
  var last = sheet.getLastRow();
  if (last < 2) return 0;
  var values = sheet.getRange(2, 1, last - 1, 2).getDisplayValues();
  var wanted = collapsedName_(name);
  for (var i = 0; i < values.length; i++) {
    var rowStore = String(values[i][0] || "").replace(/^\s+|\s+$/g, "").toUpperCase();
    var rowItem = collapsedName_(values[i][1]);
    if (rowStore === store && rowItem === wanted) return i + 2;
  }
  return 0;
}

// Inner and case sizes live on the Barcodes tab so WPR and CPR share them.
// Headers are found by name and created after the existing columns. Columns
// A–H are never overwritten. Pack Sizes remains the fallback for an item
// that has no barcode row yet.
function barcodePackColumns_(sheet) {
  var lastCol = Math.max(sheet.getLastColumn(), 8);
  var headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  var innerCol = 0;
  var caseCol = 0;
  for (var c = 0; c < headers.length; c++) {
    var kind = packHeaderKind_(headers[c]);
    if (kind === "inner" && !innerCol) innerCol = c + 1;
    if (kind === "case" && !caseCol) caseCol = c + 1;
  }
  return { innerCol: innerCol, caseCol: caseCol };
}

function ensureBarcodePackColumns_(sheet) {
  var cols = barcodePackColumns_(sheet);
  var next = Math.max(sheet.getLastColumn(), 8) + 1;
  if (!cols.innerCol) {
    cols.innerCol = next;
    sheet.getRange(1, cols.innerCol).setValue("Pieces per inner");
    next++;
  } else if (String(sheet.getRange(1, cols.innerCol).getValue() || "") !== "Pieces per inner") {
    sheet.getRange(1, cols.innerCol).setValue("Pieces per inner");
  }
  if (!cols.caseCol) {
    cols.caseCol = next;
    sheet.getRange(1, cols.caseCol).setValue("Pieces per case");
  } else if (String(sheet.getRange(1, cols.caseCol).getValue() || "") !== "Pieces per case") {
    sheet.getRange(1, cols.caseCol).setValue("Pieces per case");
  }
  return cols;
}

function packFromBarcodeRow_(values, cols) {
  if (!cols || !cols.innerCol || !cols.caseCol) return { inner: null, case: null };
  return {
    inner: packWhole_(values[cols.innerCol - 1]),
    case: packWhole_(values[cols.caseCol - 1])
  };
}

function barcodeRowHasPack_(pack) {
  return !!(pack && (pack.inner || pack.case));
}

function addAlias_(aliases, name) {
  var trimmed = String(name || "").replace(/^\s+|\s+$/g, "");
  if (!trimmed) return;
  var key = collapsedName_(trimmed);
  for (var i = 0; i < aliases.length; i++) {
    if (collapsedName_(aliases[i]) === key) return;
  }
  aliases.push(trimmed);
}

function aliasMatch_(aliases, name) {
  var wanted = collapsedName_(name);
  if (!wanted) return false;
  for (var i = 0; i < aliases.length; i++) {
    if (collapsedName_(aliases[i]) === wanted) return true;
  }
  return false;
}

// Match by barcode when the phone sent one, and by either store's item name.
// Extra barcode rows for the same product stay in the set so a save keeps
// every matching row in sync.
function findBarcodePackRows_(sheet, name, code) {
  var last = sheet.getLastRow();
  if (last < 2) return { rows: [], aliases: [] };
  var width = Math.max(sheet.getLastColumn(), 3);
  var values = sheet.getRange(2, 1, last - 1, width).getDisplayValues();
  var wantedCode = code ? normalizeCode_(String(code).replace(/[\s-]/g, "")) : "";
  var aliases = [];
  addAlias_(aliases, name);
  var seed = [];
  for (var i = 0; i < values.length; i++) {
    var rowCode = String(values[i][0] || "").replace(/[\s-]/g, "");
    var wpr = String(values[i][1] || "").replace(/^\s+|\s+$/g, "");
    var cpr = String(values[i][2] || "").replace(/^\s+|\s+$/g, "");
    var codeHit = wantedCode && rowCode && normalizeCode_(rowCode) === wantedCode;
    var nameHit = aliasMatch_(aliases, wpr) || aliasMatch_(aliases, cpr);
    if (!codeHit && !nameHit) continue;
    seed.push(i);
    addAlias_(aliases, wpr);
    addAlias_(aliases, cpr);
  }
  var rows = [];
  var seen = {};
  for (var s = 0; s < seed.length; s++) seen[seed[s]] = true;
  var grew = true;
  while (grew) {
    grew = false;
    for (var r = 0; r < values.length; r++) {
      if (seen[r]) continue;
      var rowWpr = String(values[r][1] || "").replace(/^\s+|\s+$/g, "");
      var rowCpr = String(values[r][2] || "").replace(/^\s+|\s+$/g, "");
      if (!aliasMatch_(aliases, rowWpr) && !aliasMatch_(aliases, rowCpr)) continue;
      seen[r] = true;
      grew = true;
      addAlias_(aliases, rowWpr);
      addAlias_(aliases, rowCpr);
    }
  }
  for (var key in seen) {
    if (Object.prototype.hasOwnProperty.call(seen, key)) rows.push(Number(key) + 2);
  }
  rows.sort(function (a, b) { return a - b; });
  return { rows: rows, aliases: aliases };
}

function readBarcodePack_(sheet, row, cols) {
  var inner = cols.innerCol ? sheet.getRange(row, cols.innerCol).getValue() : "";
  var box = cols.caseCol ? sheet.getRange(row, cols.caseCol).getValue() : "";
  return { inner: packWhole_(inner), case: packWhole_(box) };
}

function writeBarcodePackRow_(sheet, row, cols, inner, box) {
  sheet.getRange(row, cols.innerCol).setValue(inner || "");
  sheet.getRange(row, cols.caseCol).setValue(box || "");
}

function findPackRowsAnyStore_(sheet, aliases) {
  var last = sheet.getLastRow();
  var rows = [];
  if (last < 2) return rows;
  var values = sheet.getRange(2, 1, last - 1, 2).getDisplayValues();
  for (var i = 0; i < values.length; i++) {
    if (aliasMatch_(aliases, values[i][1])) rows.push(i + 2);
  }
  return rows;
}

function packFromPackSizeRows_(rows, aliases) {
  var inner = null;
  var box = null;
  var complete = null;
  for (var i = 0; i < rows.length; i++) {
    if (!aliasMatch_(aliases, rows[i].item)) continue;
    var recInner = packWhole_(rows[i].inner != null ? rows[i].inner : rows[i].bag);
    var recCase = packWhole_(rows[i].case != null ? rows[i].case : rows[i].box);
    if (recInner == null && recCase == null) {
      var size = packWhole_(rows[i].size);
      if (!size) continue;
      if (isInnerUnit_(rows[i].unit)) recInner = size;
      else recCase = size;
    }
    if (recInner && recCase && !complete) complete = { inner: recInner, case: recCase };
    if (inner == null && recInner) inner = recInner;
    if (box == null && recCase) box = recCase;
  }
  if (complete) return complete;
  if (inner || box) return { inner: inner, case: box };
  return null;
}

function packFromPackSizeSheet_(aliases) {
  return packFromPackSizeRows_(readPackSizes_(), aliases);
}

function writePackSizeRows_(ss, store, name, aliases, inner, box, clear, appendIfMissing) {
  var sheet = ss.getSheetByName("Pack Sizes");
  if (!sheet && (clear || !appendIfMissing)) return 0;
  if (!sheet) sheet = ensurePackSheet_(ss);
  else migratePackLabels_(sheet);
  var cols = packSizeColumns_(sheet);
  var found = findPackRowsAnyStore_(sheet, aliases);
  if (clear) {
    for (var i = 0; i < found.length; i++) {
      sheet.getRange(found[i], 3, 1, 2).setValues([["", ""]]);
      sheet.getRange(found[i], cols.innerCol).setValue("");
      sheet.getRange(found[i], cols.caseCol).setValue("");
    }
    return found.length;
  }
  var size = box || inner;
  var unit = box ? "case" : "inner";
  if (!found.length) {
    if (!appendIfMissing) return 0;
    var dest = Math.max(sheet.getLastRow(), 1) + 1;
    sheet.getRange(dest, 1, 1, 4).setValues([[store, name, size, unit]]);
    sheet.getRange(dest, cols.innerCol).setValue(inner || "");
    sheet.getRange(dest, cols.caseCol).setValue(box || "");
    return dest;
  }
  for (var r = 0; r < found.length; r++) {
    var rowStore = String(sheet.getRange(found[r], 1).getDisplayValue() || "").replace(/^\s+|\s+$/g, "").toUpperCase();
    var rowItem = String(sheet.getRange(found[r], 2).getDisplayValue() || "").replace(/^\s+|\s+$/g, "") || name;
    if (rowStore !== "WPR" && rowStore !== "CPR") rowStore = store;
    sheet.getRange(found[r], 1, 1, 4).setValues([[rowStore, rowItem, size, unit]]);
    sheet.getRange(found[r], cols.innerCol).setValue(inner || "");
    sheet.getRange(found[r], cols.caseCol).setValue(box || "");
  }
  return found[0];
}

function parsePackSave_(body) {
  if (body.clear) return { clear: true, inner: null, case: null };
  var sentBag = body.bag != null || body.inner != null;
  var sentBox = body.box != null || body.case != null;
  var bag = sentBag ? packWhole_(body.inner != null && body.inner !== "" ? body.inner : body.bag) : null;
  var box = sentBox ? packWhole_(body.case != null && body.case !== "" ? body.case : body.box) : null;
  if (!sentBag && !sentBox) {
    var legacy = packWhole_(body.size);
    if (!legacy) return { error: true };
    if (isInnerUnit_(body.unit)) {
      bag = legacy;
      sentBag = true;
    } else {
      box = legacy;
      sentBox = true;
    }
  }
  return { clear: false, sentBag: sentBag, sentBox: sentBox, inner: bag, case: box };
}

function mergedPackWrite_(parsed, existingInner, existingCase) {
  var inner = parsed.sentBag ? parsed.inner : existingInner;
  var box = parsed.sentBox ? parsed.case : existingCase;
  return { inner: packWhole_(inner), case: packWhole_(box) };
}

function savePackSize_(body) {
  var store = body.store === "CPR" ? "CPR" : body.store === "WPR" ? "WPR" : "";
  var name = String(body.item || "").replace(/^\s+|\s+$/g, "");
  if (!store || !name) {
    return { ok: false, error: "bad-pack", message: "Enter how many pieces are in one inner or case." };
  }
  var parsed = parsePackSave_(body);
  if (parsed.error) {
    return { ok: false, error: "bad-pack", message: "Enter how many pieces are in one inner or case." };
  }
  var ss = SpreadsheetApp.openById(BARCODES_ID);
  var barcodeSheet = ss.getSheetByName("Barcodes");
  var matched = barcodeSheet ? findBarcodePackRows_(barcodeSheet, name, body.code) : { rows: [], aliases: [name] };
  if (!matched.aliases.length) matched.aliases = [name];
  if (barcodeSheet && matched.rows.length) {
    var cols = ensureBarcodePackColumns_(barcodeSheet);
    if (parsed.clear) {
      for (var c = 0; c < matched.rows.length; c++) writeBarcodePackRow_(barcodeSheet, matched.rows[c], cols, "", "");
      writePackSizeRows_(ss, store, name, matched.aliases, null, null, true, false);
      return { ok: true, cleared: true, rows: matched.rows, tab: "Barcodes" };
    }
    var existing = readBarcodePack_(barcodeSheet, matched.rows[0], cols);
    if (!barcodeRowHasPack_(existing)) {
      var fallback = packFromPackSizeSheet_(matched.aliases);
      if (fallback) existing = fallback;
    }
    var next = mergedPackWrite_(parsed, existing.inner, existing.case);
    if (!next.inner && !next.case) {
      return { ok: false, error: "bad-pack", message: "Enter how many pieces are in one inner or case." };
    }
    for (var w = 0; w < matched.rows.length; w++) {
      writeBarcodePackRow_(barcodeSheet, matched.rows[w], cols, next.inner, next.case);
    }
    writePackSizeRows_(ss, store, name, matched.aliases, next.inner, next.case, false, false);
    return {
      ok: true,
      row: matched.rows[0],
      rows: matched.rows,
      tab: "Barcodes",
      bag: next.inner,
      box: next.case,
      inner: next.inner,
      case: next.case
    };
  }
  if (parsed.clear) {
    writePackSizeRows_(ss, store, name, matched.aliases, null, null, true, false);
    return { ok: true, cleared: true, tab: "Pack Sizes" };
  }
  var packSheet = ensurePackSheet_(ss);
  var packCols = packSizeColumns_(packSheet);
  var packRows = findPackRowsAnyStore_(packSheet, matched.aliases);
  var existingInner = packRows.length ? packWhole_(packSheet.getRange(packRows[0], packCols.innerCol).getValue()) : null;
  var existingCase = packRows.length ? packWhole_(packSheet.getRange(packRows[0], packCols.caseCol).getValue()) : null;
  if (!existingInner && !existingCase && packRows.length) {
    var legacySize = packWhole_(packSheet.getRange(packRows[0], 3).getValue());
    if (legacySize) {
      if (isInnerUnit_(packSheet.getRange(packRows[0], 4).getValue())) existingInner = legacySize;
      else existingCase = legacySize;
    }
  }
  var written = mergedPackWrite_(parsed, existingInner, existingCase);
  if (!written.inner && !written.case) {
    return { ok: false, error: "bad-pack", message: "Enter how many pieces are in one inner or case." };
  }
  var dest = writePackSizeRows_(ss, store, name, matched.aliases, written.inner, written.case, false, true);
  return {
    ok: true,
    row: dest,
    tab: "Pack Sizes",
    bag: written.inner,
    box: written.case,
    inner: written.inner,
    case: written.case
  };
}

// Copy Pack Sizes onto Barcodes rows that do not have inner or case yet, so
// the shared sizes are visible on the Barcodes tab after this version is live.
function syncBarcodePacksFromPackSizes_() {
  var ss;
  try {
    ss = barcodesBook_();
  } catch (err) {
    return;
  }
  var sheet = ss.getSheetByName("Barcodes");
  if (!sheet || sheet.getLastRow() < 2) return;
  var cols;
  try {
    cols = ensureBarcodePackColumns_(sheet);
  } catch (err) {
    return;
  }
  var last = sheet.getLastRow();
  var width = Math.max(sheet.getLastColumn(), cols.innerCol, cols.caseCol, 3);
  var values = sheet.getRange(2, 1, last - 1, width).getValues();
  var packRows = readPackSizes_();
  for (var i = 0; i < values.length; i++) {
    var pack = packFromBarcodeRow_(values[i], cols);
    if (barcodeRowHasPack_(pack)) continue;
    var aliases = [];
    addAlias_(aliases, values[i][1]);
    addAlias_(aliases, values[i][2]);
    if (!aliases.length) continue;
    var fallback = packFromPackSizeRows_(packRows, aliases);
    if (!fallback) continue;
    writeBarcodePackRow_(sheet, i + 2, cols, fallback.inner, fallback.case);
  }
}

function copyPacksOntoBarcodeRow_(sheet, row, name) {
  if (!sheet || !row) return;
  var cols;
  try {
    cols = ensureBarcodePackColumns_(sheet);
  } catch (err) {
    return;
  }
  var existing = readBarcodePack_(sheet, row, cols);
  if (barcodeRowHasPack_(existing)) return;
  var matched = findBarcodePackRows_(sheet, name, sheet.getRange(row, 1).getDisplayValue());
  for (var i = 0; i < matched.rows.length; i++) {
    if (matched.rows[i] === row) continue;
    var sibling = readBarcodePack_(sheet, matched.rows[i], cols);
    if (!barcodeRowHasPack_(sibling)) continue;
    writeBarcodePackRow_(sheet, row, cols, sibling.inner, sibling.case);
    return;
  }
  var fallback = packFromPackSizeSheet_(matched.aliases.length ? matched.aliases : [name]);
  if (fallback) writeBarcodePackRow_(sheet, row, cols, fallback.inner, fallback.case);
}

// Fill this store's blank name on a Bin Items or Back Containers row.
// The other store's name is left as it is. A different name already in this
// store's column is left as it is.
function copyStoreName_(body) {
  var store = body.store === "CPR" ? "CPR" : body.store === "WPR" ? "WPR" : "";
  var fromStore = body.fromStore === "CPR" ? "CPR" : body.fromStore === "WPR" ? "WPR" : "";
  var fromName = String(body.fromName || "").replace(/^\s+|\s+$/g, "");
  var name = String(body.name || "").replace(/^\s+|\s+$/g, "");
  var kind = body.kind === "back" ? "back" : body.kind === "bin" ? "bin" : "";
  if (!store || !fromStore || store === fromStore || !fromName || !name || !kind) {
    return { ok: false, error: "bad-copy", message: "Missing the store or the item name." };
  }
  var ss = SpreadsheetApp.openById(BARCODES_ID);
  var sheet = ss.getSheetByName(kind === "back" ? "Back Containers" : "Bin Items");
  if (!sheet || sheet.getLastRow() < 2) return { ok: true, updated: 0 };
  var nameCol = store === "CPR" ? 3 : 2;
  var fromCol = fromStore === "CPR" ? 3 : 2;
  var values = sheet.getRange(2, 1, sheet.getLastRow() - 1, 3).getDisplayValues();
  var wanted = collapsedName_(fromName);
  var updated = 0;
  for (var i = 0; i < values.length; i++) {
    var source = String(values[i][fromCol - 1] || "").replace(/^\s+|\s+$/g, "");
    if (!source || collapsedName_(source) !== wanted) continue;
    var current = String(values[i][nameCol - 1] || "").replace(/^\s+|\s+$/g, "");
    if (current && collapsedName_(current) !== collapsedName_(name)) continue;
    if (current === name) continue;
    sheet.getRange(i + 2, nameCol).setValue(name);
    updated++;
  }
  return { ok: true, updated: updated };
}

function barcodesBook_() {
  return SpreadsheetApp.openById(BARCODES_ID);
}

function readContainers_() {
  var ss;
  try { ss = barcodesBook_(); } catch (err) { return []; }
  var sheet = ss.getSheetByName("Containers");
  if (!sheet || sheet.getLastRow() < 2) return [];
  var values = sheet.getRange(2, 1, sheet.getLastRow() - 1, 4).getValues();
  var rows = [];
  for (var i = 0; i < values.length; i++) {
    var name = String(values[i][0] || "").replace(/^\s+|\s+$/g, "");
    if (!name) continue;
    rows.push({
      name: name,
      lb: Number(values[i][1]) || 0,
      oz: Number(values[i][2]) || 0,
      notes: String(values[i][3] || "").replace(/^\s+|\s+$/g, "")
    });
  }
  return rows;
}

function ensureContainersSheet_(ss) {
  var sheet = ss.getSheetByName("Containers");
  if (sheet) return sheet;
  sheet = ss.insertSheet("Containers");
  sheet.getRange(1, 1, 1, 4).setValues([["Container", "Empty weight lb", "Empty weight oz", "Notes"]]);
  sheet.setFrozenRows(1);
  return sheet;
}

function saveContainer_(body) {
  var name = String(body.name || "").replace(/^\s+|\s+$/g, "");
  var lb = Number(body.lb) || 0;
  var oz = Number(body.oz) || 0;
  if (!name || lb < 0 || oz < 0) {
    return { ok: false, error: "bad-container", message: "Name the container and its empty weight." };
  }
  var ss = barcodesBook_();
  var sheet = ensureContainersSheet_(ss);
  var last = sheet.getLastRow();
  var found = 0;
  if (last >= 2) {
    var names = sheet.getRange(2, 1, last - 1, 1).getDisplayValues();
    var wanted = name.toLowerCase();
    for (var i = 0; i < names.length; i++) {
      if (String(names[i][0] || "").replace(/^\s+|\s+$/g, "").toLowerCase() === wanted) {
        found = i + 2;
        break;
      }
    }
  }
  var dest = found || Math.max(last, 1) + 1;
  sheet.getRange(dest, 1, 1, 4).setValues([[name, lb, oz, String(body.notes || "")]]);
  return { ok: true, row: dest, name: name, lb: lb, oz: oz };
}

function readBackContainers_() {
  var ss;
  try { ss = barcodesBook_(); } catch (err) { return []; }
  var sheet = ss.getSheetByName("Back Containers");
  if (!sheet || sheet.getLastRow() < 2) return [];
  var values = sheet.getRange(2, 1, sheet.getLastRow() - 1, 6).getValues();
  var rows = [];
  for (var i = 0; i < values.length; i++) {
    var wpr = String(values[i][1] || "").replace(/^\s+|\s+$/g, "");
    var cpr = String(values[i][2] || "").replace(/^\s+|\s+$/g, "");
    var container = String(values[i][3] || "").replace(/^\s+|\s+$/g, "");
    if ((!wpr && !cpr) || !container) continue;
    var full = Number(values[i][4]);
    rows.push({
      item: String(values[i][0] || "").replace(/^\s+|\s+$/g, ""),
      WPR: wpr,
      CPR: cpr,
      container: container,
      fullCount: isFinite(full) && full > 0 ? full : null,
      notes: String(values[i][5] || "").replace(/^\s+|\s+$/g, "")
    });
  }
  return rows;
}

function ensureBackSheet_(ss) {
  var sheet = ss.getSheetByName("Back Containers");
  if (sheet) return sheet;
  sheet = ss.insertSheet("Back Containers");
  sheet.getRange(1, 1, 1, 6).setValues([["Item", "WPR item name", "CPR item name", "Container", "Full count (pieces)", "Notes"]]);
  sheet.setFrozenRows(1);
  return sheet;
}

function saveBackFull_(body) {
  var store = body.store === "CPR" ? "CPR" : body.store === "WPR" ? "WPR" : "";
  var name = String(body.item || "").replace(/^\s+|\s+$/g, "");
  var container = String(body.container || "").replace(/^\s+|\s+$/g, "");
  var pieces = Number(body.pieces);
  if (!store || !name || !container || !isFinite(pieces) || pieces <= 0 || Math.round(pieces) !== pieces) {
    return { ok: false, error: "bad-back", message: "Enter how many pieces fill one container." };
  }
  var ss = barcodesBook_();
  var sheet = ensureBackSheet_(ss);
  var last = sheet.getLastRow();
  if (last < 2) return { ok: false, error: "not-on-sheet", message: "That container is not on the Back Containers tab." };
  var values = sheet.getRange(2, 1, last - 1, 5).getValues();
  var formulas = sheet.getRange(2, 5, last - 1, 1).getFormulas();
  var wanted = name.toLowerCase();
  var box = container.toLowerCase();
  var found = -1;
  for (var i = 0; i < values.length; i++) {
    var label = String((store === "CPR" ? values[i][2] : values[i][1]) || "").replace(/^\s+|\s+$/g, "").toLowerCase();
    var named = String(values[i][3] || "").replace(/^\s+|\s+$/g, "").toLowerCase();
    if (label === wanted && named === box) { found = i; break; }
  }
  if (found < 0) return { ok: false, error: "not-on-sheet", message: "That container is not on the Back Containers tab." };
  if (formulas[found][0]) return { ok: true, skipped: "formula" };
  sheet.getRange(found + 2, 5).setValue(pieces);
  return { ok: true, pieces: pieces };
}

// Only the barcode cell this phone wrote. A newer edit on the sheet is left alone.
function undoBarcode_(body) {
  var store = body.store === "CPR" ? "CPR" : "WPR";
  var code = String(body.code || "").replace(/[\s-]/g, "");
  var name = String(body.name || "").replace(/^\s+|\s+$/g, "");
  var previous = body.previousName == null ? "" : String(body.previousName);
  var mode = body.mode === "appended" ? "appended" : "updated";
  if (!code || !name) return { ok: false, error: "bad-barcode", message: "Missing barcode." };
  var ss = barcodesBook_();
  var sheet = ss.getSheetByName("Barcodes");
  if (!sheet || sheet.getLastRow() < 2) return { ok: true, skipped: "missing" };
  var target = normalizeCode_(code);
  var codes = sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getDisplayValues();
  var found = 0;
  for (var i = 0; i < codes.length; i++) {
    var existing = String(codes[i][0] || "").replace(/[\s-]/g, "");
    if (existing && normalizeCode_(existing) === target) { found = i + 2; break; }
  }
  if (!found) return { ok: true, skipped: "missing" };
  var nameCol = store === "CPR" ? 3 : 2;
  var current = String(sheet.getRange(found, nameCol).getDisplayValue() || "").replace(/^\s+|\s+$/g, "");
  if (current !== name) return { ok: true, skipped: "changed" };
  if (mode === "updated") {
    sheet.getRange(found, nameCol).setValue(previous);
    return { ok: true, mode: "restored", row: found };
  }
  var otherCol = store === "CPR" ? 2 : 3;
  var other = String(sheet.getRange(found, otherCol).getDisplayValue() || "").replace(/^\s+|\s+$/g, "");
  if (other) {
    sheet.getRange(found, nameCol).setValue("");
    return { ok: true, mode: "cleared", row: found };
  }
  sheet.deleteRow(found);
  return { ok: true, mode: "deleted", row: found };
}

function wholeTickets_(value) {
  if (value === "" || value == null || typeof value === "boolean") return null;
  var n = Number(String(value).replace(/,/g, "").replace(/^\s+|\s+$/g, ""));
  if (!isFinite(n) || n < 0 || Math.round(n) !== n) return null;
  return n;
}

function guruTickets_(store, itemName, code) {
  var ss;
  try {
    ss = SpreadsheetApp.openById(BARCODES_ID);
  } catch (err) {
    return null;
  }
  var sheet = ss.getSheetByName("Barcodes");
  if (!sheet || sheet.getLastRow() < 2) return null;
  var width = Math.max(sheet.getLastColumn(), 8);
  var values = sheet.getRange(2, 1, sheet.getLastRow() - 1, width).getValues();
  var wantedCode = code ? normalizeCode_(code) : "";
  var wantedName = collapsedName_(itemName);
  var ticketCol = store === "CPR" ? 7 : 6;
  var nameCol = store === "CPR" ? 2 : 1;
  var byName = null;
  for (var i = 0; i < values.length; i++) {
    var rowCode = String(values[i][0] || "").replace(/[\s-]/g, "");
    if (wantedCode && rowCode && normalizeCode_(rowCode) === wantedCode) {
      return wholeTickets_(values[i][ticketCol]);
    }
    if (!byName && wantedName && collapsedName_(values[i][nameCol]) === wantedName) {
      byName = wholeTickets_(values[i][ticketCol]);
    }
  }
  return byName;
}

function ticketsForNewRow_(body, store) {
  var fromBody = wholeTickets_(body && (body.tickets != null ? body.tickets : body.ticketValue));
  if (fromBody != null) return fromBody;
  return guruTickets_(store, body && (body.item || body.name), body && body.code);
}

function appendMonthItem_(sheet, name, tickets) {
  var dest = lastItemRow_(sheet) + 1;
  var template = templateRow_(sheet);
  sheet.getRange(dest, 1).setValue(name);
  if (tickets != null) sheet.getRange(dest, 2).setValue(tickets);
  copyTotalFormulas_(sheet, template, dest);
  return dest;
}

// Find the item on this month tab, or append it with the same formulas the
// add-product path copies. Ticket value comes from the phone, then Guru
// tickets on the Barcodes tab, otherwise column B stays blank.
function ensureMonthItem_(sheet, store, body) {
  var name = String((body && (body.item || body.name)) || "").replace(/^\s+|\s+$/g, "");
  var row = findItemRow_(sheet, name);
  if (row) {
    return {
      row: row,
      added: false,
      tickets: numOrNull_(sheet.getRange(row, 2).getValue())
    };
  }
  if (!name) return { row: 0, added: false, tickets: null };
  var tickets = ticketsForNewRow_(body || {}, store);
  row = appendMonthItem_(sheet, name, tickets);
  return { row: row, added: true, tickets: tickets };
}

function readBarcodes_() {
  var ss = SpreadsheetApp.openById(BARCODES_ID);
  var sheet = ss.getSheetByName("Barcodes");
  if (!sheet || sheet.getLastRow() < 2) return [];
  var cols = barcodePackColumns_(sheet);
  var width = Math.max(sheet.getLastColumn(), 8, cols.innerCol || 0, cols.caseCol || 0);
  var values = sheet.getRange(2, 1, sheet.getLastRow() - 1, width).getDisplayValues();
  var rows = [];
  for (var i = 0; i < values.length; i++) {
    var code = String(values[i][0] || "").replace(/^\s+|\s+$/g, "");
    if (!code) continue;
    var pack = packFromBarcodeRow_(values[i], cols);
    rows.push({
      code: code,
      WPR: String(values[i][1] || "").replace(/^\s+|\s+$/g, ""),
      CPR: String(values[i][2] || "").replace(/^\s+|\s+$/g, ""),
      addedBy: String(values[i][3] || "").replace(/^\s+|\s+$/g, ""),
      date: String(values[i][4] || "").replace(/^\s+|\s+$/g, ""),
      notes: String(values[i][5] || "").replace(/^\s+|\s+$/g, ""),
      WPRTickets: wholeTickets_(values[i][6]),
      CPRTickets: wholeTickets_(values[i][7]),
      inner: pack.inner,
      case: pack.case,
      bag: pack.inner,
      box: pack.case
    });
  }
  return rows;
}

function findItemRow_(sheet, name) {
  var wanted = String(name || "").replace(/^\s+|\s+$/g, "");
  if (!wanted) return 0;
  var last = sheet.getLastRow();
  if (last < 2) return 0;
  var names = sheet.getRange(2, 1, last - 1, 1).getDisplayValues();
  var fuzzy = 0;
  for (var i = 0; i < names.length; i++) {
    var value = String(names[i][0] || "").replace(/^\s+|\s+$/g, "");
    if (!value) continue;
    if (value === wanted) return i + 2;
    if (!fuzzy && collapsedName_(value) === collapsedName_(wanted)) fuzzy = i + 2;
  }
  return fuzzy;
}

function jobIdOf_(body) {
  return String((body && (body.jobId || body.id)) || "").replace(/^\s+|\s+$/g, "");
}

function readAppliedJobs_() {
  var raw = PropertiesService.getScriptProperties().getProperty(APPLIED_JOBS_KEY) || "[]";
  try {
    var parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    return [];
  }
}

function jobAlreadyApplied_(jobId) {
  if (!jobId) return false;
  try {
    if (CacheService.getScriptCache().get("fzjob:" + jobId)) return true;
  } catch (err) {
    // Cache is optional. The properties ring buffer still remembers the job.
  }
  var jobs = readAppliedJobs_();
  for (var i = 0; i < jobs.length; i++) {
    if (jobs[i] === jobId) return true;
  }
  return false;
}

function rememberJob_(jobId) {
  if (!jobId) return;
  try {
    CacheService.getScriptCache().put("fzjob:" + jobId, "1", 21600);
  } catch (err) {
    // Ignore a cache write failure. Properties still keep the id.
  }
  var jobs = readAppliedJobs_().filter(function (id) { return id !== jobId; });
  jobs.push(jobId);
  if (jobs.length > APPLIED_JOBS_MAX) jobs = jobs.slice(jobs.length - APPLIED_JOBS_MAX);
  PropertiesService.getScriptProperties().setProperty(APPLIED_JOBS_KEY, JSON.stringify(jobs));
}

function deltaIsNegative_(delta) {
  delta = delta || {};
  return (Number(delta.pieces) || 0) < 0
    || (Number(delta.ounces) || 0) < 0
    || (Number(delta.quarters) || 0) < 0;
}

function tabIsEarlier_(tabName, currentSheet) {
  var given = parseTab_(tabName);
  var current = parseTab_(currentSheet && currentSheet.getName());
  if (!given || !current) return false;
  return given.year * 12 + given.month < current.year * 12 + current.month;
}

function applyCount_(body) {
  var jobId = jobIdOf_(body);
  if (jobAlreadyApplied_(jobId)) {
    return { ok: true, duplicate: true };
  }
  var store = body.store === "CPR" ? "CPR" : "WPR";
  var now = storeNow_();
  var ss = openInventory_(now.year);
  var current = ensureMonth_(ss, store);
  var sheet = current;
  var wanted = String(body.tab || "").replace(/^\s+|\s+$/g, "");
  if (wanted) {
    var named = ss.getSheetByName(wanted);
    if (named) {
      // A leftover earlier-month subtraction must not land on this month,
      // and must not rewrite last month either. Skip and tell the phone ok.
      if (tabIsEarlier_(wanted, current) && deltaIsNegative_(body.delta)) {
        rememberJob_(jobId);
        return {
          ok: true,
          skipped: true,
          reason: "earlier-month",
          tab: current.getName()
        };
      }
      sheet = named;
    }
  }
  var ensured = ensureMonthItem_(sheet, store, body);
  var row = ensured.row;
  if (!row) {
    return {
      ok: false,
      error: "not-on-sheet",
      message: String(body.item || "That item") + " is not on " + sheet.getName() + "."
    };
  }
  var mapped = mapCountOntoRow_(sheet, row, body.section, body.delta || {});
  SpreadsheetApp.flush();
  rememberJob_(jobId);
  return {
    ok: true,
    tab: sheet.getName(),
    row: row,
    added: ensured.added,
    tickets: ensured.tickets,
    updates: mapped.updates,
    skipped: mapped.skipped,
    counts: readItemCounts_(sheet, row)
  };
}

/**
 * Same rules as mapCountOntoRow in js/sheetmap.js.
 * delta: { pieces, ounces, quarters }. pieces go to the section column.
 * ounces are added onto F/G no matter which section. quarters are added onto U.
 */
function mapCountOntoRow_(sheet, row, section, delta) {
  var pieces = Number(delta.pieces) || 0;
  var ounces = Number(delta.ounces) || 0;
  var quarters = Number(delta.quarters) || 0;
  var updates = {};
  var skipped = [];

  if (pieces) {
    var col = SECTION_COL[section];
    if (!col) skipped.push({ column: null, reason: "unknown section" });
    else writeAddedNumber_(sheet, row, col, pieces, updates, skipped, true);
  }

  if (ounces) {
    var fFormula = sheet.getRange(row, 6).getFormula();
    var gFormula = sheet.getRange(row, 7).getFormula();
    var fRaw = sheet.getRange(row, 6).getValue();
    var gRaw = sheet.getRange(row, 7).getValue();
    if (keepsCountFormula_(fFormula) || keepsCountFormula_(gFormula)) {
      if (keepsCountFormula_(fFormula)) skipped.push({ column: "F", reason: "formula" });
      if (keepsCountFormula_(gFormula)) skipped.push({ column: "G", reason: "formula" });
    } else if (typeof fRaw === "boolean" || typeof gRaw === "boolean") {
      if (typeof fRaw === "boolean") skipped.push({ column: "F", reason: "not a number" });
      if (typeof gRaw === "boolean") skipped.push({ column: "G", reason: "not a number" });
    } else {
      var total = numberOrZero_(fRaw) * 16 + numberOrZero_(gRaw) + ounces;
      var split = splitOunces_(total);
      sheet.getRange(row, 6).setValue(split.lb);
      sheet.getRange(row, 7).setValue(split.oz);
      updates.F = split.lb;
      updates.G = split.oz;
    }
  }

  if (quarters) writeAddedNumber_(sheet, row, 21, quarters, updates, skipped, false);
  return { updates: updates, skipped: skipped };
}

function writeAddedNumber_(sheet, row, col, delta, updates, skipped, allowNegative) {
  var letter = columnLetter_(col);
  var range = sheet.getRange(row, col);
  if (keepsCountFormula_(range.getFormula())) {
    skipped.push({ column: letter, reason: "formula" });
    return;
  }
  var currentRaw = range.getValue();
  if (typeof currentRaw === "boolean") {
    skipped.push({ column: letter, reason: "not a number" });
    return;
  }
  var raw = numberOrZero_(currentRaw) + delta;
  if (!isFinite(raw)) {
    skipped.push({ column: letter, reason: "not a number" });
    return;
  }
  // Piece columns (J, K, L) keep a negative result. A short front of a bin
  // is gross minus column I, and that difference is written exactly.
  // Bin quarters still stop at 0.
  var next = raw < 0 && !allowNegative ? 0 : Math.round(raw * 1000) / 1000;
  range.setValue(next);
  updates[letter] = next;
}

function numberOrZero_(value) {
  if (value === "" || value == null) return 0;
  var n = Number(value);
  return isFinite(n) ? n : 0;
}

function splitOunces_(totalOz) {
  var safe = Math.max(0, Math.round(totalOz * 10) / 10);
  var lb = Math.floor((safe + 1e-9) / 16);
  var oz = Math.round((safe - lb * 16) * 10) / 10;
  if (oz >= 16) {
    lb += 1;
    oz = 0;
  }
  return { lb: lb, oz: oz };
}

function columnLetter_(col) {
  var letters = { 6: "F", 7: "G", 10: "J", 11: "K", 12: "L", 21: "U" };
  return letters[col] || String(col);
}

function saveBarcode_(body) {
  var store = body.store === "CPR" ? "CPR" : "WPR";
  var code = String(body.code || "").replace(/[\s-]/g, "");
  var name = String(body.name || "").replace(/^\s+|\s+$/g, "");
  if (!code || !name) return { ok: false, error: "bad-barcode", message: "Missing barcode or item name." };
  var ss = SpreadsheetApp.openById(BARCODES_ID);
  var sheet = ss.getSheetByName("Barcodes");
  if (!sheet) {
    var missing = new Error("The Barcodes tab is missing.");
    missing.code = "no-barcodes-tab";
    throw missing;
  }
  var target = normalizeCode_(code);
  var last = sheet.getLastRow();
  var found = 0;
  if (last >= 2) {
    var codes = sheet.getRange(2, 1, last - 1, 1).getDisplayValues();
    for (var i = 0; i < codes.length; i++) {
      var existing = String(codes[i][0] || "").replace(/[\s-]/g, "");
      if (existing && normalizeCode_(existing) === target) {
        found = i + 2;
        break;
      }
    }
  }
  var nameCol = store === "CPR" ? 3 : 2;
  if (found) {
    var previousName = String(sheet.getRange(found, nameCol).getDisplayValue() || "");
    sheet.getRange(found, nameCol).setValue(name);
    copyPacksOntoBarcodeRow_(sheet, found, name);
    return { ok: true, mode: "updated", row: found, previousName: previousName };
  }
  var dest = Math.max(last, 1) + 1;
  var codeCell = sheet.getRange(dest, 1);
  codeCell.setNumberFormat("@");
  codeCell.setValue(code);
  sheet.getRange(dest, nameCol).setValue(name);
  sheet.getRange(dest, 4).setValue("Fun Zone app");
  sheet.getRange(dest, 5).setValue(Utilities.formatDate(new Date(), TIMEZONE, "yyyy-MM-dd"));
  sheet.getRange(dest, 6).setValue(body.notes || "Matched in the app");
  copyPacksOntoBarcodeRow_(sheet, dest, name);
  return { ok: true, mode: "appended", row: dest };
}

function addItem_(body) {
  var store = body.store === "CPR" ? "CPR" : "WPR";
  var name = String(body.name || "").replace(/^\s+|\s+$/g, "");
  var tickets = Number(body.ticketValue);
  if (!name) return { ok: false, error: "bad-item", message: "Missing product name." };
  if (!isFinite(tickets) || tickets < 0 || Math.round(tickets) !== tickets) {
    return { ok: false, error: "bad-item", message: "Ticket value has to be a whole number." };
  }
  var now = storeNow_();
  var ss = openInventory_(now.year);
  var sheet = ensureMonth_(ss, store);
  var existing = findItemRow_(sheet, name);
  if (existing) return { ok: true, duplicate: true, row: existing, tab: sheet.getName() };
  var dest = appendMonthItem_(sheet, name, tickets);
  return { ok: true, mode: "appended", row: dest, tab: sheet.getName() };
}

// Fill a blank column D. piecesPer10 is "how many pieces equal 10 oz?"
// If at least half of the filled D cells on this tab are formulas, write =N/10.
// Otherwise write the number N/10. Never replace a D cell that already has a formula.
function savePerOz_(body) {
  var store = body.store === "CPR" ? "CPR" : "WPR";
  var pieces = Number(body.piecesPer10);
  var ounces = body.ounces == null || body.ounces === "" ? 10 : Number(body.ounces);
  var copiedRate = Number(body.perOz);
  var copyRate = body.perOz != null && body.perOz !== "" && isFinite(copiedRate) && copiedRate > 0;
  if (!copyRate && (!isFinite(pieces) || pieces <= 0 || Math.round(pieces) !== pieces)) {
    return { ok: false, error: "bad-per-oz", message: "Enter a whole number of pieces." };
  }
  if (!copyRate && (!isFinite(ounces) || ounces <= 0)) {
    return { ok: false, error: "bad-per-oz", message: "Enter how many ounces you weighed." };
  }
  var now = storeNow_();
  var ss = openInventory_(now.year);
  var sheet = ensureMonth_(ss, store);
  var ensured = ensureMonthItem_(sheet, store, body);
  var row = ensured.row;
  if (!row) {
    return {
      ok: false,
      error: "not-on-sheet",
      message: String(body.item || "That item") + " is not on " + sheet.getName() + "."
    };
  }
  var cell = sheet.getRange(row, 4);
  if (cell.getFormula()) {
    return { ok: true, skipped: "formula", perOz: numOrNull_(cell.getValue()), tab: sheet.getName() };
  }
  var style = copyRate
    ? perOzWrite_(copiedRate, sampleColumnD_(sheet), 1)
    : perOzWrite_(pieces, sampleColumnD_(sheet), ounces);
  var format = samplePerOzFormat_(sheet);
  if (format) cell.setNumberFormat(format);
  if (style.formula) cell.setFormula(style.formula);
  else cell.setValue(style.value);
  return { ok: true, perOz: style.value, formula: style.formula || "", tab: sheet.getName() };
}

function sampleColumnD_(sheet) {
  var last = sheet.getLastRow();
  if (last < 2) return [];
  var height = last - 1;
  var names = sheet.getRange(2, 1, height, 1).getValues();
  var formulas = sheet.getRange(2, 4, height, 1).getFormulas();
  var values = sheet.getRange(2, 4, height, 1).getValues();
  var out = [];
  for (var i = 0; i < names.length; i++) {
    if (!String(names[i][0] || "").replace(/^\s+|\s+$/g, "")) continue;
    if (formulas[i][0]) out.push(formulas[i][0]);
    else if (values[i][0] !== "" && values[i][0] != null) out.push(values[i][0]);
  }
  return out;
}

function samplePerOzFormat_(sheet) {
  var last = sheet.getLastRow();
  if (last < 2) return "General";
  var height = Math.min(last - 1, 80);
  var formulas = sheet.getRange(2, 4, height, 1).getFormulas();
  var values = sheet.getRange(2, 4, height, 1).getValues();
  var formats = sheet.getRange(2, 4, height, 1).getNumberFormats();
  for (var i = 0; i < formulas.length; i++) {
    if (formulas[i][0] || (values[i][0] !== "" && values[i][0] != null)) return formats[i][0] || "General";
  }
  return "General";
}

function perOzWrite_(pieces, samples, ounces) {
  var oz = ounces == null ? 10 : Number(ounces);
  var filled = 0;
  var formulas = 0;
  for (var i = 0; i < samples.length; i++) {
    if (samples[i] == null || samples[i] === "") continue;
    filled++;
    if (String(samples[i]).charAt(0) === "=") formulas++;
  }
  if (filled > 0 && formulas * 2 >= filled) return { formula: "=" + pieces + "/" + oz, value: pieces / oz };
  return { formula: "", value: pieces / oz };
}

function lastItemRow_(sheet) {
  var last = sheet.getLastRow();
  if (last < 2) return 1;
  var names = sheet.getRange(2, 1, last - 1, 1).getDisplayValues();
  var found = 1;
  for (var i = 0; i < names.length; i++) {
    if (String(names[i][0] || "").replace(/^\s+|\s+$/g, "")) found = i + 2;
  }
  return found;
}

function templateRow_(sheet) {
  var last = Math.min(sheet.getLastRow(), 40);
  if (last < 2) return 2;
  var formulas = sheet.getRange(2, 5, last - 1, 1).getFormulas(); // column E
  for (var i = 0; i < formulas.length; i++) {
    if (formulas[i][0]) return i + 2;
  }
  return 2;
}

// Copy E, H, M, N (the total formulas) onto the new row, pointed at that row.
function copyTotalFormulas_(sheet, template, dest) {
  var cols = [5, 8, 13, 14];
  for (var i = 0; i < cols.length; i++) {
    var formula = sheet.getRange(template, cols[i]).getFormula();
    if (!formula) continue;
    sheet.getRange(dest, cols[i]).setFormula(rewriteFormula_(formula, template, dest));
  }
}

function rewriteFormula_(formula, fromRow, toRow) {
  return String(formula || "").replace(/(\$?)([A-Z]{1,3})(\$?)(\d+)/g, function (match, absCol, col, absRow, row) {
    if (absRow === "$") return match;
    if (Number(row) !== Number(fromRow)) return match;
    return absCol + col + String(toRow);
  });
}

function normalizeCode_(raw) {
  var c = String(raw || "").replace(/[\s-]/g, "");
  if (!c) return "";
  if (!/^\d+$/.test(c)) return c.toUpperCase();
  var upcE = c.length === 8 && (c.charAt(0) === "0" || c.charAt(0) === "1") && checkOk_(expandUpcE_(c));
  if (upcE) return pad14_(expandUpcE_(c));
  if (c.length >= 11 && c.length <= 14) return pad14_(c);
  return c;
}

function pad14_(c) {
  while (c.length < 14) c = "0" + c;
  return c;
}

function expandUpcE_(c) {
  var ns = c.charAt(0);
  var d = c.substring(1, 7);
  var chk = c.charAt(7);
  var last = d.charAt(5);
  var body;
  if (last <= "2") body = d.substring(0, 2) + last + "0000" + d.substring(2, 5);
  else if (last === "3") body = d.substring(0, 3) + "00000" + d.substring(3, 5);
  else if (last === "4") body = d.substring(0, 4) + "00000" + d.charAt(4);
  else body = d.substring(0, 5) + "0000" + last;
  return ns + body + chk;
}

function checkOk_(c) {
  if (!/^\d+$/.test(c) || c.length < 2) return false;
  var sum = 0;
  for (var i = 0; i < c.length - 1; i++) {
    var n = Number(c.charAt(c.length - 2 - i));
    sum += i % 2 === 0 ? n * 3 : n;
  }
  return (10 - (sum % 10)) % 10 === Number(c.charAt(c.length - 1));
}
