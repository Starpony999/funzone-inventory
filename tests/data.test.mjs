import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  REAL_BARCODES,
  checkOk,
  clearSession,
  binFlags,
  describeEntry,
  recordedCount,
  frontNet,
  isDoubleBin,
  saveMeasure,
  expandUpcE,
  addItem,
  getCounts,
  getItems,
  legoItems,
  groupItems,
  groupForQuery,
  groupsForStore,
  getSheetStatus,
  recordScriptVersion,
  getPack,
  getPackSize,
  getItemPacks,
  resolvePacks,
  mergePackRow,
  saveItemPacks,
  describePackCount,
  getPendingSheetRows,
  itemMatchesQuery,
  lookupBarcode,
  searchCatalog,
  searchOtherStore,
  otherStoreItem,
  copyOtherStoreDetails,
  normalizeCode,
  parsePack,
  pieces,
  reloadLocalData,
  removeCount,
  resetLocalData,
  getPrefs,
  savePrefs,
  saveZoomSide,
  saveBarcode,
  saveContainer,
  saveCount,
  saveBackFull,
  savePackSize,
  setTesting,
  tareNet,
  undoBarcodeLink,
  evalCountExpr,
  backOptions,
  containerPieces,
  getBarcodeLinks,
  listContainers,
  lastContainer,
  rememberContainer,
} from "../js/data.js";

const store = new Map();
globalThis.localStorage = {
  getItem: (key) => (store.has(key) ? store.get(key) : null),
  setItem: (key, value) => store.set(key, String(value)),
  removeItem: (key) => store.delete(key),
  clear: () => store.clear(),
};

