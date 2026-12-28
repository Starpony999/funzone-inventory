import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { beforeEach, describe, test } from "node:test";
import { keepsCountFormula, mapCountOntoRow } from "../js/sheetmap.js";
import {
  addItem,
  CATALOG_STALE_MS,
  catalogInfo,
  catalogNeedsRefresh,
  getCounts,
  getItemSheetCounts,
  getItems,
  getPendingSheetRows,
  getStoreLocations,
  getTesting,
  lookupBarcode,
  onSheetRecovered,
  refreshStore,
  reloadLocalData,
  removeCount,
  resetLocalData,
  saveBarcode,
  saveCount,
  getItemPacks,
  saveItemPacks,
  savePackSize,
  savePiecesPer10,
  searchCatalog,
  setSheetClient,
  setTesting,
  testConnection,
  testingOn,
  whenSheetIdle,
} from "../js/data.js";

const store = new Map();
globalThis.localStorage = {
  getItem: (key) => (store.has(key) ? store.get(key) : null),
  setItem: (key, value) => store.set(key, String(value)),
  removeItem: (key) => store.delete(key),
  clear: () => store.clear(),
};

const sheetItems = [
  { name: "Only On The Sheet", tickets: 15, perOz: 2, fullBin: 80 },
  { name: "Dum Dum Pops", tickets: 20, perOz: 20 / 4.2, fullBin: 500 },
];

const sheetBarcodes = [
  { code: "097138500717", WPR: "Only On The Sheet", CPR: "" },
];

beforeEach(async () => {
  onSheetRecovered(null);
  setSheetClient(null);
  await whenSheetIdle();
  resetLocalData();
});

function recordingClient(extra = {}) {
  const calls = [];
  setSheetClient(async (payload) => {
    calls.push(payload);
    if (extra.fail && payload.action === "getCatalog") throw new Error("down");
    if (payload.action === "getCatalog") {
      return { ok: true, tab: "WPR - Oct 2026", items: sheetItems, barcodes: sheetBarcodes };
    }
    if (extra.notOnSheet && payload.item === "Missing") {
      return { ok: false, error: "not-on-sheet", message: "Missing is not on WPR - Oct 2026." };
    }
    if (extra.formula && payload.action === "applyCount") {
      return { ok: true, updates: {}, skipped: [{ column: "J", reason: "formula" }] };
    }
    return { ok: true, updates: { J: 1 }, skipped: [] };
  });
  return calls;
}

