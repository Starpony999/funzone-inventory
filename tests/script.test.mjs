import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import vm from "node:vm";

const SRC = readFileSync(new URL("../apps-script/Code.gs", import.meta.url), "utf8");
const PIN = "test-pin-99";

function makeSheet(name, items) {
  const grid = [[]];
  for (let c = 1; c <= 21; c++) grid[0][c] = "";
  grid[0][1] = "Item";
  grid[0][10] = "Front";
  grid[0][11] = "Back";
  grid[0][12] = "Break Room";
  for (const item of items) {
    const row = [];
    for (let c = 1; c <= 21; c++) row[c] = "";
    row[1] = item.name;
    row[2] = item.tickets ?? "";
    row[10] = item.front ?? 0;
    row[11] = item.back ?? 0;
    row[12] = item.breakRoom ?? 0;
    grid.push(row);
  }

  function cell(row, col) {
    if (!grid[row - 1]) grid[row - 1] = [];
    return {
      getValue: () => grid[row - 1][col] ?? "",
      setValue: (value) => {
        grid[row - 1][col] = value;
      },
      getFormula: () => "",
      setFormula: () => {},
      getDisplayValue: () => String(grid[row - 1][col] ?? ""),
      getDisplayValues: () => [[String(grid[row - 1][col] ?? "")]],
      setNumberFormat: () => {},
      clearContent: () => {
        grid[row - 1][col] = "";
      },
    };
  }

  return {
    name,
    grid,
    getName: () => name,
    getLastRow: () => grid.length,
    getLastColumn: () => 21,
    getMaxColumns: () => 21,
    getRange(row, col, numRows, numCols) {
      const height = numRows || 1;
      const width = numCols || 1;
      if (height === 1 && width === 1) return cell(row, col);
      return {
        getValues: () => {
          const out = [];
          for (let r = 0; r < height; r++) {
            const line = [];
            for (let c = 0; c < width; c++) line.push(grid[row - 1 + r]?.[col + c] ?? "");
            out.push(line);
          }
          return out;
        },
        getDisplayValues: () => {
          const out = [];
          for (let r = 0; r < height; r++) {
            const line = [];
            for (let c = 0; c < width; c++) line.push(String(grid[row - 1 + r]?.[col + c] ?? ""));
            out.push(line);
          }
          return out;
        },
        getFormulas: () => Array.from({ length: height }, () => Array.from({ length: width }, () => "")),
        setValues: (values) => {
          for (let r = 0; r < height; r++) {
            for (let c = 0; c < width; c++) {
              if (!grid[row - 1 + r]) grid[row - 1 + r] = [];
              grid[row - 1 + r][col + c] = values[r][c];
            }
          }
        },
      };
    },
    copyTo() {
      throw new Error("copyTo should not run when this month's tab already exists");
    },
    value(itemName, column) {
      const row = grid.findIndex((line, index) => index > 0 && line[1] === itemName);
      const col = { J: 10, K: 11, L: 12 }[column];
      return grid[row][col];
    },
  };
}