describe("catalog and barcodes", { concurrency: false }, () => {
  test("each store has the 25 September items", () => {
    assert.equal(getItems("WPR").filter((item) => !item.pending).length, 25);
    assert.equal(getItems("CPR").filter((item) => !item.pending).length, 25);
    assert.equal(getItems("nope").length, 0);
  });

  test("the six real barcodes keep their leading zeros", () => {
    const codes = REAL_BARCODES.map((row) => row.code);
    assert.deepEqual(codes, [
      "097138500717",
      "810071499326",
      "097138501967",
      "075656049338",
      "097138502094",
      "910371810538",
    ]);
    for (const code of codes) {
      assert.equal(typeof code, "string");
      assert.equal(checkOk(code), true);
    }
  });

  test("the same product matches with or without a leading zero", () => {
    const twelve = lookupBarcode("097138500717", "WPR");
    const thirteen = lookupBarcode("0097138500717", "WPR");
    const fourteen = lookupBarcode("00097138500717", "CPR");
    assert.equal(twelve.item.name, "Jumbo Playing Cards");
    assert.equal(thirteen.item.name, "Jumbo Playing Cards");
    assert.equal(fourteen.item.name, "Jumbo Playing Cards");
    assert.equal(twelve.normalized, thirteen.normalized);
    assert.equal(twelve.normalized, fourteen.normalized);
    assert.equal(twelve.source, "barcode");
  });

  test("store-specific real barcodes", () => {
    assert.equal(lookupBarcode("097138501967", "WPR").item.name, "Light Up Wireless Gaming Headphones");
    assert.equal(lookupBarcode("097138501967", "CPR").item, null);
    assert.equal(lookupBarcode("810071499326", "CPR").item.name, "Karaoke w Mic Bluetooth Speaker (wireless karaoke)");
    assert.equal(lookupBarcode("910371810538", "WPR").item.name, "Disco Lamp Lounge Monkey");
    assert.equal(lookupBarcode("910371810538", "CPR").item.name, "Disco Lamp (Lounge monkey)");
    assert.equal(lookupBarcode("097138502094", "WPR").item, null);
    assert.equal(lookupBarcode("097138502094", "CPR").item, null);
  });

  test("name search matches partial words and barcodes, and ignores mid-word hits", () => {
    const laser = searchCatalog("WPR", "laser spin");
    assert.equal(laser.length, 1);
    assert.equal(laser[0].name, "Laser Spin Top (144/bag)");
    const pouch = searchCatalog("CPR", "smarties pouch");
    assert.ok(pouch.some((item) => item.name === "Smarties 3 Tablet Pouch Bulk Asmt"));
    assert.equal(searchCatalog("WPR", "art").some((item) => /smarties/i.test(item.name)), false);
    const byCode = searchCatalog("WPR", "011206");
    assert.ok(byCode.some((item) => item.name.startsWith("Smarties")));
    assert.ok(byCode.some((item) => item.name.startsWith("Giant Smarties")));
    const offList = searchCatalog("CPR", "jelle pets");
    assert.equal(offList[0].name, "Oh So Jelle Pets");
    assert.equal(itemMatchesQuery("Laser Spin Top 1.5in Asmt", [], "1.5"), true);
    assert.equal(itemMatchesQuery(
      "Soldier Figurines 2in Asmt (Army Men) (144/bag)",
      [],
      "army men 2in",
    ), true);
    assert.equal(itemMatchesQuery(
      "Soldier Figurines 2in Asmt (Army Men) (144/bag)",
      [],
      "ARMY, men (2in)",
    ), true);
    assert.equal(itemMatchesQuery("Smarties XTreme Sour", [], "xtreme sour"), true);
    assert.equal(searchCatalog("CPR", "army men 2in").some((item) => /soldier/i.test(item.name)), false);
    assert.equal(searchCatalog("WPR", "").length, 0);
    assert.equal(searchOtherStore("WPR", "flarp").some((item) => item.name === "flarp Noise Putty"), true);
    assert.equal(searchOtherStore("CPR", "flarp").length, 0);
    assert.equal(searchOtherStore("WPR", "dum dum").some((item) => item.name === "Dum Dum Pops"), false);
    const copied = otherStoreItem("CPR", "flarp Noise Putty");
    assert.equal(copied.tickets, 400);
    assert.equal(copied.name, "flarp Noise Putty");
  });

  test("other-store suggestions wait until the current store has no matches", () => {
    assert.ok(searchCatalog("WPR", "nintendo").some((item) => item.name === "Nintendo Switch"));
    assert.ok(searchCatalog("CPR", "nintendo").some((item) => item.name === "Nintendo Switch 2"));
    assert.equal(searchOtherStore("WPR", "nintendo").length, 0);
    assert.equal(searchOtherStore("CPR", "nintendo").length, 0);
    assert.ok(searchCatalog("WPR", "laser").some((item) => /laser spin/i.test(item.name)));
    assert.ok(searchCatalog("CPR", "laser").some((item) => /laser spin/i.test(item.name)));
    assert.equal(searchOtherStore("WPR", "laser").length, 0);
    assert.equal(searchOtherStore("CPR", "laser").length, 0);
    assert.equal(searchCatalog("WPR", "flarp").length, 0);
    assert.equal(searchOtherStore("WPR", "flarp").some((item) => item.name === "flarp Noise Putty"), true);
    assert.equal(searchCatalog("CPR", "samurai").length, 0);
    assert.equal(searchOtherStore("CPR", "samurai").some((item) => item.name === "Samurai Sword"), true);
  });

  test("bin items match the store name, and a second bin is Cottleville only", () => {
    const rows = [{
      short: "Army men",
      WPR: "Soldier Figurines 2in Asmt (Army Men) (144/bag)",
      CPR: "soldier figurines 2in asmt (army men) (144/bag)",
      doubleBin: "Yes",
    }];
    assert.equal(isDoubleBin("Yes"), true);
    assert.equal(isDoubleBin(true), true);
    assert.equal(isDoubleBin("No"), false);
    assert.deepEqual(binFlags("WPR", "Soldier Figurines 2in Asmt (Army Men) (144/bag)", rows), { bin: true, doubleBin: false });
    assert.deepEqual(binFlags("CPR", "Soldier Figurines 2in Asmt (Army Men) (144/bag)", rows), { bin: true, doubleBin: true });
    assert.deepEqual(binFlags("CPR", "Dum Dum Pops", rows), { bin: false, doubleBin: false });
    assert.deepEqual(
      binFlags("WPR", "Soldier  Figurines 2in Asmt (Army Men) (144/bag)", rows),
      { bin: true, doubleBin: false },
    );
    assert.equal(recordedCount(null), null);
    assert.equal(recordedCount(""), null);
    assert.equal(recordedCount("  "), null);
    assert.equal(recordedCount(0), null);
    assert.equal(recordedCount("0"), null);
    assert.equal(recordedCount(40), 40);
  });

  test("Lego sets are every item whose name contains lego, cheapest number first", () => {
    resetLocalData();
    localStorage.setItem("fz-sheet-catalog", JSON.stringify({
      WPR: {
        tab: "WPR - Nov 2026",
        fetchedAt: Date.now(),
        items: [
          { name: "Lego 13,000", tickets: 13000 },
          { name: "Dum Dum Pops", tickets: 20 },
          { name: "LEGO Botanicals", tickets: null },
          { name: "Lego 8,000", tickets: 8000 },
        ],
      },
      CPR: {
        tab: "CPR - Nov 2026",
        fetchedAt: Date.now(),
        items: [{ name: "Lego 3,000", tickets: 3000 }],
      },
    }));
    reloadLocalData();
    assert.deepEqual(legoItems("WPR").map((item) => item.name), ["Lego 8,000", "Lego 13,000", "LEGO Botanicals"]);
    assert.deepEqual(legoItems("CPR").map((item) => item.tickets), [3000]);
    localStorage.setItem("fz-sheet-catalog", JSON.stringify({
      WPR: {
        tab: "WPR - Nov 2026",
        fetchedAt: Date.now(),
        items: [
          { name: "Monopoly Sparkle Edition", tickets: 6000 },
          { name: "Mario Celebration Monopoly", tickets: 5000 },
          { name: "opoly", tickets: 100 },
        ],
      },
    }));
    reloadLocalData();
    assert.deepEqual(groupItems("WPR", "monopoly").map((item) => item.name), [
      "Mario Celebration Monopoly",
      "Monopoly Sparkle Edition",
    ]);
    assert.equal(groupForQuery("monopoly").id, "monopoly");
    assert.equal(groupForQuery("legos").id, "lego");
    assert.equal(groupForQuery("squishmallows").id, "squish");
    assert.equal(groupForQuery("m&d").id, "melissa");
    assert.equal(groupForQuery("opoly"), null);
    localStorage.setItem("fz-sheet-catalog", JSON.stringify({
      WPR: {
        tab: "WPR - Nov 2026",
        fetchedAt: Date.now(),
        items: [
          { name: "Squishmallow 8in Dog", tickets: 2000 },
          { name: "2,000 Plush", tickets: 2000 },
          { name: "Squishmallow Plush Hoodie", tickets: 3000 },
          { name: "Melissa & Doug Elephant", tickets: 15000 },
          { name: "Melissa & Doug Dress-up shoes", tickets: 500 },
          { name: "melissa & doug Rug", tickets: 15000 },
          { name: "M&D Cheetah", tickets: 8000 },
        ],
      },
    }));
    reloadLocalData();
    assert.deepEqual(groupItems("WPR", "squish").map((item) => item.name), [
      "Squishmallow 8in Dog",
      "Squishmallow Plush Hoodie",
    ]);
    assert.deepEqual(groupItems("WPR", "melissa").map((item) => item.name), [
      "M&D Cheetah",
      "Melissa & Doug Elephant",
    ]);
    assert.deepEqual(groupItems("WPR", "plush").map((item) => item.name), ["2,000 Plush"]);
    localStorage.setItem("fz-sheet-catalog", JSON.stringify({
      WPR: {
        tab: "WPR - Nov 2026",
        fetchedAt: Date.now(),
        items: [
          { name: "Lego 13,000", tickets: 13000 },
          { name: "Lego 8,000", tickets: 8000 },
          { name: "Dum Dum Pops", tickets: 20 },
        ],
      },
    }));
    localStorage.setItem("fz-quick-groups", JSON.stringify([
      { id: "toys", label: "Toys", style: "counter", keywords: ["lego"], excludeWords: [], names: ["Dum Dum Pops"], store: "WPR" },
    ]));
    reloadLocalData();
    assert.deepEqual(groupsForStore("WPR").map((group) => group.label), ["Toys"]);
    assert.equal(groupsForStore("CPR").length, 0);
    assert.equal(groupsForStore("WPR")[0].style, "counter");
    assert.deepEqual(groupItems("WPR", "toys").map((item) => item.name), ["Lego 8,000", "Lego 13,000", "Dum Dum Pops"]);
    localStorage.setItem("fz-quick-groups", "[]");
    reloadLocalData();
    assert.equal(groupsForStore("WPR").length, 0);
    localStorage.setItem("fz-sheet-catalog", JSON.stringify({
      WPR: {
        tab: "WPR - Dec 2026",
        fetchedAt: Date.now(),
        items: [
          { name: "Super Mario Game of Life" },
          { name: "Hello Kitty Sealife 6in" },
          { name: "Game On LED light" },
          { name: "Battleship" },
          { name: "Catan" },
          { name: "Mexican Train Dominoes" },
          { name: "Light Up Wireless Gaming Headphones" },
        ],
      },
    }));
    localStorage.setItem("fz-quick-groups", JSON.stringify([
      { label: "Games", style: "Counter", keywords: "game", names: "life, throw; floor is lava", store: "Both" },
    ]));
    reloadLocalData();
    assert.equal(groupsForStore("WPR")[0].style, "counter");
    assert.deepEqual(groupItems("WPR", "games").map((item) => item.name).sort(), [
      "Game On LED light",
      "Hello Kitty Sealife 6in",
      "Super Mario Game of Life",
    ]);
    resetLocalData();
    recordScriptVersion({ ok: true, message: "Connected." });
    assert.equal(getSheetStatus().scriptVersion, 0);
    recordScriptVersion({ ok: true, scriptVersion: 2 });
    assert.equal(getSheetStatus().scriptVersion, 2);
    resetLocalData();
    assert.equal(frontNet(120, 50), 70);
    assert.equal(frontNet(30, 50), -20);
    assert.match(describeEntry({
      kind: "count", count: 70, gross: 120, frontCount: 50, frontFull: false,
    }), /Count 120 − front 50 = 70/);
  });

  test("a saved bin size stays on the phone when new items are not written", () => {
    setTesting({ skipItems: true });
    assert.equal(saveMeasure("CPR", "Dum Dum Pops", "fullBin", 400), 400);
    assert.equal(saveMeasure("CPR", "Dum Dum Pops", "frontCount", 50), 50);
    const item = getItems("CPR").find((row) => row.name === "Dum Dum Pops");
    assert.equal(item.fullBin, 400);
    assert.equal(item.frontCount, 50);
    setTesting({ skipItems: false });
  });

  test("an empty front count on the sheet is not hidden by an old answer on the phone", () => {
    resetLocalData();
    localStorage.setItem("fz-sheet-catalog", JSON.stringify({
      WPR: {
        tab: "WPR - Nov 2026",
        fetchedAt: Date.now(),
        items: [{ name: "Dum Dum Pops", tickets: 20, fullBin: 500, perOz: 1, frontCount: null }],
      },
    }));
    localStorage.setItem("fz-measures", JSON.stringify({
      fullBin: {},
      front: { "WPR:Dum Dum Pops": 50 },
      back: {},
    }));
    localStorage.setItem("fz-bin-items", JSON.stringify([
      { short: "Pops", WPR: "Dum Dum Pops", CPR: "Dum Dum Pops", doubleBin: true },
    ]));
    reloadLocalData();
    const hidden = getItems("WPR").find((row) => row.name === "Dum Dum Pops");
    assert.equal(hidden.frontCount, null);
    assert.equal(hidden.bin, true);

    localStorage.setItem("fz-sheet-catalog", JSON.stringify({
      WPR: {
        tab: "WPR - Nov 2026",
        fetchedAt: Date.now(),
        items: [{ name: "Dum Dum Pops", tickets: 20, fullBin: 500, perOz: 1, frontCount: 12 }],
      },
    }));
    reloadLocalData();
    assert.equal(getItems("WPR").find((row) => row.name === "Dum Dum Pops").frontCount, 12);

    localStorage.setItem("fz-sheet-outbox", JSON.stringify([{
      id: "pending-front",
      action: "saveFrontCount",
      store: "WPR",
      item: "Dum Dum Pops",
      pieces: 50,
    }]));
    localStorage.setItem("fz-sheet-catalog", JSON.stringify({
      WPR: {
        tab: "WPR - Nov 2026",
        fetchedAt: Date.now(),
        items: [{ name: "Dum Dum Pops", tickets: 20, fullBin: null, perOz: 1, frontCount: "  " }],
      },
    }));
    reloadLocalData();
    const pending = getItems("WPR").find((row) => row.name === "Dum Dum Pops");
    assert.equal(pending.frontCount, 50);
    assert.equal(pending.fullBin, null);
    resetLocalData();
  });

  test("CPR Oh So Jelle Pets is confirmed even though it is off the September list", () => {
    const found = lookupBarcode("075656049338", "CPR");
    assert.equal(found.item.name, "Oh So Jelle Pets");
    assert.equal(found.item.offList, true);
    assert.equal(found.item.tickets, null);
    const wpr = lookupBarcode("075656049338", "WPR");
    assert.equal(wpr.item.name, "Oh So Jelle Taba Pets (Jellee)");
    assert.equal(wpr.item.offList, undefined);
  });

  test("sample codes on the item list still resolve per store", () => {
    assert.equal(lookupBarcode("070330123451", "WPR").item.name, "Bouncy Ball 27mm Asmt (144/bag)");
    assert.equal(lookupBarcode("070330123451", "CPR").item.name, "Hi Bounce Ball 27mm (144/bag)");
    assert.equal(lookupBarcode("070330123451", "WPR").source, "sample");
  });

  test("a code with spaces or dashes normalizes to the same item", () => {
    const found = lookupBarcode("097138-500717", "WPR");
    assert.equal(found.item.name, "Jumbo Playing Cards");
  });
});