describe("sheet cache", { concurrency: false }, () => {
  test("a loaded month tab replaces the bundled list and survives a failed refresh", async () => {
    const calls = recordingClient();
    const loaded = await refreshStore("WPR");
    assert.equal(loaded.ok, true);
    assert.equal(loaded.tab, "WPR - Oct 2026");
    assert.equal(getItems("WPR").some((item) => item.name === "Only On The Sheet"), true);
    assert.equal(getItems("WPR").some((item) => item.name === "Samurai Sword"), false);
    assert.equal(calls[0].action, "getCatalog");

    setSheetClient(async () => {
      throw new Error("down");
    });
    const again = await refreshStore("WPR");
    assert.equal(again.ok, false);
    assert.equal(getItems("WPR").some((item) => item.name === "Only On The Sheet"), true);
    const found = lookupBarcode("0097138500717", "WPR");
    assert.equal(found.item.name, "Only On The Sheet");
    assert.equal(found.source, "barcode");
    assert.equal(lookupBarcode("070330123451", "WPR").item, null);
  });

  test("a failed catalog load stays on the sample list until a later request succeeds", async () => {
    let fail = true;
    setSheetClient(async (payload) => {
      if (payload.action === "getCatalog" && fail) {
        const err = new Error("Specified permissions are not sufficient to call SpreadsheetApp.openById");
        err.code = "script-error";
        throw err;
      }
      if (payload.action === "getCatalog") {
        return {
          ok: true,
          tab: "CPR - Oct 2026",
          items: [
            { name: "Soldier Figurines 2in Asmt (Army Men) (144/bag)", tickets: 10 },
            { name: "Smarties XTreme Sour", tickets: 15 },
          ],
          barcodes: [],
        };
      }
      return { ok: true };
    });
    let reload = Promise.resolve();
    onSheetRecovered(() => {
      reload = refreshStore("CPR");
    });
    const failed = await refreshStore("CPR");
    assert.equal(failed.ok, false);
    assert.equal(catalogInfo("CPR").source, "sample");
    assert.equal(catalogNeedsRefresh("CPR"), true);
    assert.equal(getItems("CPR").some((item) => /soldier/i.test(item.name)), false);
    assert.equal(searchCatalog("CPR", "army men 2in").length, 0);
    fail = false;
    await testConnection();
    await reload;
    assert.equal(catalogInfo("CPR").source, "sheet");
    assert.equal(catalogInfo("CPR").tab, "CPR - Oct 2026");
    assert.equal(
      searchCatalog("CPR", "army men 2in")[0].name,
      "Soldier Figurines 2in Asmt (Army Men) (144/bag)",
    );
    assert.equal(searchCatalog("CPR", "xtreme sour")[0].name, "Smarties XTreme Sour");
    assert.equal(catalogNeedsRefresh("CPR"), false);
    assert.equal(catalogNeedsRefresh("CPR", Date.now() + CATALOG_STALE_MS + 1000), true);
  });

  test("a synced barcode follows the sheet, and a fresh load is not skipped", async () => {
    let barcodes = [{ code: "075656049338", WPR: "", CPR: "Wrong Name" }];
    const calls = [];
    setSheetClient(async (payload) => {
      calls.push(payload);
      if (payload.action === "getCatalog") {
        return {
          ok: true,
          tab: "CPR - Oct 2026",
          items: [{ name: "Oh So Jelle Pets", tickets: 10 }, { name: "Wrong Name", tickets: 10 }],
          barcodes,
          binItems: [],
          packSizes: [],
        };
      }
      return { ok: true };
    });
    setTesting({ on: true });
    saveBarcode("075656049338", "CPR", "Airheads Bites", { pending: true });
    assert.equal(lookupBarcode("075656049338", "CPR").item.name, "Airheads Bites");
    assert.equal(lookupBarcode("075656049338", "CPR").source, "learned");
    await refreshStore("CPR");
    assert.equal(lookupBarcode("075656049338", "CPR").item.name, "Airheads Bites");
    assert.ok(searchCatalog("CPR", "airheads").some((item) => item.name === "Airheads Bites"));

    const stored = JSON.parse(localStorage.getItem("fz-learned-barcodes"));
    const key = Object.keys(stored).find((item) => item.startsWith("CPR:"));
    delete stored[key].pending;
    localStorage.setItem("fz-learned-barcodes", JSON.stringify(stored));
    reloadLocalData();
    assert.equal(lookupBarcode("075656049338", "CPR").item.name, "Wrong Name");
    assert.equal(lookupBarcode("075656049338", "CPR").source, "barcode");

    barcodes = [{ code: "999000000001", WPR: "", CPR: "Oh So Jelle Pets" }];
    assert.equal(catalogNeedsRefresh("CPR"), false);
    const before = calls.filter((call) => call.action === "getCatalog").length;
    await refreshStore("CPR");
    assert.ok(calls.filter((call) => call.action === "getCatalog").length > before);
    assert.equal(lookupBarcode("075656049338", "CPR").item, null);
    assert.equal(lookupBarcode("999000000001", "CPR").item.name, "Oh So Jelle Pets");
    assert.equal(searchCatalog("CPR", "airheads").some((item) => item.name === "Airheads Bites"), false);
    setTesting({ on: false });
  });
});

