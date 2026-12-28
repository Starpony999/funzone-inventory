import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import vm from "node:vm";

const SRC = readFileSync(new URL("../apps-script/Code.gs", import.meta.url), "utf8");
const PIN = "test-pin-99";
const FOLDER_ID = "11ba7qa03V3YR4frWvtsp6R0wtxvH-j0T";
const INVENTORY_2026_ID = "1Y2YfTxk5BmEvXTbjAyW5V61rKVwlxpTRx5mz9q5bme4";
const BARCODES_ID = "1GmgIaz8z2V-zBXUak8iGjzDGNsWRVIITrLJ98GXiIdc";

function cloneGrid(grid) {
  return grid.map((row) => row.map((cell) => (cell && typeof cell === "object" ? { ...cell } : cell)));
}

function emptyGrid() {
  return [];
}

function headerGrid() {
  const header = [];
  for (let c = 0; c < 21; c++) header[c] = "";
  header[0] = "Item";
  header[9] = "Front";
  header[10] = "Back";
  header[11] = "Break Room";
  return [header];
}

function itemRow(item) {
  const row = [];
  for (let c = 0; c < 21; c++) row[c] = "";
  row[0] = item.name;
  row[1] = item.tickets ?? "";
  row[3] = item.perOz ?? "";
  row[5] = item.pounds ?? "";
  row[6] = item.ounces ?? "";
  row[9] = item.front ?? "";
  row[10] = item.back ?? "";
  row[11] = item.breakRoom ?? "";
  row[13] = item.total ?? "";
  row[20] = item.bins ?? "";
  if (item.backFormula) row[10] = { formula: item.backFormula, value: item.back ?? "" };
  if (item.totalFormula) row[13] = { formula: item.totalFormula, value: item.total ?? "" };
  return row;
}

function cellValue(cell) {
  if (cell && typeof cell === "object") return cell.value ?? "";
  return cell ?? "";
}

function cellFormula(cell) {
  if (cell && typeof cell === "object") return cell.formula || "";
  return "";
}