describe("normalization", { concurrency: false }, () => {
  test("code 128 text is kept and upper-cased", () => {
    assert.equal(normalizeCode("ab-12 c"), "AB12C");
  });

  test("UPC-E expands and pads to 14 digits when the check digit is valid", () => {
    const expanded = expandUpcE("01234565");
    assert.equal(expanded.length, 12);
    if (checkOk(expanded)) {
      assert.equal(normalizeCode("01234565"), expanded.padStart(14, "0"));
    }
  });
});

describe("counting math", { concurrency: false }, () => {
  test("pack size comes from the item name", () => {
    assert.deepEqual(parsePack("Giant Smarties (36/box)"), { size: 36, word: "case" });
    assert.deepEqual(parsePack("Princess Tiara 5in Asmt (12 in bag)"), { size: 12, word: "inner" });
    assert.deepEqual(parsePack("Tootsie Roll Midgees (360/bag)"), { size: 360, word: "inner" });
    assert.deepEqual(parsePack("Prize rings (24/case)"), { size: 24, word: "case" });
    assert.deepEqual(parsePack("Prize rings (12 in an inner)"), { size: 12, word: "inner" });
    assert.equal(parsePack("Dum Dum Pops"), null);
    assert.equal(parsePack("Karaoke w Mic Bluetooth Speaker (wireless karaoke)"), null);
  });

  test("weight converts pounds and ounces to pieces", () => {
    const perOz = 20 / 4.2;
    const count = pieces({ kind: "weight", lb: 1, oz: 2, perOz });
    assert.equal(count, Math.round((1 * 16 + 2) * perOz));
    assert.equal(pieces({ kind: "weight", lb: 1, oz: 0, perOz: null }), null);
  });

  test("a bin is quarters of the full-bin count", () => {
    assert.equal(pieces({ kind: "bin", q1: 1, fullBin: 490 }), Math.round(490 / 4));
    assert.equal(pieces({ kind: "bin", q1: 1, q2: 2, fullBin: 490 }), Math.round((490 * 3) / 4));
    assert.equal(pieces({ kind: "bin", q1: 4, fullBin: null }), null);
  });

  test("a name or an old sheet row still has one pack size", () => {
    assert.deepEqual(resolvePacks("Giant Smarties (36/box)", null), { bag: null, box: 36, word: "case" });
    assert.deepEqual(resolvePacks("Tootsie Roll Midgees (360/bag)", null), { bag: 360, box: null, word: "case" });
    assert.deepEqual(resolvePacks("Dum Dum Pops", { size: 48, unit: "bag" }), { bag: 48, box: null, word: "case" });
    assert.deepEqual(resolvePacks("Dum Dum Pops", { size: 48, unit: "inner" }), { bag: 48, box: null, word: "case" });
    assert.deepEqual(resolvePacks("Dum Dum Pops", { inner: 10, case: 24, explicit: true }), { bag: 10, box: 24, word: "case" });
    assert.deepEqual(
      resolvePacks("Giant Smarties (36/box)", { size: 12, unit: "bag" }),
      { bag: 12, box: 36, word: "case" },
    );
  });

  test("bag and box sizes on one item stay separate", () => {
    assert.deepEqual(
      resolvePacks("Giant Smarties (36/box)", { bag: 10, box: 24, explicit: true }),
      { bag: 10, box: 24, word: "case" },
    );
    assert.deepEqual(
      resolvePacks("Giant Smarties (36/box)", { bag: null, box: null, explicit: true }),
      { bag: null, box: null, word: "case" },
    );
    assert.equal(
      describePackCount({ bags: 2, perBag: 10, boxes: 1, perBox: 24, loose: 3, packWord: "box" }),
      "2 inners × 10 + 1 case × 24 + 3 loose",
    );
    assert.equal(
      describeEntry({ kind: "count", boxes: 2, perBox: 36, loose: 3, packWord: "box" }),
      "2 cases × 36 + 3 loose",
    );
  });

  test("an older sheet row does not wipe a second size saved on the phone", () => {
    const kept = mergePackRow(
      { bag: 10, box: 24, explicit: true },
      { store: "WPR", item: "Rings", size: 24, unit: "box" },
    );
    assert.deepEqual(kept, { bag: 10, box: 24, explicit: true });
    assert.deepEqual(
      mergePackRow(null, { store: "WPR", item: "Rings", size: 24, unit: "box" }),
      { bag: null, box: 24, explicit: false },
    );
    assert.deepEqual(
      mergePackRow(
        { bag: 10, box: 24, explicit: true },
        { store: "WPR", item: "Rings", size: 24, unit: "box", bag: 10, box: 24 },
      ),
      { bag: 10, box: 24, explicit: true },
    );
  });

  test("entry text describes the way it was counted", () => {
    assert.equal(
      describeEntry({ kind: "count", boxes: 2, perBox: 36, loose: 3, packWord: "box" }),
      "2 cases × 36 + 3 loose",
    );
    assert.match(describeEntry({ kind: "bin", q1: 2, q2: 4, fullBin: 100 }), /Half \+ Full/);
    assert.match(describeEntry({ kind: "weight", lb: 0, oz: 4, perOz: null }), /no per-oz/);
  });
});