describe("sheet location counts", { concurrency: false }, () => {
  const countedItems = [
    {
      name: "Dum Dum Pops",
      tickets: 20,
      perOz: 4,
      fullBin: 80,
      front: 10,
      back: 4,
      breakRoom: 2,
      howManyInFront: 0,
      weightPieces: 0,
      binPieces: 0,
      pounds: 0,
      ounces: 0,
      binQuarters: 0,
      total: 16,
    },
  ];

  test("catalog load keeps Front, Back, Break Room, and the sheet total", async () => {
    setSheetClient(async (payload) => {
      if (payload.action === "getCatalog") {
        return {
          ok: true,
          tab: "WPR - Dec 2026",
          items: countedItems,
          locations: [
            { key: "front", column: "J", name: "Front" },
            { key: "back", column: "K", name: "Back" },
            { key: "breakRoom", column: "L", name: "Break Room/Cabinent" },
          ],
          barcodes: [],
        };
      }
      return { ok: true };
    });
    await refreshStore("WPR");
    const counts = getItemSheetCounts("WPR", "Dum Dum Pops");
    assert.equal(counts.front, 10);
    assert.equal(counts.back, 4);
    assert.equal(counts.breakRoom, 2);
    assert.equal(counts.total, 16);
    assert.equal(getStoreLocations("WPR")[2].name, "Break Room/Cabinent");
  });

  test("an older script without location counts leaves the cards on this phone's session", async () => {
    setSheetClient(async (payload) => {
      if (payload.action === "getCatalog") {
        return { ok: true, tab: "WPR - Dec 2026", items: [{ name: "Dum Dum Pops", tickets: 20 }], barcodes: [] };
      }
      return { ok: true, updates: { J: 6 }, skipped: [] };
    });
    await refreshStore("WPR");
    assert.equal(getItemSheetCounts("WPR", "Dum Dum Pops"), null);
    saveCount({
      store: "WPR", section: "Front", item: "Dum Dum Pops", kind: "count", count: 6, loose: 6,
    });
    await whenSheetIdle();
    assert.equal(getItemSheetCounts("WPR", "Dum Dum Pops"), null);
    assert.equal(getCounts()[0].count, 6);
  });

  test("saving, editing, and removing stay in sync with the sheet and do not double-count", async () => {
    let front = 10;
    let back = 4;
    let breakRoom = 2;
    setSheetClient(async (payload) => {
      if (payload.action === "getCatalog") {
        return {
          ok: true,
          tab: "WPR - Dec 2026",
          items: [{
            ...countedItems[0],
            front, back, breakRoom, total: front + back + breakRoom,
          }],
          barcodes: [],
        };
      }
      if (payload.action === "applyCount") {
        const pieces = Number(payload.delta.pieces) || 0;
        if (payload.section === "Front") front += pieces;
        if (payload.section === "Back") back += pieces;
        if (payload.section === "Break Room") breakRoom += pieces;
        return {
          ok: true,
          updates: {},
          skipped: [],
          counts: {
            front, back, breakRoom,
            howManyInFront: 0, weightPieces: 0, binPieces: 0,
            pounds: 0, ounces: 0, binQuarters: 0,
            total: front + back + breakRoom,
          },
        };
      }
      return { ok: true };
    });
    await refreshStore("WPR");
    const saved = saveCount({
      store: "WPR", section: "Front", item: "Dum Dum Pops", kind: "count", count: 6, loose: 6,
    });
    assert.equal(getItemSheetCounts("WPR", "Dum Dum Pops").front, 16);
    assert.equal(getItemSheetCounts("WPR", "Dum Dum Pops").total, 22);
    await whenSheetIdle();
    assert.equal(getItemSheetCounts("WPR", "Dum Dum Pops").front, 16);
    assert.equal(getItemSheetCounts("WPR", "Dum Dum Pops").total, 22);

    saveCount({
      id: saved.id,
      store: "WPR", section: "Front", item: "Dum Dum Pops", kind: "count", count: 3, loose: 3,
    });
    await whenSheetIdle();
    assert.equal(getItemSheetCounts("WPR", "Dum Dum Pops").front, 13);
    assert.equal(getItemSheetCounts("WPR", "Dum Dum Pops").total, 19);

    removeCount(saved.id);
    await whenSheetIdle();
    assert.equal(getItemSheetCounts("WPR", "Dum Dum Pops").front, 10);
    assert.equal(getItemSheetCounts("WPR", "Dum Dum Pops").back, 4);
    assert.equal(getItemSheetCounts("WPR", "Dum Dum Pops").total, 16);

    front = 12;
    back = 9;
    await refreshStore("WPR");
    assert.equal(getItemSheetCounts("WPR", "Dum Dum Pops").front, 12);
    assert.equal(getItemSheetCounts("WPR", "Dum Dum Pops").back, 9);
    assert.equal(getItemSheetCounts("WPR", "Dum Dum Pops").total, 23);
  });

  test("Testing mode adds this phone's line on top of the sheet without changing the sheet cache", async () => {
    setSheetClient(async (payload) => {
      if (payload.action === "getCatalog") {
        return { ok: true, tab: "WPR - Dec 2026", items: countedItems, barcodes: [] };
      }
      return { ok: true };
    });
    await refreshStore("WPR");
    setTesting({ on: true });
    saveCount({
      store: "WPR", section: "Back", item: "Dum Dum Pops", kind: "count", count: 5, loose: 5,
    });
    await whenSheetIdle();
    assert.equal(getItemSheetCounts("WPR", "Dum Dum Pops").back, 4);
    assert.equal(getCounts()[0].sheetSync, "skipped");
    setTesting({ on: false });
  });
});