function loadScript() {
  const now = new Date();
  const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "June", "July", "Aug", "Sept", "Oct", "Nov", "Dec"];
  const currentTab = "WPR - " + monthNames[now.getMonth()] + " " + now.getFullYear();
  const earlier = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const earlierTab = "WPR - " + monthNames[earlier.getMonth()] + " " + earlier.getFullYear();
  const current = makeSheet(currentTab, [
    { name: "MadLab Wonder Dough", tickets: 50, back: 24, front: 0 },
    { name: "Samurai Sword", tickets: 300, front: 10, back: 0 },
  ]);
  const previous = makeSheet(earlierTab, [
    { name: "MadLab Wonder Dough", tickets: 50, back: 38, front: 0 },
  ]);
  const sheets = [current, previous];
  const props = { FUNZONE_PIN: PIN };
  const cache = new Map();
  const book = {
    getName: () => "FunZone Inventory " + now.getFullYear(),
    getSheets: () => sheets,
    getSheetByName: (wanted) => sheets.find((sheet) => sheet.getName() === wanted) || null,
    setActiveSheet: () => {},
    moveActiveSheet: () => {},
  };

  const context = {
    console,
    Date,
    JSON,
    Math,
    Number,
    String,
    Array,
    Object,
    Error,
    isFinite,
    SpreadsheetApp: {
      openById: () => book,
      open: () => book,
      flush: () => {},
    },
    DriveApp: {
      getFolderById: () => ({
        getFilesByName: () => ({
          hasNext: () => true,
          next: () => ({}),
        }),
      }),
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (key) => (Object.prototype.hasOwnProperty.call(props, key) ? props[key] : null),
        setProperty: (key, value) => {
          props[key] = String(value);
        },
      }),
    },
    CacheService: {
      getScriptCache: () => ({
        get: (key) => (cache.has(key) ? cache.get(key) : null),
        put: (key, value) => {
          cache.set(key, String(value));
        },
      }),
    },
    LockService: {
      getScriptLock: () => ({
        waitLock: () => {},
        releaseLock: () => {},
      }),
    },
    Utilities: {
      formatDate: (date, _tz, pattern) => {
        if (pattern === "yyyy-M") return date.getFullYear() + "-" + (date.getMonth() + 1);
        if (pattern === "yyyy-MM-dd") {
          return date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0") + "-" + String(date.getDate()).padStart(2, "0");
        }
        return "";
      },
    },
    ContentService: {
      MimeType: { JSON: "json" },
      createTextOutput: (text) => ({ setMimeType: () => text }),
    },
  };
  vm.createContext(context);
  vm.runInContext(SRC, context);
  return { context, current, previous, currentTab, earlierTab, props, cache };
}

function apply(script, body) {
  return script.context.handle_({ pin: PIN, action: "applyCount", store: "WPR", ...body });
}

describe("apps script applyCount", { concurrency: false }, () => {
  test("the same jobId is applied only once", () => {
    const script = loadScript();
    const first = apply(script, {
      item: "MadLab Wonder Dough",
      section: "Back",
      tab: script.currentTab,
      jobId: "job-dough-1",
      delta: { pieces: 5, ounces: 0, quarters: 0 },
    });
    const second = apply(script, {
      item: "MadLab Wonder Dough",
      section: "Back",
      tab: script.currentTab,
      jobId: "job-dough-1",
      delta: { pieces: 5, ounces: 0, quarters: 0 },
    });
    assert.equal(first.ok, true);
    assert.equal(first.duplicate, undefined);
    assert.equal(second.ok, true);
    assert.equal(second.duplicate, true);
    assert.equal(script.current.value("MadLab Wonder Dough", "K"), 29);
  });

  test("a negative leftover aimed at an earlier month is skipped", () => {
    const script = loadScript();
    const result = apply(script, {
      item: "MadLab Wonder Dough",
      section: "Back",
      tab: script.earlierTab,
      jobId: "job-leftover-1",
      delta: { pieces: -14, ounces: 0, quarters: 0 },
    });
    assert.equal(result.ok, true);
    assert.equal(result.skipped, true);
    assert.equal(script.current.value("MadLab Wonder Dough", "K"), 24);
    assert.equal(script.previous.value("MadLab Wonder Dough", "K"), 38);
  });

  test("an older phone without tab or jobId still writes this month", () => {
    const script = loadScript();
    const result = apply(script, {
      item: "MadLab Wonder Dough",
      section: "Back",
      delta: { pieces: 3, ounces: 0, quarters: 0 },
    });
    assert.equal(result.ok, true);
    assert.equal(result.tab, script.currentTab);
    assert.equal(script.current.value("MadLab Wonder Dough", "K"), 27);
  });

  test("intentional negative piece counts still write below zero", () => {
    const script = loadScript();
    const shortFront = apply(script, {
      item: "Samurai Sword",
      section: "Front",
      tab: script.currentTab,
      jobId: "job-short-front",
      delta: { pieces: -48, ounces: 0, quarters: 0, allowNegative: true },
    });
    const typed = apply(script, {
      item: "MadLab Wonder Dough",
      section: "Back",
      tab: script.currentTab,
      jobId: "job-typed-neg",
      delta: { pieces: -30, ounces: 0, quarters: 0 },
    });
    assert.equal(shortFront.ok, true);
    assert.equal(typed.ok, true);
    assert.equal(script.current.value("Samurai Sword", "J"), -38);
    assert.equal(script.current.value("MadLab Wonder Dough", "K"), -6);
  });
});