describe("local session", { concurrency: false }, () => {
  test("learned barcodes override the sheet and survive a reload", () => {
    resetLocalData();
    const saved = saveBarcode("075656049338", "CPR", "Airheads Bites");
    assert.equal(saved.code, "075656049338");
    reloadLocalData();
    const found = lookupBarcode("075656049338", "CPR");
    assert.equal(found.source, "learned");
    assert.equal(found.item.name, "Airheads Bites");
    const stored = JSON.parse(localStorage.getItem("fz-learned-barcodes"));
    assert.equal(stored["CPR:" + saved.normalized].code, "075656049338");
  });

  test("counts add, replace, edit, and clear", () => {
    resetLocalData();
    const first = saveCount({
      store: "WPR",
      section: "Front",
      item: "Dum Dum Pops",
      tickets: 20,
      fullBin: 500,
      perOz: 20 / 4.2,
      kind: "count",
      count: 10,
      loose: 10,
    });
    const second = saveCount({
      store: "WPR",
      section: "Front",
      item: "Dum Dum Pops",
      tickets: 20,
      fullBin: 500,
      perOz: 20 / 4.2,
      kind: "count",
      count: 4,
      loose: 4,
    });
    assert.equal(getCounts().length, 2);
    const replaced = saveCount({
      store: "WPR",
      section: "Back",
      item: "Dum Dum Pops",
      tickets: 20,
      kind: "count",
      count: 7,
      loose: 7,
    }, [first.id, second.id]);
    assert.equal(replaced.section, "Back");
    assert.equal(getCounts().length, 1);
    assert.equal(getCounts()[0].count, 7);

    const edited = saveCount({
      id: replaced.id,
      kind: "weight",
      lb: 1,
      oz: 0,
    });
    assert.equal(edited.kind, "weight");
    assert.equal(edited.section, "Back");
    assert.equal(edited.count, undefined);
    assert.equal(getCounts()[0].lb, 1);

    removeCount(edited.id);
    assert.equal(getCounts().length, 0);
  });

  test("a new product is pending, linked to its barcode, and only on that store", () => {
    resetLocalData();
    assert.equal(addItem("CPR", { name: "  ", ticketValue: 10 }), null);
    assert.equal(addItem("CPR", { name: "Squeeze Pyramid", ticketValue: 1.5 }), null);
    assert.equal(addItem("CPR", { name: "Squeeze Pyramid", ticketValue: -1 }), null);
    assert.equal(addItem("nope", { name: "Squeeze Pyramid", ticketValue: 40 }), null);
    const created = addItem("CPR", { name: " Squeeze Pyramid ", ticketValue: "40" });
    assert.equal(created.name, "Squeeze Pyramid");
    assert.equal(created.tickets, 40);
    assert.equal(created.pending, true);
    assert.equal(created.fullBin, null);
    assert.equal(addItem("CPR", { name: "squeeze pyramid", ticketValue: 40 }), null);
    assert.equal(addItem("CPR", { name: "Dum Dum Pops", ticketValue: 20 }), null);
    assert.equal(getItems("CPR").some((item) => item.name === "Squeeze Pyramid"), true);
    assert.equal(getItems("WPR").some((item) => item.name === "Squeeze Pyramid"), false);

    const linked = saveBarcode("097138502094", "CPR", "Squeeze Pyramid", { pending: true });
    assert.equal(linked.code, "097138502094");
    assert.equal(linked.pending, true);
    reloadLocalData();
    const again = lookupBarcode("097138502094", "CPR");
    assert.equal(again.source, "learned");
    assert.equal(again.item.name, "Squeeze Pyramid");
    assert.equal(again.item.tickets, 40);
    assert.equal(again.item.pending, true);
    assert.equal(lookupBarcode("097138502094", "WPR").item, null);

    const pending = getPendingSheetRows();
    assert.deepEqual(pending.items, [{
      store: "CPR",
      name: "Squeeze Pyramid",
      ticketValue: 40,
      columnA: "Squeeze Pyramid",
      columnB: 40,
    }]);
    assert.deepEqual(pending.barcodes, [{
      store: "CPR",
      code: "097138502094",
      name: "Squeeze Pyramid",
    }]);

    saveCount({
      store: "CPR",
      section: "Front",
      item: "Squeeze Pyramid",
      tickets: 40,
      kind: "count",
      count: 2,
      loose: 2,
    });
    clearSession();
    reloadLocalData();
    assert.equal(getCounts().length, 0);
    assert.equal(lookupBarcode("097138502094", "CPR").item.tickets, 40);
    assert.equal(getPendingSheetRows().items.length, 1);
  });

  test("clearing the session keeps learned barcodes and custom box sizes", () => {
    resetLocalData();
    saveBarcode("12345670", "WPR", "Samurai Sword");
    savePackSize("WPR", "Samurai Sword", 6);
    saveCount({ store: "WPR", section: "Back", item: "Samurai Sword", tickets: 300, kind: "count", count: 2, loose: 2 });
    clearSession();
    reloadLocalData();
    assert.equal(getCounts().length, 0);
    assert.equal(lookupBarcode("12345670", "WPR").item.name, "Samurai Sword");
    assert.equal(getPackSize("WPR", "Samurai Sword"), 6);
    assert.deepEqual(getPack("WPR", "Samurai Sword"), { size: 6, unit: "box" });
    assert.deepEqual(savePackSize("CPR", "flarp Noise Putty", 48, "bag"), { size: 48, unit: "bag" });
    assert.deepEqual(getPack("CPR", "flarp Noise Putty"), { size: 48, unit: "bag" });
    assert.deepEqual(saveItemPacks("WPR", "Rings", 10, 24), { bag: 10, box: 24 });
    assert.deepEqual(getItemPacks("WPR", "Rings"), { bag: 10, box: 24, explicit: true });
    assert.deepEqual(saveItemPacks("CPR", "Only Bags", 15, null), { bag: 15, box: null });
    assert.equal(getPackSize("CPR", "Only Bags"), 15);
    assert.deepEqual(getPack("CPR", "Only Bags"), { size: 15, unit: "bag" });
  });

  test("adding from the other store links the barcode and keeps the other store name", () => {
    resetLocalData();
    saveBarcode("55555550", "CPR", "flarp Noise Putty");
    saveItemPacks("CPR", "flarp Noise Putty", 12, 48);
    const details = otherStoreItem("CPR", "flarp Noise Putty");
    assert.equal(details.inner, 12);
    assert.equal(details.caseSize, 48);
    assert.equal(details.barcodes.includes("55555550"), true);
    copyOtherStoreDetails("WPR", "flarp Noise Putty", details);
    assert.equal(lookupBarcode("55555550", "WPR").item.name, "flarp Noise Putty");
    assert.equal(lookupBarcode("55555550", "CPR").item.name, "flarp Noise Putty");
    assert.deepEqual(getItemPacks("WPR", "flarp Noise Putty"), { bag: 12, box: 48, explicit: true });
  });

  test("inner and case sizes are shared across stores and barcode names", () => {
    resetLocalData();
    saveItemPacks("WPR", "Silly face coil springs", 50, null);
    assert.deepEqual(getItemPacks("CPR", "Silly face coil springs"), { bag: 50, box: null, explicit: true });
    localStorage.setItem("fz-sheet-barcodes", JSON.stringify({
      rows: [{
        code: "097138813374",
        WPR: "Silly face coil springs",
        CPR: "Silly Face Coil Spring",
        inner: 50,
        case: null,
      }],
      fetchedAt: Date.now(),
    }));
    reloadLocalData();
    assert.deepEqual(getItemPacks("CPR", "Silly Face Coil Spring"), { bag: 50, box: null, explicit: true });
    saveItemPacks("CPR", "Silly Face Coil Spring", 50, 100);
    assert.deepEqual(getItemPacks("WPR", "Silly face coil springs"), { bag: 50, box: 100, explicit: true });
  });
});