describe("sheet writes", { concurrency: false }, () => {
  test("counts add, replace subtracts what this phone already sent, and undo reverses it", async () => {
    const calls = recordingClient();
    const first = saveCount({
      store: "WPR",
      section: "Front",
      item: "Dum Dum Pops",
      tickets: 20,
      kind: "count",
      count: 10,
      loose: 10,
    });
    await whenSheetIdle();
    const replaced = saveCount({
      store: "WPR",
      section: "Front",
      item: "Dum Dum Pops",
      tickets: 20,
      kind: "count",
      count: 4,
      loose: 4,
    }, [first.id]);
    await whenSheetIdle();
    removeCount(replaced.id);
    await whenSheetIdle();

    const counts = calls.filter((call) => call.action === "applyCount");
    assert.equal(counts[0].delta.pieces, 10);
    assert.equal(counts[0].section, "Front");
    assert.equal(counts[1].delta.pieces, -6);
    assert.equal(counts[2].delta.pieces, -4);
    assert.equal(getCounts().length, 0);
  });

  test("a short front of the bin is queued as a negative piece count", async () => {
    const calls = recordingClient();
    saveCount({
      store: "WPR",
      section: "Front",
      item: "Samurai Sword",
      tickets: 300,
      kind: "count",
      count: -48,
      loose: 2,
      gross: 2,
      frontCount: 50,
      frontFull: false,
    });
    await whenSheetIdle();
    const job = calls.find((call) => call.action === "applyCount");
    assert.equal(job.section, "Front");
    assert.equal(job.delta.pieces, -48);
    assert.equal(Number.isNaN(job.delta.pieces), false);
    const mapped = mapCountOntoRow(
      { kind: "count", section: "Front", count: -48 },
      { J: 0 },
      job.delta,
    );
    assert.equal(mapped.updates.J, -48);
  });

  test("a count aimed at another section is queued for that section", async () => {
    const calls = recordingClient();
    saveCount({
      store: "WPR",
      section: "Back",
      item: "Dum Dum Pops",
      tickets: 20,
      kind: "count",
      count: 4,
      loose: 4,
    });
    saveCount({
      store: "WPR",
      section: "Break Room",
      item: "Dum Dum Pops",
      tickets: 20,
      kind: "count",
      count: 2,
      loose: 2,
    });
    await whenSheetIdle();
    const counts = calls.filter((call) => call.action === "applyCount");
    assert.equal(counts[0].section, "Back");
    assert.equal(counts[0].delta.pieces, 4);
    assert.equal(counts[1].section, "Break Room");
    assert.equal(counts[1].delta.pieces, 2);
    assert.deepEqual(mapCountOntoRow({ section: "Front", kind: "count", count: 4 }, {}).updates, { J: 4 });
    assert.deepEqual(mapCountOntoRow({ section: "Back", kind: "count", count: 4 }, {}).updates, { K: 4 });
    assert.deepEqual(mapCountOntoRow({ section: "Break Room", kind: "count", count: 2 }, {}).updates, { L: 2 });
  });

  test("weight in two sections is two ounce additions, not two piece columns", async () => {
    const calls = recordingClient();
    saveCount({
      store: "WPR", section: "Front", item: "Dum Dum Pops", kind: "weight", lb: 1, oz: 0,
    });
    await whenSheetIdle();
    saveCount({
      store: "CPR", section: "Back", item: "Dum Dum Pops", kind: "weight", lb: 0, oz: 4,
    });
    await whenSheetIdle();
    const counts = calls.filter((call) => call.action === "applyCount");
    assert.equal(counts[0].delta.ounces, 16);
    assert.equal(counts[0].delta.pieces, 0);
    assert.equal(counts[0].section, "Front");
    assert.equal(counts[1].delta.ounces, 4);
    assert.equal(counts[1].section, "Back");
  });

  test("a Cottleville second bin is the sum of the quarters", async () => {
    const calls = recordingClient();
    saveCount({
      store: "CPR", section: "Front", item: "Dum Dum Pops", kind: "bin", q1: 4, q2: 3,
    });
    await whenSheetIdle();
    assert.equal(calls[0].delta.quarters, 7);
    assert.equal(calls[0].delta.pieces, 0);
  });

  test("a formula cell is not treated as saved on the sheet", async () => {
    recordingClient({ formula: true });
    const saved = saveCount({
      store: "WPR", section: "Front", item: "Dum Dum Pops", kind: "count", count: 10, loose: 10,
    });
    await whenSheetIdle();
    const fresh = getCounts().find((entry) => entry.id === saved.id);
    assert.equal(fresh.sheetSync, "partial");
    assert.equal(fresh.sheetApplied.pieces, 0);
    assert.match(fresh.sheetError, /formula/i);
  });

  test("an item that is not on the tab is not retried forever", async () => {
    const calls = recordingClient({ notOnSheet: true });
    saveCount({
      store: "WPR", section: "Front", item: "Missing", kind: "count", count: 2, loose: 2,
    });
    await whenSheetIdle();
    assert.equal(calls.length, 1);
    assert.equal(getCounts()[0].sheetSync, "error");
    assert.match(getCounts()[0].sheetError, /not on WPR - Oct 2026/);
  });

  test("a barcode name missing from the loaded month tab is flagged off the list", async () => {
    setSheetClient(async (payload) => {
      if (payload.action === "getCatalog") {
        return {
          ok: true,
          tab: "WPR - Dec 2026",
          items: [{ name: "Dum Dum Pops", tickets: 20 }],
          barcodes: [{ code: "111111111111", WPR: "DC Comics Inflatable 18in Knobby Balls (4 pack)", CPR: "" }],
        };
      }
      return { ok: true };
    });
    await refreshStore("WPR");
    assert.equal(catalogInfo("WPR").tab, "WPR - Dec 2026");
    const found = lookupBarcode("111111111111", "WPR");
    assert.equal(found.item.name, "DC Comics Inflatable 18in Knobby Balls (4 pack)");
    assert.equal(found.item.offList, true);
    assert.equal(found.item.tickets, null);
  });

  test("an off-list barcode uses Guru tickets from the barcodes sheet when present", async () => {
    setSheetClient(async (payload) => {
      if (payload.action === "getCatalog") {
        return {
          ok: true,
          tab: "WPR - Dec 2026",
          items: [{ name: "Dum Dum Pops", tickets: 20 }],
          barcodes: [{
            code: "111111111111",
            WPR: "DC Comics Inflatable 18in Knobby Balls (4 pack)",
            CPR: "",
            WPRTickets: 150,
            CPRTickets: null,
          }],
        };
      }
      return { ok: true, scriptVersion: 7 };
    });
    await refreshStore("WPR");
    const found = lookupBarcode("111111111111", "WPR");
    assert.equal(found.item.offList, true);
    assert.equal(found.item.tickets, 150);
  });

  test("saving a count for a missing item remembers it on the loaded month list", async () => {
    const calls = [];
    setSheetClient(async (payload) => {
      calls.push(payload);
      if (payload.action === "getCatalog") {
        return {
          ok: true,
          tab: "WPR - Dec 2026",
          scriptVersion: 7,
          items: [{ name: "Dum Dum Pops", tickets: 20 }],
          barcodes: [],
        };
      }
      if (payload.action === "applyCount") {
        return { ok: true, added: true, tickets: 80, updates: { L: 3 }, skipped: [], scriptVersion: 7 };
      }
      return { ok: true, scriptVersion: 7 };
    });
    await refreshStore("WPR");
    saveCount({
      store: "WPR",
      section: "Break Room",
      item: "Mystery Vinyl Ball",
      tickets: 80,
      kind: "count",
      count: 3,
      loose: 3,
    });
    await whenSheetIdle();
    assert.equal(calls.some((call) => call.action === "applyCount" && call.item === "Mystery Vinyl Ball"), true);
    assert.equal(getItems("WPR").some((item) => item.name === "Mystery Vinyl Ball"), true);
    assert.equal(getCounts()[0].sheetSync, "saved");
  });

  test("an older script adds the missing item before the count", async () => {
    const calls = [];
    setSheetClient(async (payload) => {
      calls.push(payload);
      if (payload.action === "getCatalog") {
        return {
          ok: true,
          tab: "WPR - Dec 2026",
          scriptVersion: 6,
          items: [{ name: "Dum Dum Pops", tickets: 20 }],
          barcodes: [],
        };
      }
      return { ok: true, scriptVersion: 6 };
    });
    await refreshStore("WPR");
    saveCount({
      store: "WPR",
      section: "Break Room",
      item: "Mystery Vinyl Ball",
      tickets: 80,
      kind: "count",
      count: 3,
      loose: 3,
    });
    await whenSheetIdle();
    const actions = calls.filter((call) => call.action === "addItem" || call.action === "applyCount").map((call) => call.action);
    assert.deepEqual(actions, ["addItem", "applyCount"]);
    assert.equal(calls.find((call) => call.action === "addItem").ticketValue, 80);
  });

  test("a new product and its barcode are sent, and the barcode keeps its leading zeros", async () => {
    const calls = recordingClient();
    const created = addItem("CPR", { name: "Squeeze Pyramid", ticketValue: 40 });
    assert.equal(created.pending, true);
    saveBarcode("097138502094", "CPR", "Squeeze Pyramid", { pending: true });
    await whenSheetIdle();
    assert.deepEqual(calls[0], {
      action: "addItem",
      store: "CPR",
      name: "Squeeze Pyramid",
      ticketValue: 40,
    });
    assert.equal(calls[1].action, "saveBarcode");
    assert.equal(calls[1].code, "097138502094");
    assert.equal(calls[1].store, "CPR");
    assert.equal(getPendingSheetRows().items.length, 0);
    assert.equal(getPendingSheetRows().barcodes.length, 0);
  });
});