function makeGridSheet(name, rows) {
  const grid = rows.map((row) => row.slice());

  function ensure(row, col) {
    while (grid.length < row) grid.push([]);
    while (grid[row - 1].length < col) grid[row - 1].push("");
  }

  function cell(row, col) {
    ensure(row, col);
    return {
      getValue: () => grid[row - 1][col - 1] ?? "",
      setValue: (value) => {
        ensure(row, col);
        grid[row - 1][col - 1] = value;
      },
      getFormula: () => "",
      setFormula: () => {},
      getDisplayValue: () => String(grid[row - 1][col - 1] ?? ""),
      getDisplayValues: () => [[String(grid[row - 1][col - 1] ?? "")]],
      setNumberFormat: () => {},
      setNote: () => {},
      setFontWeight: () => {},
      clearContent: () => {
        ensure(row, col);
        grid[row - 1][col - 1] = "";
      },
    };
  }

  return {
    name,
    grid,
    getName: () => name,
    getLastRow: () => {
      for (let r = grid.length; r >= 1; r--) {
        if ((grid[r - 1] || []).some((value) => value !== "" && value != null)) return r;
      }
      return 0;
    },
    getLastColumn: () => {
      let last = 0;
      for (const row of grid) {
        for (let c = 0; c < row.length; c++) {
          if (row[c] !== "" && row[c] != null) last = Math.max(last, c + 1);
        }
      }
      return last;
    },
    getMaxColumns: () => 26,
    setFrozenRows: () => {},
    setColumnWidth: () => {},
    getRange(row, col, numRows, numCols) {
      const height = numRows || 1;
      const width = numCols || 1;
      if (height === 1 && width === 1) return cell(row, col);
      return {
        getValues: () => {
          const out = [];
          for (let r = 0; r < height; r++) {
            const line = [];
            for (let c = 0; c < width; c++) {
              ensure(row + r, col + c);
              line.push(grid[row - 1 + r][col - 1 + c] ?? "");
            }
            out.push(line);
          }
          return out;
        },
        getDisplayValues: () => {
          const out = [];
          for (let r = 0; r < height; r++) {
            const line = [];
            for (let c = 0; c < width; c++) {
              ensure(row + r, col + c);
              line.push(String(grid[row - 1 + r][col - 1 + c] ?? ""));
            }
            out.push(line);
          }
          return out;
        },
        getFormulas: () => Array.from({ length: height }, () => Array.from({ length: width }, () => "")),
        setValues: (values) => {
          for (let r = 0; r < height; r++) {
            for (let c = 0; c < width; c++) {
              ensure(row + r, col + c);
              grid[row - 1 + r][col - 1 + c] = values[r][c];
            }
          }
        },
        setValue: (value) => {
          ensure(row, col);
          grid[row - 1][col - 1] = value;
        },
        setFontWeight: () => {},
        setNote: () => {},
      };
    },
  };
}