describe("count math, containers, and barcode undo", () => {
  test("count boxes accept simple math", () => {
    assert.equal(evalCountExpr("3 x 6").value, 18);
    assert.equal(evalCountExpr("3*6").value, 18);
    assert.equal(evalCountExpr("18+4").value, 22);
    assert.equal(evalCountExpr("(3x6)+2").value, 20);
    assert.equal(evalCountExpr("3 × 6").value, 18);
    assert.equal(evalCountExpr("-5").value, -5);
    assert.equal(evalCountExpr("-(3x6)+2").value, -16);
    assert.equal(evalCountExpr("3 x -2").value, -6);
    assert.equal(evalCountExpr("-").ok, false);
    assert.equal(evalCountExpr("3 x").ok, false);
    assert.equal(evalCountExpr("").empty, true);
  });

  test("empty container weight is subtracted and a heavier container is refused", () => {
    const net = tareNet(3, 4, 1, 2);
    assert.equal(net.ok, true);
    assert.equal(net.lb, 2);
    assert.equal(net.oz, 2);
    assert.equal(tareNet(0, 4, 1, 0).ok, false);
    assert.equal(
      describeEntry({ kind: "weight", lb: 2, oz: 2, grossLb: 3, grossOz: 4, tareLb: 1, tareOz: 2, container: "bucket", perOz: 1 }),
      "3 lb 4 oz minus bucket 1 lb 2 oz = 2 lb 2 oz",
    );
  });

  test("a new container is remembered for that item", () => {
    resetLocalData();
    const saved = saveContainer("Bucket", 1, 2);
    assert.deepEqual(saved, { name: "Bucket", lb: 1, oz: 2 });
    assert.equal(listContainers()[0].name, "Bucket");
    rememberContainer("WPR", "Dum Dum Pops", "Bucket");
    assert.equal(lastContainer("WPR", "Dum Dum Pops"), "Bucket");
  });

  test("back containers turn quarters into pieces", () => {
    resetLocalData();
    localStorage.setItem("fz-back-containers", JSON.stringify([
      { item: "Rings", WPR: "Mood Ring", CPR: "", container: "Bucket", fullCount: 40 },
      { item: "Rings", WPR: "Mood Ring", CPR: "", container: "Tub", fullCount: null },
    ]));
    reloadLocalData();
    const options = backOptions("WPR", "Mood Ring");
    assert.deepEqual(options.map((row) => row.container), ["Bucket", "Tub"]);
    assert.equal(options[0].fullCount, 40);
    assert.equal(options[1].fullCount, null);
    assert.equal(containerPieces(40, 1), 10);
    assert.equal(containerPieces(40, 2), 20);
    assert.equal(containerPieces(40, 3), 30);
    assert.equal(containerPieces(40, 4), 40);
    assert.equal(backOptions("WPR", "Giant Smarties").length, 0);
    assert.equal(saveBackFull("WPR", "Mood Ring", "Tub", 80), 80);
    reloadLocalData();
    assert.equal(backOptions("WPR", "Mood Ring").find((row) => row.container === "Tub").fullCount, 80);
  });

  test("undo removes the phone's barcode link", () => {
    resetLocalData();
    const saved = saveBarcode("12345670", "WPR", "Samurai Sword");
    assert.equal(lookupBarcode("12345670", "WPR").item.name, "Samurai Sword");
    undoBarcodeLink(saved.linkId);
    assert.equal(lookupBarcode("12345670", "WPR").item, null);
    assert.equal(getBarcodeLinks()[0].undone, true);
  });

  test("the zoom slider side stays on the phone and does not clear the store", () => {
    resetLocalData();
    savePrefs("WPR", "Front");
    assert.equal(getPrefs().zoomSide, "right");
    saveZoomSide("left");
    assert.equal(getPrefs().zoomSide, "left");
    assert.equal(getPrefs().store, "WPR");
    assert.equal(getPrefs().section, "Front");
    savePrefs("CPR", "Back");
    assert.equal(getPrefs().zoomSide, "left");
    assert.equal(saveZoomSide("nope"), "right");
  });
});