describe("pieces per 10 ounces", { concurrency: false }, () => {
  test("the rate is remembered and sent as the piece count for 10 ounces", async () => {
    const calls = recordingClient();
    const perOz = savePiecesPer10("WPR", "Princess Tiara 5in Asmt (12 in bag)", 30);
    assert.equal(perOz, 3);
    await whenSheetIdle();
    assert.equal(calls[0].action, "savePerOz");
    assert.equal(calls[0].piecesPer10, 30);
    assert.equal(calls[0].store, "WPR");
    const item = getItems("WPR").find((row) => row.name.startsWith("Princess Tiara"));
    assert.equal(item.perOz, 3);
    savePiecesPer10("WPR", "Princess Tiara 5in Asmt (12 in bag)", 20);
    await whenSheetIdle();
    assert.equal(calls.filter((call) => call.action === "savePerOz").at(-1).piecesPer10, 20);
    assert.equal(getItems("WPR").find((row) => row.name.startsWith("Princess Tiara")).perOz, 2);
    const custom = savePiecesPer10("WPR", "Princess Tiara 5in Asmt (12 in bag)", 12, 8);
    assert.equal(custom, 1.5);
    await whenSheetIdle();
    assert.equal(calls.filter((call) => call.action === "savePerOz").at(-1).ounces, 8);
  });

  test("Testing mode keeps the rate on the phone and skips the sheet", async () => {
    const calls = recordingClient();
    setTesting({ on: true });
    const perOz = savePiecesPer10("CPR", "flarp Noise Putty", 40);
    await whenSheetIdle();
    assert.equal(perOz, 4);
    assert.equal(calls.length, 0);
    assert.equal(getItems("CPR").find((row) => row.name === "flarp Noise Putty").perOz, 4);
  });
});