function loadPackScript() {
  const inventory = loadScript();
  const barcodes = makeGridSheet("Barcodes", [
    ["Barcode", "WPR Item Name", "CPR Item Name", "Added By", "Date Added", "Notes", "WPR Guru Tickets (12/14)", "CPR Guru Tickets (12/14)"],
    ["097138813374", "Silly face coil springs", "Silly Face Coil Spring", "Fun Zone app", "2026-10-28", "", "", ""],
    ["91138873", "Silly face coil springs", "Silly Face Coil Spring", "Fun Zone app", "2026-10-28", "", "", ""],
    ["030800000603", "Dum Dum Pops", "Dum Dum Pops", "Fun Zone app", "2026-10-28", "", "", ""],
  ]);
  const packs = makeGridSheet("Pack Sizes", [
    ["Store", "Item", "Size", "Unit", "Pieces per inner", "Pieces per case"],
    ["WPR", "Silly face coil springs", 50, "inner", 50, ""],
    ["CPR", "Loose Unbarcoded Toy", 12, "case", "", 12],
  ]);
  const extra = new Map();
  const barcodeBook = {
    getName: () => "FunZone Barcodes",
    getSheetByName: (wanted) => {
      if (wanted === "Barcodes") return barcodes;
      if (wanted === "Pack Sizes") return packs;
      return extra.get(wanted) || null;
    },
    insertSheet: (wanted) => {
      if (wanted === "Pack Sizes") return packs;
      const sheet = makeGridSheet(wanted, [[]]);
      extra.set(wanted, sheet);
      return sheet;
    },
  };
  inventory.context.SpreadsheetApp.openById = (id) => (
    id === "1GmgIaz8z2V-zBXUak8iGjzDGNsWRVIITrLJ98GXiIdc" ? barcodeBook : inventory.context.SpreadsheetApp.open()
  );
  inventory.barcodes = barcodes;
  inventory.packs = packs;
  return inventory;
}

describe("apps script shared pack sizes", { concurrency: false }, () => {
  test("saving inner and case writes both barcode rows and leaves columns A-H alone", () => {
    const script = loadPackScript();
    const before = script.barcodes.grid[0].slice(0, 8);
    const saved = script.context.handle_({
      pin: PIN,
      action: "savePackSize",
      store: "CPR",
      item: "Silly Face Coil Spring",
      inner: 50,
      case: 100,
    });
    assert.equal(saved.ok, true);
    assert.equal(saved.tab, "Barcodes");
    assert.equal(saved.inner, 50);
    assert.equal(saved.case, 100);
    assert.deepEqual(script.barcodes.grid[0].slice(0, 8), before);
    assert.equal(script.barcodes.grid[0][8], "Pieces per inner");
    assert.equal(script.barcodes.grid[0][9], "Pieces per case");
    assert.equal(script.barcodes.grid[1][8], 50);
    assert.equal(script.barcodes.grid[1][9], 100);
    assert.equal(script.barcodes.grid[2][8], 50);
    assert.equal(script.barcodes.grid[2][9], 100);
    const rows = script.context.readBarcodes_();
    const silly = rows.find((row) => row.code === "097138813374");
    assert.equal(silly.inner, 50);
    assert.equal(silly.case, 100);
    assert.equal(silly.WPR, "Silly face coil springs");
    assert.equal(silly.CPR, "Silly Face Coil Spring");
  });

  test("an item with no barcode row still saves on Pack Sizes for either store", () => {
    const script = loadPackScript();
    const saved = script.context.handle_({
      pin: PIN,
      action: "savePackSize",
      store: "WPR",
      item: "Loose Unbarcoded Toy",
      inner: 6,
      case: 12,
    });
    assert.equal(saved.ok, true);
    assert.equal(saved.tab, "Pack Sizes");
    assert.equal(saved.inner, 6);
    assert.equal(saved.case, 12);
    const packRow = script.packs.grid.find((row) => row[1] === "Loose Unbarcoded Toy");
    assert.equal(packRow[4], 6);
    assert.equal(packRow[5], 12);
  });

  test("catalog load copies Pack Sizes onto a barcode row that has no sizes yet", () => {
    const script = loadPackScript();
    script.context.syncBarcodePacksFromPackSizes_();
    assert.equal(script.barcodes.grid[0][8], "Pieces per inner");
    assert.equal(script.barcodes.grid[1][8], 50);
    const catalog = script.context.handle_({ pin: PIN, action: "getCatalog", store: "WPR" });
    assert.equal(catalog.ok, true);
    assert.equal(catalog.scriptVersion, 10);
    const silly = catalog.barcodes.find((row) => row.code === "097138813374");
    assert.equal(silly.inner, 50);
  });
});