function makeSheet(book, name, grid) {
  const sheet = {
    book,
    name,
    grid,
    getName: () => sheet.name,
    setName: (next) => {
      sheet.name = next;
      return sheet;
    },
    getLastRow: () => {
      for (let r = sheet.grid.length; r >= 1; r--) {
        if ((sheet.grid[r - 1] || []).some((value) => cellValue(value) !== "" || cellFormula(value))) return r;
      }
      return 0;
    },
    getLastColumn: () => {
      let last = 0;
      for (const row of sheet.grid) {
        for (let c = 0; c < row.length; c++) {
          if (cellValue(row[c]) !== "" || cellFormula(row[c])) last = Math.max(last, c + 1);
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
      const ensure = (r, c) => {
        while (sheet.grid.length < r) sheet.grid.push([]);
        while (sheet.grid[r - 1].length < c) sheet.grid[r - 1].push("");
      };
      if (height === 1 && width === 1) {
        return {
          getValue: () => {
            ensure(row, col);
            return cellValue(sheet.grid[row - 1][col - 1]);
          },
          setValue: (value) => {
            ensure(row, col);
            sheet.grid[row - 1][col - 1] = value;
          },
          getFormula: () => {
            ensure(row, col);
            return cellFormula(sheet.grid[row - 1][col - 1]);
          },
          setFormula: (formula) => {
            ensure(row, col);
            sheet.grid[row - 1][col - 1] = { formula, value: "" };
          },
          getDisplayValue: () => String(cellValue(sheet.grid[row - 1]?.[col - 1]) ?? ""),
          getDisplayValues: () => [[String(cellValue(sheet.grid[row - 1]?.[col - 1]) ?? "")]],
          setNumberFormat: () => {},
          setNote: () => {},
          setFontWeight: () => {},
          getFormulas: () => {
            ensure(row, col);
            return [[cellFormula(sheet.grid[row - 1][col - 1])]];
          },
          getValues: () => {
            ensure(row, col);
            return [[cellValue(sheet.grid[row - 1][col - 1])]];
          },
          clearContent: () => {
            ensure(row, col);
            sheet.grid[row - 1][col - 1] = "";
          },
        };
      }
      return {
        getValues: () => {
          const out = [];
          for (let r = 0; r < height; r++) {
            const line = [];
            for (let c = 0; c < width; c++) {
              ensure(row + r, col + c);
              line.push(cellValue(sheet.grid[row - 1 + r][col - 1 + c]));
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
              line.push(String(cellValue(sheet.grid[row - 1 + r][col - 1 + c]) ?? ""));
            }
            out.push(line);
          }
          return out;
        },
        getFormulas: () => {
          const out = [];
          for (let r = 0; r < height; r++) {
            const line = [];
            for (let c = 0; c < width; c++) {
              ensure(row + r, col + c);
              line.push(cellFormula(sheet.grid[row - 1 + r][col - 1 + c]));
            }
            out.push(line);
          }
          return out;
        },
        setValues: (values) => {
          for (let r = 0; r < height; r++) {
            for (let c = 0; c < width; c++) {
              ensure(row + r, col + c);
              sheet.grid[row - 1 + r][col - 1 + c] = values[r][c];
            }
          }
        },
        setFontWeight: () => {},
        setNote: () => {},
        clearContent: () => {
          for (let r = 0; r < height; r++) {
            for (let c = 0; c < width; c++) {
              ensure(row + r, col + c);
              sheet.grid[row - 1 + r][col - 1 + c] = "";
            }
          }
        },
      };
    },
    copyTo(target) {
      const copy = makeSheet(target, "Copy of " + sheet.name, cloneGrid(sheet.grid));
      target.sheets.push(copy);
      target.copies.push({ from: sheet.name, named: copy.name });
      return copy;
    },
    value(itemName, column) {
      const row = sheet.grid.findIndex((line, index) => index > 0 && cellValue(line[0]) === itemName);
      const col = { A: 1, B: 2, D: 4, F: 6, G: 7, J: 10, K: 11, L: 12, N: 14, U: 21 }[column];
      return cellValue(sheet.grid[row][col - 1]);
    },
    formula(itemName, column) {
      const row = sheet.grid.findIndex((line, index) => index > 0 && cellValue(line[0]) === itemName);
      const col = { A: 1, B: 2, D: 4, F: 6, G: 7, J: 10, K: 11, L: 12, N: 14, U: 21 }[column];
      return cellFormula(sheet.grid[row][col - 1]);
    },
  };
  return sheet;
}

function makeBook(id, name, sheets) {
  const book = {
    id,
    name,
    sheets: [],
    copies: [],
    trashed: false,
    folderId: null,
    getId: () => book.id,
    getName: () => book.name,
    getSheets: () => book.sheets.slice(),
    getSheetByName: (wanted) => book.sheets.find((sheet) => sheet.getName() === wanted) || null,
    setActiveSheet: () => {},
    moveActiveSheet: (index) => {
      const active = book.sheets[book.sheets.length - 1];
      if (!active) return;
      book.sheets = book.sheets.filter((sheet) => sheet !== active);
      book.sheets.splice(Math.max(0, index - 1), 0, active);
    },
    deleteSheet: (sheet) => {
      book.sheets = book.sheets.filter((item) => item !== sheet);
    },
    insertSheet: (wanted) => {
      const sheet = makeSheet(book, wanted, emptyGrid());
      book.sheets.push(sheet);
      return sheet;
    },
  };
  for (const spec of sheets) {
    book.sheets.push(makeSheet(book, spec.name, spec.grid));
  }
  return book;
}

function monthGrid(items) {
  return headerGrid().concat(items.map(itemRow));
}

function loadYearScript(options = {}) {
  const stamp = options.stamp || "2027-1";
  const books = new Map();
  const files = [];
  const created = [];
  const locks = { wait: 0, release: 0, depth: 0, maxDepth: 0 };
  const props = { FUNZONE_PIN: PIN };
  const cache = new Map();

  const book2026 = makeBook(INVENTORY_2026_ID, "FunZone Inventory 2026", options.tabs2026 || [
    {
      name: "WPR - Dec 2026",
      grid: monthGrid([
        {
          name: "MadLab Wonder Dough",
          tickets: 50,
          perOz: 2,
          pounds: 3,
          ounces: 4,
          front: 8,
          back: 24,
          backFormula: "=72*2-12",
          breakRoom: 2,
          bins: 4,
          total: 40,
          totalFormula: "=SUM(J2:L2)",
        },
      ]),
    },
    {
      name: "CPR - Dec 2026",
      grid: monthGrid([
        { name: "Silly Face Coil Spring", tickets: 30, front: 5, back: 11, breakRoom: 1, total: 17, totalFormula: "=SUM(J2:L2)" },
      ]),
    },
    {
      name: "WPR - Nov 2026",
      grid: monthGrid([{ name: "MadLab Wonder Dough", tickets: 50, back: 9 }]),
    },
  ]);
  books.set(book2026.id, book2026);
  files.push({ id: book2026.id, name: book2026.name, folderId: FOLDER_ID, trashed: false });

  if (options.book2027) {
    books.set(options.book2027.id, options.book2027);
    files.push({
      id: options.book2027.id,
      name: options.book2027.name,
      folderId: options.book2027.folderId || FOLDER_ID,
      trashed: false,
    });
  }

  const barcodes = makeBook(BARCODES_ID, "FunZone Barcodes", [
    {
      name: "Barcodes",
      grid: [
        ["Barcode", "WPR Item Name", "CPR Item Name", "Added By", "Date Added", "Notes", "WPR Guru Tickets", "CPR Guru Tickets"],
      ],
    },
  ]);
  books.set(barcodes.id, barcodes);

  let nextId = 1;
  const folder = {
    getFilesByName: (wanted) => {
      const matches = files.filter((file) => file.folderId === FOLDER_ID && file.name === wanted && !file.trashed);
      let index = 0;
      return {
        hasNext: () => index < matches.length,
        next: () => matches[index++],
      };
    },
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
      openById: (id) => {
        const book = books.get(id);
        if (!book || book.trashed) throw new Error("missing " + id);
        return book;
      },
      open: (file) => {
        const book = books.get(file.id);
        if (!book || book.trashed) throw new Error("missing file");
        return book;
      },
      create: (name) => {
        const id = "created-" + nextId++;
        const book = makeBook(id, name, [{ name: "Sheet1", grid: emptyGrid() }]);
        books.set(id, book);
        files.push({ id, name, folderId: "root", trashed: false });
        created.push(book);
        return book;
      },
      flush: () => {},
    },
    DriveApp: {
      getFolderById: (id) => {
        if (id !== FOLDER_ID) throw new Error("unknown folder");
        return folder;
      },
      getFileById: (id) => {
        const file = files.find((item) => item.id === id);
        if (!file) throw new Error("missing file " + id);
        return {
          getId: () => file.id,
          moveTo: (dest) => {
            if (dest !== folder) throw new Error("wrong folder");
            file.folderId = FOLDER_ID;
            books.get(id).folderId = FOLDER_ID;
          },
          setTrashed: (value) => {
            file.trashed = !!value;
            books.get(id).trashed = !!value;
          },
        };
      },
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
        waitLock: () => {
          locks.wait += 1;
          locks.depth += 1;
          locks.maxDepth = Math.max(locks.maxDepth, locks.depth);
        },
        releaseLock: () => {
          locks.release += 1;
          locks.depth = Math.max(0, locks.depth - 1);
        },
      }),
    },
    Utilities: {
      formatDate: (_date, _tz, pattern) => {
        if (pattern === "yyyy-M") return stamp;
        if (pattern === "yyyy-MM-dd") return "2027-01-01";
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
  return { context, books, files, created, locks, book2026 };
}

function catalog(script, store) {
  return script.context.handle_({ pin: PIN, action: "getCatalog", store });
}

function folderFiles(script, name) {
  return script.files.filter((file) => file.folderId === FOLDER_ID && file.name === name && !file.trashed);
}

describe("new year inventory", { concurrency: false }, () => {
  test("January creates FunZone Inventory 2027 in the folder and seeds WPR from December", () => {
    const script = loadYearScript();
    const result = catalog(script, "WPR");
    assert.equal(result.ok, true);
    assert.equal(result.spreadsheet, "FunZone Inventory 2027");
    assert.equal(result.tab, "WPR - Jan 2027");
    assert.equal(script.created.length, 1);
    assert.equal(folderFiles(script, "FunZone Inventory 2027").length, 1);
    assert.equal(script.created[0].folderId, FOLDER_ID);
    const book = script.created[0];
    assert.equal(book.getSheetByName("Sheet1"), null);
    const jan = book.getSheetByName("WPR - Jan 2027");
    assert.ok(jan);
    assert.equal(jan.value("MadLab Wonder Dough", "A"), "MadLab Wonder Dough");
    assert.equal(jan.value("MadLab Wonder Dough", "B"), 50);
    assert.equal(jan.value("MadLab Wonder Dough", "D"), 2);
    assert.equal(jan.value("MadLab Wonder Dough", "F"), "");
    assert.equal(jan.value("MadLab Wonder Dough", "G"), "");
    assert.equal(jan.value("MadLab Wonder Dough", "J"), "");
    assert.equal(jan.value("MadLab Wonder Dough", "K"), "");
    assert.equal(jan.value("MadLab Wonder Dough", "L"), "");
    assert.equal(jan.value("MadLab Wonder Dough", "U"), "");
    assert.equal(jan.formula("MadLab Wonder Dough", "N"), "=SUM(J2:L2)");
    assert.equal(book.copies[0].named, "Copy of WPR - Dec 2026");
    const dec = script.book2026.getSheetByName("WPR - Dec 2026");
    assert.equal(dec.value("MadLab Wonder Dough", "K"), 24);
    assert.equal(dec.formula("MadLab Wonder Dough", "K"), "=72*2-12");
    assert.equal(script.locks.wait, 1);
    assert.equal(script.locks.release, 1);
    assert.equal(script.locks.maxDepth, 1);
  });

  test("opening CPR later seeds from CPR December of the previous year", () => {
    const script = loadYearScript();
    const wpr = catalog(script, "WPR");
    const cpr = catalog(script, "CPR");
    assert.equal(wpr.ok, true);
    assert.equal(cpr.ok, true);
    assert.equal(cpr.tab, "CPR - Jan 2027");
    assert.equal(script.created.length, 1);
    const book = script.created[0];
    assert.ok(book.getSheetByName("WPR - Jan 2027"));
    const jan = book.getSheetByName("CPR - Jan 2027");
    assert.ok(jan);
    assert.equal(jan.value("Silly Face Coil Spring", "B"), 30);
    assert.equal(jan.value("Silly Face Coil Spring", "K"), "");
    assert.equal(jan.formula("Silly Face Coil Spring", "N"), "=SUM(J2:L2)");
    assert.equal(book.getSheetByName("Sheet1"), null);
    assert.equal(script.book2026.getSheetByName("CPR - Dec 2026").value("Silly Face Coil Spring", "K"), 11);
  });

  test("a second open reuses the yearly file and the January tab", () => {
    const script = loadYearScript();
    const first = catalog(script, "WPR");
    const second = catalog(script, "WPR");
    assert.equal(first.ok, true);
    assert.equal(second.ok, true);
    assert.equal(script.created.length, 1);
    assert.equal(folderFiles(script, "FunZone Inventory 2027").length, 1);
    const book = script.created[0];
    assert.equal(book.getSheets().filter((sheet) => sheet.getName() === "WPR - Jan 2027").length, 1);
  });

  test("a blank FunZone Inventory 2027 already in the folder is seeded and Sheet1 is removed", () => {
    const blank = makeBook("year-2027", "FunZone Inventory 2027", [{ name: "Sheet1", grid: emptyGrid() }]);
    const script = loadYearScript({ book2027: blank });
    const result = catalog(script, "WPR");
    assert.equal(result.ok, true);
    assert.equal(script.created.length, 0);
    assert.equal(blank.getSheetByName("WPR - Jan 2027").value("MadLab Wonder Dough", "B"), 50);
    assert.equal(blank.getSheetByName("Sheet1"), null);
  });

  test("Sheet1 stays when it is not empty", () => {
    const used = makeBook("year-2027", "FunZone Inventory 2027", [
      { name: "Sheet1", grid: [["keep me"]] },
    ]);
    const script = loadYearScript({ book2027: used });
    catalog(script, "WPR");
    assert.ok(used.getSheetByName("Sheet1"));
    assert.ok(used.getSheetByName("WPR - Jan 2027"));
  });

  test("February copies January of the same year instead of last December", () => {
    const book2027 = makeBook("year-2027", "FunZone Inventory 2027", [
      {
        name: "WPR - Jan 2027",
        grid: monthGrid([{ name: "MadLab Wonder Dough", tickets: 50, back: 6 }]),
      },
    ]);
    const script = loadYearScript({ stamp: "2027-2", book2027 });
    const result = catalog(script, "WPR");
    assert.equal(result.tab, "WPR - Feb 2027");
    assert.equal(book2027.copies[0].from, "WPR - Jan 2027");
    assert.equal(book2027.getSheetByName("WPR - Feb 2027").value("MadLab Wonder Dough", "K"), "");
    assert.equal(book2027.getSheetByName("WPR - Jan 2027").value("MadLab Wonder Dough", "K"), 6);
  });

  test("saving a count on January 1 writes the seeded tab", () => {
    const script = loadYearScript();
    catalog(script, "WPR");
    const saved = script.context.handle_({
      pin: PIN,
      action: "applyCount",
      store: "WPR",
      item: "MadLab Wonder Dough",
      section: "Back",
      tab: "WPR - Jan 2027",
      jobId: "job-jan-1",
      delta: { pieces: 5, ounces: 0, quarters: 0 },
    });
    assert.equal(saved.ok, true);
    assert.equal(saved.tab, "WPR - Jan 2027");
    assert.equal(script.created[0].getSheetByName("WPR - Jan 2027").value("MadLab Wonder Dough", "K"), 5);
  });

  test("a missing previous-year tab still reports no-previous-tab", () => {
    const script = loadYearScript({
      tabs2026: [{ name: "Sheet1", grid: emptyGrid() }],
    });
    const result = catalog(script, "WPR");
    assert.equal(result.ok, false);
    assert.equal(result.error, "no-previous-tab");
    assert.equal(script.created.length, 1);
  });

  test("2026 still opens the existing file and does not create another", () => {
    const script = loadYearScript({
      stamp: "2026-12",
      tabs2026: [
        {
          name: "WPR - Dec 2026",
          grid: monthGrid([{ name: "MadLab Wonder Dough", tickets: 50, back: 24 }]),
        },
      ],
    });
    const result = catalog(script, "WPR");
    assert.equal(result.ok, true);
    assert.equal(result.tab, "WPR - Dec 2026");
    assert.equal(script.created.length, 0);
  });
});