describe("testing mode", { concurrency: false }, () => {
  test("Testing mode blocks counts, barcodes, and new items together", async () => {
    const calls = recordingClient();
    setTesting({ on: true });
    saveCount({
      store: "WPR", section: "Front", item: "Dum Dum Pops", kind: "count", count: 8, loose: 8,
    });
    await whenSheetIdle();
    assert.equal(calls.length, 0);
    assert.equal(getCounts()[0].count, 8);
    assert.equal(getCounts()[0].sheetSync, "skipped");

    saveBarcode("097138502094", "WPR", "Squeeze Pyramid", { pending: true });
    addItem("WPR", { name: "Squeeze Pyramid", ticketValue: 40 });
    await whenSheetIdle();
    assert.equal(calls.length, 0);
    assert.equal(lookupBarcode("097138502094", "WPR").item.name, "Squeeze Pyramid");
    assert.equal(getItems("WPR").some((item) => item.name === "Squeeze Pyramid"), true);
    assert.deepEqual(getTesting(), { on: true });
  });

  test("turning testing off does not send the counts that were held back", async () => {
    const calls = recordingClient();
    setTesting({ on: true });
    saveCount({
      store: "WPR", section: "Back", item: "Dum Dum Pops", kind: "count", count: 3, loose: 3,
    });
    await whenSheetIdle();
    setTesting({ on: false });
    await whenSheetIdle();
    assert.equal(calls.length, 0);
    assert.equal(getCounts()[0].count, 3);
  });

  test("Testing mode keeps a pack size on the phone", async () => {
    const calls = recordingClient();
    setTesting({ on: true });
    assert.deepEqual(savePackSize("WPR", "Samurai Sword", 48, "bag"), { size: 48, unit: "bag" });
    await whenSheetIdle();
    assert.equal(calls.some((call) => call.action === "savePackSize"), false);
    setTesting({ on: false });
    savePackSize("WPR", "Samurai Sword", 48, "bag");
    await whenSheetIdle();
    const sent = calls.filter((call) => call.action === "savePackSize");
    assert.equal(sent.length, 1);
    assert.equal(sent[0].size, 48);
    assert.equal(sent[0].unit, "bag");
  });

  test("an old testing switch turns the single Testing mode on", () => {
    localStorage.setItem("fz-testing", JSON.stringify({ skipCounts: true, skipBarcodes: false, skipItems: false }));
    reloadLocalData();
    assert.equal(testingOn(), true);
    assert.deepEqual(getTesting(), { on: true });
    assert.deepEqual(JSON.parse(localStorage.getItem("fz-testing")), { on: true });
  });

  test("old testing switches that were all off stay off", () => {
    localStorage.setItem("fz-testing", JSON.stringify({ skipCounts: false, skipBarcodes: false, skipItems: false }));
    reloadLocalData();
    assert.equal(testingOn(), false);
    assert.deepEqual(getTesting(), { on: false });
    assert.deepEqual(JSON.parse(localStorage.getItem("fz-testing")), { on: false });
  });
});

