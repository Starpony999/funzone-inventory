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