describe("shared inner and case sizes", { concurrency: false }, () => {
  test("barcode inner and case apply to both store names", async () => {
    setSheetClient(async (payload) => {
      if (payload.action === "getCatalog") {
        return {
          ok: true,
          tab: payload.store === "CPR" ? "CPR - Dec 2026" : "WPR - Dec 2026",
          items: payload.store === "CPR"
            ? [{ name: "Silly Face Coil Spring", tickets: 30 }]
            : [{ name: "Silly face coil springs", tickets: 30 }],
          barcodes: [{
            code: "097138813374",
            WPR: "Silly face coil springs",
            CPR: "Silly Face Coil Spring",
            inner: 50,
            case: 100,
          }],
          packSizes: [{ store: "WPR", item: "Silly face coil springs", size: 12, unit: "inner" }],
        };
      }
      return { ok: true };
    });
    await refreshStore("WPR");
    assert.deepEqual(getItemPacks("WPR", "Silly face coil springs"), { bag: 50, box: 100, explicit: true });
    assert.deepEqual(getItemPacks("CPR", "Silly Face Coil Spring"), { bag: 50, box: 100, explicit: true });
  });

  test("pack sizes fall back across stores when the barcode row has no sizes", async () => {
    setSheetClient(async (payload) => {
      if (payload.action === "getCatalog") {
        return {
          ok: true,
          tab: "CPR - Dec 2026",
          items: [{ name: "Oh So Jelle Pets", tickets: 10 }],
          barcodes: [{
            code: "075656049338",
            WPR: "Oh So Jelle Taba Pets (Jellee)",
            CPR: "Oh So Jelle Pets",
          }],
          packSizes: [{ store: "WPR", item: "Oh So Jelle Taba Pets (Jellee)", inner: 12, case: 24, bag: 12, box: 24 }],
        };
      }
      return { ok: true };
    });
    await refreshStore("CPR");
    assert.deepEqual(getItemPacks("CPR", "Oh So Jelle Pets"), { bag: 12, box: 24, explicit: true });
  });

  test("saving a pack size at one store is sent with the barcode and seen at the other store", async () => {
    const calls = [];
    setSheetClient(async (payload) => {
      calls.push(payload);
      if (payload.action === "getCatalog") {
        return {
          ok: true,
          tab: "WPR - Dec 2026",
          items: [{ name: "Dum Dum Pops", tickets: 20 }],
          barcodes: [{ code: "041116023459", WPR: "Dum Dum Pops", CPR: "Dum Dum Pops" }],
          packSizes: [],
        };
      }
      return { ok: true };
    });
    await refreshStore("WPR");
    saveItemPacks("WPR", "Dum Dum Pops", 30, 300);
    await whenSheetIdle();
    const sent = calls.filter((call) => call.action === "savePackSize");
    assert.equal(sent.length, 1);
    assert.equal(sent[0].inner, 30);
    assert.equal(sent[0].case, 300);
    assert.equal(sent[0].code, "041116023459");
    assert.deepEqual(getItemPacks("CPR", "Dum Dum Pops"), { bag: 30, box: 300, explicit: true });
  });
});

describe("hand-typed count formulas", () => {
  const hand = ["=72*2-12", "=6*12-1", "=(7*4+7+36)*12", "=100+1200", "= 72 * 2 - 12", "=1.5*2"];
  const kept = ["=J2", "=K2+1", "=SUM(J2:L2)", "=ROUND(T2*(U2/4),0)", "=$K$2", "=(F2*16)+G2"];

  test("arithmetic-only formulas are counts, and a letter means keep the formula", () => {
    for (const formula of hand) {
      const body = formula.trim().slice(1);
      assert.match(body, /^[\d\s.+\-*/()]+$/);
      assert.equal(keepsCountFormula(formula), false, formula);
    }
    for (const formula of kept) {
      assert.equal(/[A-Za-z]/.test(formula.slice(1)), true);
      assert.equal(keepsCountFormula(formula), true, formula);
    }
    assert.equal(keepsCountFormula(""), false);
    assert.equal(keepsCountFormula("132"), false);
  });

  test("a new count overwrites =72*2-12 and leaves a cell reference alone", () => {
    const handMath = mapCountOntoRow(
      { kind: "count", section: "Back", count: 5 },
      { K: { value: 132, formula: "=72*2-12" } },
    );
    assert.deepEqual(handMath.updates, { K: 137 });
    assert.deepEqual(handMath.skipped, []);

    const reference = mapCountOntoRow(
      { kind: "count", section: "Back", count: 5 },
      { K: { value: 132, formula: "=J2+K2" } },
    );
    assert.deepEqual(reference.updates, {});
    assert.deepEqual(reference.skipped, [{ column: "K", reason: "formula" }]);

    const bins = mapCountOntoRow(
      { kind: "bin", q1: 4 },
      { U: { value: 4, formula: "=100+1200" } },
      { pieces: 0, ounces: 0, quarters: 4 },
    );
    assert.equal(bins.updates.U, 8);
    const protectedBin = mapCountOntoRow(
      { kind: "bin", q1: 4 },
      { U: { value: 4, formula: "=ROUND(T2*(U2/4),0)" } },
      { pieces: 0, ounces: 0, quarters: 4 },
    );
    assert.equal(protectedBin.updates.U, undefined);
    assert.equal(protectedBin.skipped[0].column, "U");
  });

  test("the Apps Script copy keeps the same cells on a new month and on a saved count", () => {
    const src = readFileSync(new URL("../apps-script/Code.gs", import.meta.url), "utf8");
    const rule = src.slice(src.indexOf("function keepsCountFormula_"), src.indexOf("function countInputFormulaMask_"));
    assert.match(rule, /\[A-Za-z\]/);
    const mask = src.slice(src.indexOf("function countInputFormulaMask_"), src.indexOf("function clearPlainCountInputs_"));
    assert.match(mask, /keepsCountFormula_/);
    const save = src.slice(src.indexOf("function mapCountOntoRow_"), src.indexOf("function numberOrZero_"));
    assert.match(save, /keepsCountFormula_\(fFormula\)/);
    assert.match(save, /keepsCountFormula_\(range\.getFormula\(\)\)/);
    assert.equal(save.includes("if (range.getFormula())"), false);
    assert.equal(save.includes("if (fFormula || gFormula)"), false);
  });
});

describe("bin item sheet", () => {
  test("the catalog reads Bin Items and can store a full bin and a front count", () => {
    const src = readFileSync(new URL("../apps-script/Code.gs", import.meta.url), "utf8");
    assert.match(src, /getSheetByName\("Bin Items"\)/);
    assert.match(src, /binItems: readBinItems_\(\)/);
    const reader = src.slice(src.indexOf("function readBinItems_"), src.indexOf("function isDoubleBin_"));
    assert.match(reader, /return \[\]/);
    assert.match(src, /action === "saveFullBin"/);
    assert.match(src, /action === "saveFrontCount"/);
    const measure = src.slice(src.indexOf("function saveMeasure_"), src.indexOf("function readBarcodes_"));
    assert.match(measure, /getFormula\(\)/);
    assert.match(src, /allowNegative/);
    assert.match(src, /getSheetByName\("Pack Sizes"\)/);
    assert.match(src, /packSizes: readPackSizes_\(\)/);
    assert.match(src, /action === "savePackSize"/);
    assert.match(src, /getSheetByName\("Quick Count Groups"\)/);
    assert.match(src, /quickGroups: readQuickGroups_\(\)/);
    assert.match(src, /var SCRIPT_VERSION = 10/);
    assert.match(src, /function ensureMonthItem_/);
    assert.match(src, /WPR Guru Tickets|WPRTickets/);
    assert.match(src, /ensureMonthItem_\(sheet, store, body\)/);
    assert.match(src, /locations: readLocations_\(sheet\)/);
    assert.match(src, /counts: readItemCounts_\(sheet, row\)/);
    assert.match(src, /front: counts.front/);
    assert.match(src, /breakRoom: counts.breakRoom/);
    assert.match(src, /action === "copyStoreName"/);
    assert.match(src, /body.perOz/);
    assert.match(src, /Pieces per inner/);
    assert.match(src, /Pieces per case/);
    assert.match(src, /function ensureBarcodePackColumns_/);
    assert.match(src, /function syncBarcodePacksFromPackSizes_/);
    assert.match(src, /tab: "Barcodes"/);
    assert.match(src, /Pieces per bag/);
    assert.match(src, /Pieces per box/);
    assert.match(src, /action === "saveQuickGroup"/);
    assert.match(src, /function splitNamePieces_/);
    const pieces = src.slice(src.indexOf("function splitNamePieces_"), src.indexOf("function findGroupRow_"));
    assert.match(pieces, /replace\(\/;\/g, ","\)/);
    assert.match(src, /"Squishmallows", "Counter"/);
    assert.match(src, /"Plush", "Counter"/);
  });
});
