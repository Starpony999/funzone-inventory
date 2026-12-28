/**
 * Data layer for Fun Zone Inventory.
 *
 * The screens only talk to this file. Google Sheets is the source of truth
 * once a web app link is saved (see js/config.js and the Sheet connection
 * screen). localStorage is the offline copy: the last item list, the last
 * barcode list, the session on this phone, and anything that could not be
 * sent yet.
 *
 * Until that link is saved, the bundled September 2026 lists and the six
 * real barcodes in this file are the fallback. A pending item still needs a
 * row on that store's month tab (column A name, column B ticket value) and
 * a row on the FunZone Barcodes sheet.
 *
 * Which cells a count changes is decided only in js/sheetmap.js
 * (mapCountOntoRow). The Apps Script copy of that function writes the cells.
 *
 * Barcode strings keep their leading zeros. They are never turned into numbers.
 */

import { SCRIPT_URL } from "./config.js";
import { countSheetDelta, entryAmount, monthTabName, parseMonthTab, splitOunces } from "./sheetmap.js";

const DEFAULT_LOCATIONS = [
  { key: "front", column: "J", name: "Front" },
  { key: "back", column: "K", name: "Back" },
  { key: "breakRoom", column: "L", name: "Break Room" },
];

const COUNT_FIELDS = [
  "pounds",
  "ounces",
  "weightPieces",
  "howManyInFront",
  "front",
  "back",
  "breakRoom",
  "binPieces",
  "binQuarters",
  "total",
];

export const STORES = [
  { id: "WPR", name: "Wentzville" },
  { id: "CPR", name: "Cottleville" },
];

export const SECTIONS = ["Front", "Back", "Break Room"];

// The phone expects at least this Apps Script. Version 6 returns each item's
// current Front, Back, Break Room, and Total counts from the month tab.
// Version 7 adds a missing item to the current month tab when a count is saved.
// Version 8 writes to the named month tab, skips a negative leftover from an
// earlier month, and ignores a repeated applyCount jobId.
// Version 9 stores Pieces per inner and Pieces per case on the Barcodes tab
// and shares those sizes across WPR and CPR.
// Version 10 creates FunZone Inventory <year> when a new year starts and
// seeds each store's January tab from December of the previous year.
export const EXPECTED_SCRIPT_VERSION = 10;

export const BIN_WORDS = [
  { q: 1, word: "Quarter" },
  { q: 2, word: "Half" },
  { q: 3, word: "3-Quarters" },
  { q: 4, word: "Full" },
];

// Ticket values, full-bin counts, and pieces-per-ounce from the Sept 2026 tabs.
// barcode on an item is a sample code from the approved prototype so typing
// still works for products that do not have a real code yet. Real box codes
// live in REAL_BARCODES and are checked first.
const ITEMS = {
  WPR: [
    { name: "Bouncy Ball 27mm Asmt (144/bag)", tickets: 20, fullBin: 440, perOz: 3.0, barcode: "070330123451" },
    { name: "Bouncy Ball 45mm Asmt (50/bag)", tickets: 100, fullBin: 91, perOz: 0.6, barcode: null },
    { name: "Dum Dum Pops", tickets: 20, fullBin: 500, perOz: 20 / 4.2, barcode: "041116023459" },
    { name: "Flashlight Keychain", tickets: 60, fullBin: 296, perOz: 4.24, barcode: null },
    { name: "Giant Smarties (36/box)", tickets: 100, fullBin: 144, perOz: 0.941, barcode: "011206003210" },
    { name: "LAFFY TAFFY Bulk Asmt", tickets: 25, fullBin: 303, perOz: 3.0, barcode: "079200556143" },
    { name: "Laser Spin Top (144/bag)", tickets: 10, fullBin: 737, perOz: 100 / 4.9, barcode: null },
    { name: "Mini Skateboard (144/box)", tickets: 20, fullBin: 808, perOz: 100 / 10.5, barcode: "070330556782" },
    { name: "Princess Tiara 5in Asmt (12 in bag)", tickets: 125, fullBin: 21, perOz: null, barcode: "070330334412" },
    { name: "Rubber Pizza (50/bag)", tickets: 125, fullBin: 111, perOz: 100 / 45.2, barcode: null },
    { name: "Smarties 3 Tablet Pouch Bulk Asmt", tickets: 10, fullBin: 470, perOz: 100 / 11.1, barcode: "011206001018" },
    { name: "Smarties Candy Necklace (24/box)", tickets: 125, fullBin: 59, perOz: 1.3, barcode: "011206002404" },
    { name: "Smarties XTreme Sour", tickets: 15, fullBin: 388, perOz: 100 / 26, barcode: null },
    { name: "Tootsie Roll Midgees (360/bag)", tickets: 10, fullBin: 890, perOz: 9, barcode: "071720006304" },
    { name: "Autograph Mystery Helmets", tickets: 17000, fullBin: null, perOz: null, barcode: null },
    { name: "Beats Pro", tickets: 70000, fullBin: null, perOz: null, barcode: "190199720543" },
    { name: "Disney Fun Size Ears Keychain", tickets: 350, fullBin: null, perOz: null, barcode: "786936885019" },
    { name: "Giant Sticky Hand", tickets: 175, fullBin: null, perOz: null, barcode: null },
    { name: "Karaoke w Mic Bluetooth Speaker (wireless karaoke)", tickets: 3500, fullBin: null, perOz: null, barcode: null },
    { name: "Jumbo Playing Cards", tickets: 200, fullBin: null, perOz: null, barcode: null },
    { name: "Light Up Wireless Gaming Headphones", tickets: 3500, fullBin: null, perOz: null, barcode: null },
    { name: "Oh So Jelle Taba Pets (Jellee)", tickets: null, fullBin: null, perOz: null, barcode: null },
    { name: "Disco Lamp Lounge Monkey", tickets: 3500, fullBin: null, perOz: null, barcode: null },
    { name: "Nintendo Switch", tickets: 68000, fullBin: null, perOz: null, barcode: "045496882174" },
    { name: "Samurai Sword", tickets: 300, fullBin: null, perOz: null, barcode: null },
  ],
  CPR: [
    { name: "Airheads Bites", tickets: 550, fullBin: null, perOz: null, barcode: "073390014308" },
    { name: "Ball Popper (ozone blast) (ping pong popper)", tickets: 300, fullBin: null, perOz: null, barcode: null },
    { name: "Bouncy Balls 45mm", tickets: 100, fullBin: 100, perOz: 0.6, barcode: null },
    { name: "cheer squad streamer baton (32/bag)", tickets: 200, fullBin: null, perOz: null, barcode: "070330320015" },
    { name: "Dum Dum Pops", tickets: 20, fullBin: 490, perOz: 20 / 4.2, barcode: "041116023459" },
    { name: "eFrutti Gummi Pizza (48/box)", tickets: 125, fullBin: 140, perOz: 1.3636, barcode: "639277401226" },
    { name: "flarp Noise Putty", tickets: 400, fullBin: null, perOz: null, barcode: null },
    { name: "FUN DIP Candy Asmt (48/box)", tickets: 75, fullBin: 175, perOz: 10 / 5.1, barcode: "079200033101" },
    { name: "Giant Smarties (36/box)", tickets: 125, fullBin: 170, perOz: 49 / 53.2, barcode: "011206003210" },
    { name: "Giant Sticky hand (12/bag)", tickets: 200, fullBin: null, perOz: null, barcode: null },
    { name: "Hi Bounce Ball 27mm (144/bag)", tickets: 20, fullBin: 510, perOz: 100 / 46.6, barcode: "070330123451" },
    { name: "Laser Spin Top", tickets: 10, fullBin: 1115, perOz: 100 / 4.9, barcode: null },
    { name: "Lucky Strike Bowling (36/box)", tickets: 250, fullBin: 72, perOz: null, barcode: "070330360028" },
    { name: "Metal Handcuffs with 2 Keys 11in (12/box)", tickets: 300, fullBin: 55, perOz: null, barcode: null },
    { name: "Mini Skateboard", tickets: 20, fullBin: 1050, perOz: 100 / 10.5, barcode: "070330556782" },
    { name: "Pizza Ranch 2in Dice Asmt (Foam Dice)", tickets: 30, fullBin: 160, perOz: null, barcode: null },
    { name: "Police Badge (72/bag)", tickets: 25, fullBin: 380, perOz: 100 / 9.7, barcode: "070330987650" },
    { name: "Silly Face Coil Spring", tickets: 30, fullBin: 170, perOz: 100 / 21, barcode: null },
    { name: "Smarties 3 Tablet Pouch Bulk Asmt", tickets: 10, fullBin: 830, perOz: 100 / 11.1, barcode: "011206001018" },
    { name: "Sour Punch Twists", tickets: 25, fullBin: 390, perOz: 4.5, barcode: "041364087210" },
    { name: "Tootsie Roll Midgees (360/bag)", tickets: 10, fullBin: 1310, perOz: 9, barcode: "071720006304" },
    { name: "Karaoke w Mic Bluetooth Speaker (wireless karaoke)", tickets: 3500, fullBin: null, perOz: null, barcode: null },
    { name: "Jumbo Playing Cards", tickets: null, fullBin: null, perOz: null, barcode: null },
    { name: "Disco Lamp (Lounge monkey)", tickets: 3500, fullBin: null, perOz: null, barcode: null },
    { name: "Nintendo Switch 2", tickets: 95000, fullBin: null, perOz: null, barcode: "045496884505" },
  ],
};

// Six real barcodes. Names are trimmed so they match the catalog.
// CPR does not carry the headphones. Squeeze Pyramid is not on either list,
// so both names stay blank and the app asks which item it is.
// CPR name for 075656049338 is the confirmed "Oh So Jelle Pets". That name
// is not on the Sept 2026 CPR tab, so lookup still returns it and flags it.
export const REAL_BARCODES = [
  { code: "097138500717", WPR: "Jumbo Playing Cards", CPR: "Jumbo Playing Cards", addedBy: "Cassidy", date: "2026-10-27", notes: "Cassidy called it Jumbo Cards; CPR has no ticket value in Sept 2026" },
  { code: "810071499326", WPR: "Karaoke w Mic Bluetooth Speaker (wireless karaoke)", CPR: "Karaoke w Mic Bluetooth Speaker (wireless karaoke)", addedBy: "Cassidy", date: "2026-10-27", notes: "" },
  { code: "097138501967", WPR: "Light Up Wireless Gaming Headphones", CPR: "", addedBy: "Cassidy", date: "2026-10-27", notes: "Not carried at CPR" },
  { code: "075656049338", WPR: "Oh So Jelle Taba Pets (Jellee)", CPR: "Oh So Jelle Pets", addedBy: "Cassidy", date: "2026-10-27", notes: "CPR name confirmed as Oh So Jelle Pets; not on the Sept 2026 CPR tab" },
  { code: "097138502094", WPR: "", CPR: "", addedBy: "Cassidy", date: "2026-10-27", notes: "Squeeze Pyramid is not on either store list yet" },
  { code: "910371810538", WPR: "Disco Lamp Lounge Monkey", CPR: "Disco Lamp (Lounge monkey)", addedBy: "Cassidy", date: "2026-10-27", notes: "Sheet had a trailing space on the WPR name; stored trimmed so it matches the item" },
];

const KEYS = {
  learned: "fz-learned-barcodes",
  session: "fz-session",
  packs: "fz-pack-sizes",
  prefs: "fz-prefs",
  added: "fz-added-items",
  testing: "fz-testing",
  connection: "fz-sheet-connection",
  catalog: "fz-sheet-catalog",
  barcodes: "fz-sheet-barcodes",
  outbox: "fz-sheet-outbox",
  status: "fz-sheet-status",
  perOz: "fz-per-oz",
  binItems: "fz-bin-items",
  measures: "fz-measures",
  containers: "fz-containers",
  backContainers: "fz-back-containers",
  lastContainer: "fz-last-container",
  barcodeLinks: "fz-barcode-links",
  quickGroups: "fz-quick-groups",
};

const mem = {
  learned: null,
  session: null,
  packs: null,
  added: null,
  catalog: null,
  barcodes: undefined,
  outbox: null,
  perOz: null,
  binItems: undefined,
  measures: null,
  containers: null,
  backContainers: null,
  links: null,
  quickGroups: null,
};

const ZERO_AMOUNT = { pieces: 0, ounces: 0, quarters: 0 };
let sheetClient = null;
let chain = Promise.resolve();
let pumping = false;

function readJSON(key, fallback) {
  try {
    const raw = globalThis.localStorage?.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed == null ? fallback : parsed;
  } catch {
    return fallback;
  }
}

function writeJSON(key, value) {
  try {
    globalThis.localStorage?.setItem(key, JSON.stringify(value));
  } catch {
    // Private mode or a full disk. The in-memory copy still works until reload.
  }
}

function readLearned() {
  if (mem.learned == null) mem.learned = readJSON(KEYS.learned, {});
  return mem.learned;
}

function readSession() {
  if (mem.session == null) {
    const saved = readJSON(KEYS.session, null);
    mem.session = saved && Array.isArray(saved.entries)
      ? { nextId: Number(saved.nextId) || 1, entries: saved.entries }
      : { nextId: 1, entries: [] };
  }
  return mem.session;
}

function readPacks() {
  if (mem.packs == null) mem.packs = readJSON(KEYS.packs, {});
  return mem.packs;
}

function readAdded() {
  if (mem.added == null) {
    const saved = readJSON(KEYS.added, {});
    mem.added = {
      WPR: Array.isArray(saved.WPR) ? saved.WPR : [],
      CPR: Array.isArray(saved.CPR) ? saved.CPR : [],
    };
  }
  return mem.added;
}

function readCatalog() {
  if (mem.catalog == null) mem.catalog = readJSON(KEYS.catalog, {});
  return mem.catalog;
}

function readBarcodeCache() {
  if (mem.barcodes === undefined) {
    const raw = globalThis.localStorage?.getItem(KEYS.barcodes);
    const saved = raw ? readJSON(KEYS.barcodes, null) : null;
    mem.barcodes = saved && Array.isArray(saved.rows) ? saved : null;
  }
  return mem.barcodes;
}

function readOutbox() {
  if (mem.outbox == null) {
    const saved = readJSON(KEYS.outbox, []);
    mem.outbox = Array.isArray(saved) ? saved : [];
  }
  return mem.outbox;
}

function writeOutbox(jobs) {
  mem.outbox = jobs;
  writeJSON(KEYS.outbox, jobs);
}

function sheetCount(value) {
  if (value == null || value === "") return null;
  if (typeof value === "boolean") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function hasSheetCounts(item) {
  if (!item || typeof item !== "object") return false;
  if (item.sheetCounts === true) return true;
  return COUNT_FIELDS.some((key) => item[key] != null && item[key] !== "");
}

function sheetCountFields(item) {
  if (!hasSheetCounts(item)) return { sheetCounts: false };
  const counts = { sheetCounts: true };
  for (const key of COUNT_FIELDS) counts[key] = sheetCount(item[key]) ?? 0;
  return counts;
}

function sheetItems(store) {
  const block = readCatalog()[store];
  if (!block || !Array.isArray(block.items)) return null;
  return block.items.map((item) => ({
    name: String(item.name || "").trim(),
    tickets: item.tickets == null || item.tickets === "" ? null : Number(item.tickets),
    fullBin: recordedCount(item.fullBin),
    perOz: item.perOz > 0 ? Number(item.perOz) : null,
    barcode: item.barcode || null,
    frontCount: recordedCount(item.frontCount),
    ...sheetCountFields(item),
  })).filter((item) => item.name);
}

function normalizeLocations(rows) {
  if (!Array.isArray(rows) || !rows.length) return DEFAULT_LOCATIONS.map((row) => ({ ...row }));
  const byKey = new Map();
  for (const row of rows) {
    const key = row && (row.key === "back" || row.key === "breakRoom" || row.key === "front") ? row.key : "";
    if (!key) continue;
    const fallback = DEFAULT_LOCATIONS.find((item) => item.key === key);
    const name = String(row.name || "").trim() || fallback.name;
    byKey.set(key, { key, column: fallback.column, name });
  }
  return DEFAULT_LOCATIONS.map((row) => byKey.get(row.key) || { ...row });
}

export function getStoreLocations(store) {
  const block = readCatalog()[store];
  return normalizeLocations(block && block.locations);
}

function catalogItem(store, name) {
  const block = readCatalog()[store];
  if (!block || !Array.isArray(block.items)) return null;
  const wanted = String(name || "").trim().toLowerCase();
  if (!wanted) return null;
  return block.items.find((item) => String(item.name || "").trim().toLowerCase() === wanted) || null;
}

function writeCatalog() {
  mem.catalog = readCatalog();
  writeJSON(KEYS.catalog, mem.catalog);
}

function recomputeItemTotal(item) {
  item.total = (Number(item.weightPieces) || 0)
    + (Number(item.howManyInFront) || 0)
    + (Number(item.front) || 0)
    + (Number(item.back) || 0)
    + (Number(item.breakRoom) || 0)
    + (Number(item.binPieces) || 0);
}

function applyCountsToItem(item, counts) {
  if (!item || !counts || typeof counts !== "object") return false;
  let changed = false;
  for (const key of COUNT_FIELDS) {
    if (counts[key] == null || counts[key] === "") continue;
    const next = sheetCount(counts[key]);
    if (next == null) continue;
    item[key] = next;
    changed = true;
  }
  if (changed) item.sheetCounts = true;
  return changed;
}

function applyUpdatesToItem(item, updates) {
  if (!item || !updates || typeof updates !== "object") return false;
  if (!hasSheetCounts(item)) return false;
  let changed = false;
  if (updates.J != null) { item.front = sheetCount(updates.J) ?? 0; changed = true; }
  if (updates.K != null) { item.back = sheetCount(updates.K) ?? 0; changed = true; }
  if (updates.L != null) { item.breakRoom = sheetCount(updates.L) ?? 0; changed = true; }
  if (updates.F != null) { item.pounds = sheetCount(updates.F) ?? 0; changed = true; }
  if (updates.G != null) { item.ounces = sheetCount(updates.G) ?? 0; changed = true; }
  if (updates.U != null) { item.binQuarters = sheetCount(updates.U) ?? 0; changed = true; }
  if (changed) {
    if (item.perOz > 0) {
      const ounces = (Number(item.pounds) || 0) * 16 + (Number(item.ounces) || 0);
      item.weightPieces = Math.round(ounces * Number(item.perOz));
    }
    if (item.fullBin > 0) {
      item.binPieces = Math.round(Number(item.fullBin) * (Number(item.binQuarters) || 0) / 4);
    }
    recomputeItemTotal(item);
  }
  return changed;
}

function nudgeItemCounts(item, section, delta) {
  if (!item || !hasSheetCounts(item) || !delta) return false;
  const pieces = Number(delta.pieces) || 0;
  const ounces = Number(delta.ounces) || 0;
  const quarters = Number(delta.quarters) || 0;
  if (!pieces && !ounces && !quarters) return false;
  if (pieces) {
    if (section === "Front") item.front = (Number(item.front) || 0) + pieces;
    else if (section === "Back") item.back = (Number(item.back) || 0) + pieces;
    else if (section === "Break Room") item.breakRoom = (Number(item.breakRoom) || 0) + pieces;
  }
  if (ounces) {
    const nextOz = Math.max(0, (Number(item.pounds) || 0) * 16 + (Number(item.ounces) || 0) + ounces);
    const split = splitOunces(nextOz);
    item.pounds = split.lb;
    item.ounces = split.oz;
    if (item.perOz > 0) item.weightPieces = Math.round(nextOz * Number(item.perOz));
  }
  if (quarters) {
    item.binQuarters = Math.max(0, (Number(item.binQuarters) || 0) + quarters);
    if (item.fullBin > 0) item.binPieces = Math.round(Number(item.fullBin) * item.binQuarters / 4);
  }
  recomputeItemTotal(item);
  item.sheetCounts = true;
  return true;
}

function nudgeCatalogCounts(store, name, section, delta) {
  const item = catalogItem(store, name);
  if (!nudgeItemCounts(item, section, delta)) return;
  writeCatalog();
}

function overlayPendingCounts(store) {
  const block = readCatalog()[store];
  if (!block || !Array.isArray(block.items)) return;
  if (!block.items.some((item) => hasSheetCounts(item))) return;
  let changed = false;
  for (const job of readOutbox()) {
    if (job.action !== "applyCount" || job.store !== store) continue;
    if (nudgeItemCounts(catalogItem(store, job.item), job.section, job.delta)) changed = true;
  }
  if (changed) writeCatalog();
}

export function getItemSheetCounts(store, itemName) {
  const item = getItems(store).find((row) => row.name.toLowerCase() === String(itemName || "").trim().toLowerCase());
  if (!item || !item.sheetCounts) return null;
  const counts = { sheetCounts: true };
  for (const key of COUNT_FIELDS) counts[key] = Number(item[key]) || 0;
  return counts;
}

function readPerOzMap() {
  if (mem.perOz == null) mem.perOz = readJSON(KEYS.perOz, {});
  return mem.perOz;
}

function withSavedPerOz(store, items) {
  const saved = readPerOzMap();
  return items.map((item) => {
    const perOz = saved[store + ":" + item.name];
    if (perOz > 0) return { ...item, perOz };
    return item;
  });
}

function readBinItems() {
  if (mem.binItems === undefined) {
    const saved = readJSON(KEYS.binItems, []);
    mem.binItems = Array.isArray(saved) ? saved : [];
  }
  return mem.binItems;
}

function applyBinItems(rows) {
  mem.binItems = Array.isArray(rows) ? rows : [];
  writeJSON(KEYS.binItems, mem.binItems);
}

function withBinFlags(store, items) {
  const rows = readBinItems();
  return items.map((item) => ({ ...item, ...binFlags(store, item.name, rows) }));
}

function readMeasures() {
  if (mem.measures == null) {
    const saved = readJSON(KEYS.measures, {});
    mem.measures = {
      fullBin: saved.fullBin && typeof saved.fullBin === "object" ? saved.fullBin : {},
      front: saved.front && typeof saved.front === "object" ? saved.front : {},
      back: saved.back && typeof saved.back === "object" ? saved.back : {},
    };
  }
  return mem.measures;
}

function measurePending(store, field, name) {
  const action = field === "fullBin" ? "saveFullBin" : "saveFrontCount";
  return readOutbox().some((job) => job.action === action && job.store === store && job.item === name);
}

function withSavedMeasures(store, items) {
  const saved = readMeasures();
  // A loaded month tab is the source of truth. An empty column I or T on that
  // tab is empty, even if this phone answered the question before. The phone's
  // copy is used while the sheet isn't loaded, while Testing is holding the
  // write, or while that write is still waiting to be sent.
  const sheetBacked = catalogInfo(store).source === "sheet";
  const keepLocal = !sheetBacked || testingOn();
  return items.map((item) => {
    const key = store + ":" + item.name;
    const next = {
      ...item,
      fullBin: recordedCount(item.fullBin),
      frontCount: recordedCount(item.frontCount),
    };
    const localFull = recordedCount(saved.fullBin[key]);
    const localFront = recordedCount(saved.front[key]);
    if (localFull && (keepLocal || measurePending(store, "fullBin", item.name))) next.fullBin = localFull;
    if (localFront && (keepLocal || measurePending(store, "frontCount", item.name))) next.frontCount = localFront;
    return next;
  });
}

function storeItems(store) {
  const fromSheet = sheetItems(store);
  const catalog = fromSheet || (ITEMS[store] || []).map((item) => ({ ...item }));
  const names = new Set(catalog.map((item) => item.name.toLowerCase()));
  const extras = (readAdded()[store] || []).filter((item) => item?.name && !names.has(item.name.toLowerCase()));
  return withBinFlags(store, withSavedMeasures(store, withSavedPerOz(store, [...catalog, ...extras])));
}

function cachedBarcodeRows() {
  const saved = readBarcodeCache();
  return saved && Array.isArray(saved.rows) ? saved.rows : null;
}

function testingSavedOn(saved) {
  if (!saved || typeof saved !== "object") return false;
  if (typeof saved.on === "boolean") return saved.on;
  // Older phones stored three separate switches. Any one of them on means
  // Testing mode should be fully on, so a half-on phone is not left writing
  // some sheet changes and holding others.
  return !!(saved.skipCounts || saved.skipBarcodes || saved.skipItems);
}

function persistTesting(on) {
  writeJSON(KEYS.testing, { on: !!on });
}

export function getTesting() {
  const saved = readJSON(KEYS.testing, {});
  const on = testingSavedOn(saved);
  if (saved && typeof saved === "object" && typeof saved.on !== "boolean"
    && (saved.skipCounts != null || saved.skipBarcodes != null || saved.skipItems != null)) {
    persistTesting(on);
  }
  return { on };
}

export function setTesting(value = {}) {
  const on = typeof value === "boolean" ? value : !!(value && value.on);
  persistTesting(on);
  return getTesting();
}

export function testingOn() {
  return getTesting().on;
}

export function getConnection() {
  const saved = readJSON(KEYS.connection, {});
  const savedUrl = String(saved.url || "").trim();
  const url = savedUrl || String(SCRIPT_URL || "").trim();
  const pin = String(saved.pin || "");
  return { url, pin, configured: url.length > 0, fromPhone: savedUrl.length > 0 };
}

export function saveConnection({ url, pin } = {}) {
  writeJSON(KEYS.connection, {
    url: String(url || "").trim(),
    pin: String(pin ?? ""),
  });
  queueUnsynced();
  return getConnection();
}

export function getSheetStatus() {
  const saved = readJSON(KEYS.status, {});
  const version = saved.scriptVersion;
  return {
    error: saved.error || "",
    message: saved.message || "",
    tab: saved.tab || "",
    okAt: saved.okAt || null,
    scriptVersion: version == null || version === "" ? null : Number(version),
  };
}

// A reply with no scriptVersion is an older deployment. A failed request
// that never reached the script does not change what we already know.
export function recordScriptVersion(data) {
  if (!data || typeof data !== "object") return getSheetStatus().scriptVersion;
  if (Object.prototype.hasOwnProperty.call(data, "scriptVersion")) {
    const version = Number(data.scriptVersion);
    setSheetStatus({ scriptVersion: Number.isFinite(version) ? version : 0 });
  } else if (data.ok !== false) {
    setSheetStatus({ scriptVersion: 0 });
  }
  return getSheetStatus().scriptVersion;
}

function setSheetStatus(partial) {
  writeJSON(KEYS.status, { ...getSheetStatus(), ...partial });
}

export function setSheetClient(client) {
  sheetClient = client;
}

export function sheetEnabled() {
  return !!sheetClient || getConnection().configured;
}

function makeId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function jobKey(job) {
  if (job.action === "addItem") return "add:" + job.store + ":" + job.name;
  if (job.action === "saveBarcode") return "bar:" + job.store + ":" + job.code + ":" + job.name;
  if (job.action === "savePerOz") return "peroz:" + job.store + ":" + job.item;
  if (job.action === "saveFullBin" || job.action === "saveFrontCount") {
    return "measure:" + job.action + ":" + job.store + ":" + job.item;
  }
  if (job.action === "savePackSize") return "pack:" + packJobKey(job.item);
  if (job.action === "saveContainer") return "container:" + String(job.name || "").toLowerCase();
  if (job.action === "saveBackFull") return "backfull:" + job.store + ":" + job.item + ":" + job.container;
  if (job.action === "undoBarcode") return "undo:" + job.store + ":" + job.code;
  return "job:" + job.id;
}

function publicPayload(action, body) {
  const payload = { action };
  for (const [key, value] of Object.entries(body || {})) {
    if (key === "action" || key === "id" || key === "entryId" || key === "undo" || key === "linkId") continue;
    payload[key] = value;
  }
  if (action === "applyCount" && body && body.id && !payload.jobId) payload.jobId = body.id;
  return payload;
}

async function sheetRequest(action, body) {
  const payload = publicPayload(action, body);
  let data;
  if (sheetClient) {
    data = await sheetClient(payload);
  } else {
    const conn = getConnection();
    if (!conn.configured) {
      const err = new Error("Google Sheet is not connected yet.");
      err.code = "not-configured";
      throw err;
    }
    let text = "";
    try {
      const response = await fetch(conn.url, {
        method: "POST",
        redirect: "follow",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({ ...payload, pin: conn.pin }),
      });
      text = await response.text();
    } catch {
      const err = new Error("Couldn't reach the sheet. Check the link, and that the script is deployed as Anyone.");
      err.code = "offline";
      throw err;
    }
    try {
      data = JSON.parse(text);
    } catch {
      const err = new Error("That link didn't answer with sheet data. Check the web app URL.");
      err.code = "bad-response";
      throw err;
    }
  }
  recordScriptVersion(data);
  if (!data || data.ok === false) {
    const err = new Error(data?.message || data?.error || "The sheet didn't accept that.");
    err.code = data?.error || "sheet-error";
    throw err;
  }
  // A later success means the script is reachable again. Reload the month
  // list if the last attempt failed. getCatalog itself is that reload.
  if (action !== "getCatalog" && getSheetStatus().error) notifySheetRecovered();
  return data;
}

let sheetRecovered = null;

export function onSheetRecovered(fn) {
  sheetRecovered = typeof fn === "function" ? fn : null;
}

function notifySheetRecovered() {
  if (!sheetRecovered) return;
  try {
    sheetRecovered();
  } catch {
    // A bad handler must not fail the request that just succeeded.
  }
}

function isPermanent(err) {
  return err?.code === "not-on-sheet" || err?.code === "unknown-action";
}

function schedulePump() {
  chain = chain.then(() => pumpAll()).catch(() => {});
  return chain;
}

export function whenSheetIdle() {
  return chain;
}

async function pumpAll() {
  if (pumping) return;
  pumping = true;
  try {
    for (;;) {
      const box = readOutbox();
      if (!box.length) break;
      const job = box[0];
      try {
        const result = await sheetRequest(job.action, job);
        const current = readOutbox();
        if (current[0] && current[0].id === job.id) current.shift();
        else {
          const index = current.findIndex((item) => item.id === job.id);
          if (index >= 0) current.splice(index, 1);
        }
        writeOutbox(current);
        markJobDone(job, result);
      } catch (err) {
        markJobFailed(job, err);
        if (!isPermanent(err)) break;
        const current = readOutbox();
        const index = current.findIndex((item) => item.id === job.id);
        if (index >= 0) current.splice(index, 1);
        writeOutbox(current);
      }
    }
  } finally {
    pumping = false;
  }
}

function markEntry(entryId, sync, extra) {
  if (entryId == null) return;
  const session = readSession();
  const entry = session.entries.find((item) => item.id === entryId);
  if (!entry) return;
  entry.sheetSync = sync;
  if (extra) Object.assign(entry, extra);
  writeJSON(KEYS.session, session);
}

function scriptCanAutoAdd() {
  const version = getSheetStatus().scriptVersion;
  return version != null && version >= 7;
}

function rememberCountedItem(store, name, tickets, barcode) {
  const trimmed = String(name || "").trim();
  if (!trimmed || (store !== "WPR" && store !== "CPR")) return;
  const catalog = readCatalog();
  const block = catalog[store];
  if (!block || !Array.isArray(block.items)) return;
  const existing = block.items.find((item) => String(item.name || "").trim().toLowerCase() === trimmed.toLowerCase());
  if (existing) {
    if (existing.tickets == null && tickets != null) existing.tickets = tickets;
    writeCatalog();
    return;
  }
  block.items.push({
    name: trimmed,
    tickets: tickets == null ? null : tickets,
    fullBin: null,
    perOz: null,
    barcode: barcode || null,
  });
  writeCatalog();
}

function ensureSheetItem(store, name, tickets, barcode) {
  if (!sheetEnabled() || testingOn()) return;
  const trimmed = String(name || "").trim();
  if (!trimmed) return;
  if (catalogItem(store, trimmed)) return;
  rememberCountedItem(store, trimmed, tickets, barcode);
  if (scriptCanAutoAdd()) return;
  const ticketValue = wholeTickets(tickets);
  if (ticketValue == null) return;
  enqueue({
    action: "addItem",
    store,
    name: trimmed,
    ticketValue,
  });
}

function applyCountResult(job, result) {
  rememberCountedItem(job.store, job.item, result && result.tickets, job.code);
  const item = catalogItem(job.store, job.item);
  if (!item) return;
  const payload = result || {};
  const applied = payload.counts
    ? applyCountsToItem(item, payload.counts)
    : applyUpdatesToItem(item, payload.updates);
  if (applied) writeCatalog();
  overlayPendingCounts(job.store);
}

function markJobDone(job, result) {
  if (job.action === "applyCount") {
    reconcileCount(job, result || {});
    applyCountResult(job, result || {});
  }
  if (job.action === "addItem") clearItemPending(job.store, job.name);
  if (job.action === "saveBarcode") {
    clearBarcodePending(job.store, job.code);
    noteBarcodeSynced(job.linkId, result);
  }
  const status = getSheetStatus();
  setSheetStatus({ error: "", message: status.tab ? status.message : "", okAt: Date.now() });
}

function reconcileCount(job, result) {
  const session = readSession();
  const entry = session.entries.find((item) => item.id === job.entryId);
  const skipped = Array.isArray(result.skipped) ? result.skipped : [];
  if (entry && entry.sheetApplied && job.delta) {
    const skipPiece = skipped.some((item) => item.column === "J" || item.column === "K" || item.column === "L" || item.reason === "unknown section");
    const skipWeight = skipped.some((item) => item.column === "F" || item.column === "G");
    const skipBin = skipped.some((item) => item.column === "U");
    if (skipPiece) entry.sheetApplied.pieces -= Number(job.delta.pieces) || 0;
    if (skipWeight) entry.sheetApplied.ounces -= Number(job.delta.ounces) || 0;
    if (skipBin) entry.sheetApplied.quarters -= Number(job.delta.quarters) || 0;
    entry.sheetSync = skipped.length ? "partial" : "saved";
    entry.sheetError = skipped.length
      ? "A formula is in that cell, so the sheet was left alone."
      : "";
  } else if (entry) {
    entry.sheetSync = "saved";
  }
  writeJSON(KEYS.session, session);
}

function markJobFailed(job, err) {
  if (job.action === "applyCount" && isPermanent(err)) {
    const session = readSession();
    const entry = session.entries.find((item) => item.id === job.entryId);
    if (entry && entry.sheetApplied && job.delta) {
      entry.sheetApplied = {
        pieces: (Number(entry.sheetApplied.pieces) || 0) - (Number(job.delta.pieces) || 0),
        ounces: (Number(entry.sheetApplied.ounces) || 0) - (Number(job.delta.ounces) || 0),
        quarters: (Number(entry.sheetApplied.quarters) || 0) - (Number(job.delta.quarters) || 0),
      };
      entry.sheetSync = "error";
      entry.sheetError = err.message;
      writeJSON(KEYS.session, session);
    }
    if (job.delta) {
      nudgeCatalogCounts(job.store, job.item, job.section, {
        pieces: -(Number(job.delta.pieces) || 0),
        ounces: -(Number(job.delta.ounces) || 0),
        quarters: -(Number(job.delta.quarters) || 0),
      });
    }
  } else if (job.entryId != null) {
    markEntry(job.entryId, "queued", { sheetError: err.message || "" });
  }
  setSheetStatus({ error: err.code || "offline", message: err.message || "Couldn't reach the sheet." });
}

function enqueue(job) {
  const box = readOutbox();
  const record = { id: makeId(), ...job };
  const key = jobKey(record);
  if (job.action !== "applyCount") {
    const existing = box.find((item) => jobKey(item) === key);
    if (existing) {
      if (job.action === "savePerOz") existing.piecesPer10 = job.piecesPer10;
      if (job.action === "saveFullBin" || job.action === "saveFrontCount") existing.pieces = job.pieces;
      if (job.action === "savePackSize") {
        existing.size = job.size;
        existing.unit = job.unit;
        existing.bag = job.bag;
        existing.box = job.box;
        existing.inner = job.inner;
        existing.case = job.case;
        existing.code = job.code;
        existing.item = job.item;
        existing.store = job.store;
        existing.clear = !!job.clear;
      }
      if (job.action === "saveContainer") {
        existing.lb = job.lb;
        existing.oz = job.oz;
      }
      if (job.action === "saveBackFull") existing.pieces = job.pieces;
      writeOutbox(box);
      schedulePump();
      return;
    }
  }
  if (record.action === "applyCount") record.jobId = record.id;
  box.push(record);
  writeOutbox(box);
  schedulePump();
}

function clearItemPending(store, name) {
  const added = readAdded();
  const list = added[store] || [];
  for (const item of list) {
    if (item.name === name) delete item.pending;
  }
  writeJSON(KEYS.added, added);
}

function clearBarcodePending(store, code) {
  const learned = readLearned();
  const normalized = normalizeCode(code);
  const row = learned[store + ":" + normalized];
  if (row) {
    delete row.pending;
    writeJSON(KEYS.learned, learned);
  }
}

// The barcode sheet is the source of truth once a phone save has synced.
// Pending rows are still waiting to be written, so they stay.
function dropSyncedLearned() {
  const learned = readLearned();
  let changed = false;
  for (const key of Object.keys(learned)) {
    if (!learned[key] || learned[key].pending) continue;
    delete learned[key];
    changed = true;
  }
  if (!changed) return;
  mem.learned = learned;
  writeJSON(KEYS.learned, learned);
}

function queueUnsynced() {
  if (!sheetEnabled() || testingOn()) return;
  const box = readOutbox();
  const keys = new Set(box.map(jobKey));
  for (const item of getPendingSheetRows().items) {
    const job = { action: "addItem", store: item.store, name: item.name, ticketValue: item.ticketValue };
    const key = jobKey(job);
    if (keys.has(key)) continue;
    box.push({ id: makeId(), ...job });
    keys.add(key);
  }
  for (const row of getPendingSheetRows().barcodes) {
    const job = {
      action: "saveBarcode",
      code: row.code,
      store: row.store,
      name: row.name,
      notes: "New product",
    };
    const key = jobKey(job);
    if (keys.has(key)) continue;
    box.push({ id: makeId(), ...job });
    keys.add(key);
  }
  writeOutbox(box);
  if (box.length) schedulePump();
}

function applyCatalog(store, payload) {
  const catalog = readCatalog();
  catalog[store] = {
    tab: payload.tab || "",
    items: Array.isArray(payload.items) ? payload.items : [],
    locations: Array.isArray(payload.locations) ? payload.locations : null,
    fetchedAt: Date.now(),
  };
  mem.catalog = catalog;
  writeJSON(KEYS.catalog, catalog);
  overlayPendingCounts(store);
  dropPriorMonthEntries();
}

function applyBarcodes(rows) {
  mem.barcodes = { rows, fetchedAt: Date.now() };
  writeJSON(KEYS.barcodes, mem.barcodes);
  applyBarcodePacks(rows);
}

const refreshInflight = new Map();

const catalogInflight = new Map();

// Load one store's item names without switching the store she is counting in.
export async function ensureStoreCatalog(store) {
  if (store !== "WPR" && store !== "CPR") return { ok: false, reason: "bad-store" };
  if (catalogInfo(store).source === "sheet") return { ok: true, cached: true };
  if (!sheetEnabled()) return { ok: false, reason: "not-configured" };
  if (catalogInflight.has(store)) return catalogInflight.get(store);
  const job = sheetRequest("getCatalog", { store }).then((data) => {
    applyCatalog(store, data);
    if (Array.isArray(data.barcodes)) applyBarcodes(data.barcodes);
    if (Array.isArray(data.binItems)) applyBinItems(data.binItems);
    if (Array.isArray(data.packSizes)) applyPackSizes(data.packSizes);
    if (Array.isArray(data.backContainers)) applyBackContainers(data.backContainers);
    return { ok: true };
  }).catch((err) => ({ ok: false, message: err?.message || "Couldn't load that store." }));
  catalogInflight.set(store, job);
  job.finally(() => catalogInflight.delete(store));
  return job;
}

export async function refreshStore(store) {
  if (store !== "WPR" && store !== "CPR") return { ok: false, reason: "bad-store" };
  if (!sheetEnabled()) return { ok: false, reason: "not-configured" };
  if (refreshInflight.has(store)) return refreshInflight.get(store);
  const job = refreshStoreNow(store).finally(() => refreshInflight.delete(store));
  refreshInflight.set(store, job);
  return job;
}

async function refreshStoreNow(store) {
  try {
    const data = await sheetRequest("getCatalog", { store });
    applyCatalog(store, data);
    if (Array.isArray(data.barcodes)) {
      applyBarcodes(data.barcodes);
      dropSyncedLearned();
    }
    if (Array.isArray(data.binItems)) applyBinItems(data.binItems);
    if (Array.isArray(data.packSizes)) applyPackSizes(data.packSizes);
    if (Array.isArray(data.containers)) applyContainers(data.containers);
    if (Array.isArray(data.backContainers)) applyBackContainers(data.backContainers);
    if (Array.isArray(data.quickGroups)) applyQuickGroups(data.quickGroups);
    setSheetStatus({ error: "", message: "", tab: data.tab || "", okAt: Date.now() });
    queueUnsynced();
    await whenSheetIdle();
    return { ok: true, tab: data.tab || "" };
  } catch (err) {
    setSheetStatus({ error: err.code || "offline", message: err.message || "Couldn't reach the sheet." });
    return { ok: false, reason: err.code || "offline", message: err.message || "" };
  }
}

// "sheet" is the saved month tab. "sample" is the built-in list in this file.
export function catalogInfo(store) {
  const block = readCatalog()[store];
  if (block && Array.isArray(block.items)) {
    return { source: "sheet", fetchedAt: Number(block.fetchedAt) || 0, tab: block.tab || "" };
  }
  return { source: "sample", fetchedAt: 0, tab: "" };
}

// A few minutes. Used by the background retry, not by opening the app.
export const CATALOG_STALE_MS = 5 * 60 * 1000;

// Background reloads use this. Opening the app does not: boot always calls refreshStore.
export function catalogNeedsRefresh(store, now = Date.now()) {
  if (store !== "WPR" && store !== "CPR") return false;
  const info = catalogInfo(store);
  if (info.source !== "sheet") return true;
  return now - info.fetchedAt > CATALOG_STALE_MS;
}

export async function testConnection() {
  const conn = getConnection();
  if (!sheetEnabled()) return { ok: false, message: "Paste the web app link first." };
  if (!conn.pin && !sheetClient) return { ok: false, message: "Enter the PIN." };
  try {
    await sheetRequest("ping", {});
    setSheetStatus({ error: "", message: "Connected.", okAt: Date.now() });
    return { ok: true, message: "Connected. Pick a store and this month's tab opens." };
  } catch (err) {
    setSheetStatus({ error: err.code || "offline", message: err.message || "Couldn't reach the sheet." });
    return { ok: false, message: err.message || "Couldn't reach the sheet." };
  }
}

function amountOf(applied) {
  return {
    pieces: Number(applied?.pieces) || 0,
    ounces: Number(applied?.ounces) || 0,
    quarters: Number(applied?.quarters) || 0,
  };
}

export function expandUpcE(c) {
  const ns = c[0];
  const d = c.slice(1, 7);
  const chk = c[7];
  const last = d[5];
  let body;
  if (last <= "2") body = d.slice(0, 2) + last + "0000" + d.slice(2, 5);
  else if (last === "3") body = d.slice(0, 3) + "00000" + d.slice(3, 5);
  else if (last === "4") body = d.slice(0, 4) + "00000" + d[4];
  else body = d.slice(0, 5) + "0000" + last;
  return ns + body + chk;
}

export function checkOk(c) {
  if (!/^\d+$/.test(c) || c.length < 2) return false;
  let sum = 0;
  for (let i = 0; i < c.length - 1; i++) {
    const n = Number(c[c.length - 2 - i]);
    sum += i % 2 === 0 ? n * 3 : n;
  }
  return (10 - (sum % 10)) % 10 === Number(c[c.length - 1]);
}

// UPC-E expands to UPC-A. UPC-A / EAN-13 / GTIN-14 pad to 14 digits so
// 097138500717 and 0097138500717 are the same code. Code 128 text is kept.
export function normalizeCode(raw, format) {
  const c = String(raw ?? "").replace(/[\s-]/g, "");
  if (!c) return "";
  if (!/^\d+$/.test(c)) return c.toUpperCase();
  const isUpcE = format
    ? /upc_?e/i.test(format)
    : c.length === 8 && (c[0] === "0" || c[0] === "1") && checkOk(expandUpcE(c));
  if (c.length === 8 && isUpcE) return expandUpcE(c).padStart(14, "0");
  if (c.length >= 11 && c.length <= 14) return c.padStart(14, "0");
  return c;
}

// bag and box are the old words. The app shows inner and case.
export function packWord(word) {
  const text = String(word || "").trim().toLowerCase();
  if (text === "bag" || text === "inner") return "inner";
  if (text === "box" || text === "case") return "case";
  return text;
}

export function isInnerWord(word) {
  return packWord(word) === "inner";
}

export function parsePack(name) {
  const m = String(name || "").match(/\((\d+)\s*(?:\/|in\s+(?:a\s+|an\s+)?)\s*(box|bag|pack|case|tub|bucket|inner)[a-z]*\)/i);
  if (!m) return null;
  return { size: Number(m[1]), word: packWord(m[2]) };
}

// A blank, zero, or fraction is not a pack size. Pieces in an inner or case are whole numbers.
export function positivePack(value) {
  if (value == null || value === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isSafeInteger(n) || n <= 0) return null;
  return n;
}

// Stored packs are either the old single size ({ size, unit } or a number)
// or an explicit bag and box pair. explicit means those two numbers are the
// whole story, including a blank one. A legacy record fills only its own unit.
export function packRecord(value) {
  if (value == null || value === "") return null;
  if (typeof value === "number") {
    const box = positivePack(value);
    return box ? { bag: null, box, explicit: false } : null;
  }
  if (typeof value !== "object") return null;
  const hasBag = Object.prototype.hasOwnProperty.call(value, "bag") || Object.prototype.hasOwnProperty.call(value, "inner");
  const hasBox = Object.prototype.hasOwnProperty.call(value, "box") || Object.prototype.hasOwnProperty.call(value, "case");
  if (hasBag || hasBox || value.explicit === true) {
    return {
      bag: positivePack(value.bag != null && value.bag !== "" ? value.bag : value.inner),
      box: positivePack(value.box != null && value.box !== "" ? value.box : value.case),
      explicit: value.explicit !== false,
    };
  }
  const size = positivePack(value.size);
  if (!size) return null;
  if (isInnerWord(value.unit)) return { bag: size, box: null, explicit: false };
  return { bag: null, box: size, explicit: false };
}

// Name first, then a saved size. A legacy sheet row fills one unit and leaves
// the other (often the one printed in the name) alone. An explicit save
// replaces both, so a blank stays blank.
export function resolvePacks(name, saved) {
  const named = parsePack(name);
  let bag = null;
  let box = null;
  let word = "case";
  if (named) {
    if (named.word === "inner") bag = named.size;
    else {
      box = named.size;
      word = named.word || "case";
    }
  }
  const record = packRecord(saved);
  if (!record) return { bag, box, word };
  if (record.explicit) return { bag: record.bag, box: record.box, word };
  if (record.bag != null) bag = record.bag;
  if (record.box != null) box = record.box;
  return { bag, box, word };
}

export function packFromSheetRow(row) {
  if (!row || typeof row !== "object") return null;
  const hasBag = Object.prototype.hasOwnProperty.call(row, "bag") || Object.prototype.hasOwnProperty.call(row, "inner");
  const hasBox = Object.prototype.hasOwnProperty.call(row, "box") || Object.prototype.hasOwnProperty.call(row, "case");
  if (hasBag || hasBox) {
    let bag = positivePack(row.bag != null && row.bag !== "" ? row.bag : row.inner);
    let box = positivePack(row.box != null && row.box !== "" ? row.box : row.case);
    if (bag == null && box == null) {
      const size = positivePack(row.size);
      if (size) {
        if (isInnerWord(row.unit)) bag = size;
        else box = size;
      }
    }
    return { bag, box, explicit: true, legacy: false };
  }
  const size = positivePack(row.size);
  if (!size) return null;
  if (isInnerWord(row.unit)) return { bag: size, box: null, explicit: false, legacy: true };
  return { bag: null, box: size, explicit: false, legacy: true };
}

// A sheet row from an older script has Size and Unit only. Keep a second
// size that is already on the phone, because that script can store just one.
export function mergePackRow(localValue, row) {
  const incoming = packFromSheetRow(row);
  if (!incoming) return null;
  if (incoming.legacy) {
    const local = packRecord(localValue);
    if (local && local.explicit && (local.bag || local.box)) {
      return {
        bag: incoming.bag != null ? incoming.bag : local.bag,
        box: incoming.box != null ? incoming.box : local.box,
        explicit: true,
      };
    }
  }
  if (!incoming.bag && !incoming.box) return null;
  return { bag: incoming.bag, box: incoming.box, explicit: !incoming.legacy || incoming.explicit };
}

export function describePackCount(e) {
  if (!e) return "";
  const bits = [];
  if (e.bags && e.perBag) {
    const n = Number(e.bags);
    bits.push(formatNumber(n) + " " + (n === 1 ? "inner" : "inners") + " × " + formatNumber(e.perBag));
  }
  if (e.boxes && e.perBox) {
    const n = Number(e.boxes);
    const word = packWord(e.packWord) || "case";
    bits.push(formatNumber(n) + " " + (n === 1 ? word : plural(word)) + " × " + formatNumber(e.perBox));
  }
  if (!bits.length) return "";
  bits.push(formatNumber(e.loose || 0) + " loose");
  return bits.join(" + ");
}

export function plural(word) {
  const mapped = packWord(word) || "case";
  if (mapped === "case") return "cases";
  if (mapped === "inner") return "inners";
  return mapped + "s";
}

export function binWord(q) {
  const found = BIN_WORDS.find((b) => b.q === q);
  return found ? found.word : String(q) + "/4";
}

// Column D on the Bin Items tab: a checkbox TRUE, or Yes / true.
export function isDoubleBin(value) {
  if (value === true) return true;
  const text = String(value ?? "").trim().toLowerCase();
  return text === "yes" || text === "true" || text === "y";
}

function looseName(value) {
  return String(value || "").trim().replace(/\s+/g, " ").toLowerCase();
}

// A blank, 0, or spaces in column I or T is not a recorded count.
export function recordedCount(value) {
  if (typeof value === "string" && value.trim() === "") return null;
  if (value == null || value === "" || typeof value === "boolean") return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n;
}

// Match the store's name column. Extra spaces and capitals still match.
// doubleBin is only for Cottleville. A WPR name does not make the CPR item a bin.
export function binFlags(store, name, rows) {
  const wanted = looseName(name);
  const none = { bin: false, doubleBin: false };
  if (!wanted || (store !== "WPR" && store !== "CPR")) return none;
  for (const row of rows || []) {
    const label = looseName(store === "CPR" ? row.CPR : row.WPR);
    if (!label || label !== wanted) continue;
    return { bin: true, doubleBin: store === "CPR" && isDoubleBin(row.doubleBin) };
  }
  return none;
}

export function frontNet(gross, frontCount) {
  return Math.round(Number(gross) - Number(frontCount));
}

export function formatNumber(n) {
  const number = Number(n);
  if (!Number.isFinite(number)) return "0";
  return number.toLocaleString("en-US");
}

export function formatTickets(t) {
  return t == null ? "Ticket value not set" : formatNumber(t) + " tickets";
}

export function formatPieces(n) {
  return n == null ? "pcs unknown" : formatNumber(n) + " pcs";
}

export function totalOz(lb, oz) {
  return Math.round((Number(lb || 0) * 16 + Number(oz || 0)) * 10) / 10;
}

export function formatLbOz(lb, oz) {
  const pounds = Math.round((Number(lb) || 0) * 10) / 10;
  const ounces = Math.round((Number(oz) || 0) * 10) / 10;
  return pounds + " lb " + ounces + " oz";
}

// Gross weight minus the empty container. A negative result is not saved.
export function tareNet(lb, oz, tareLb, tareOz) {
  const gross = totalOz(lb, oz);
  const tare = totalOz(tareLb, tareOz);
  const net = Math.round((gross - tare) * 10) / 10;
  if (net < 0) return { ok: false, gross, tare, net };
  const split = splitOunces(net);
  return { ok: true, gross, tare, net, lb: split.lb, oz: split.oz };
}

// Simple count math: 3 x 6, 3*6, 18+4, (3x6)+2. Nothing else is allowed.
export function evalCountExpr(input) {
  const raw = String(input ?? "").trim();
  if (!raw) return { ok: true, empty: true, value: 0 };
  const text = raw.toLowerCase().replace(/×/g, "*").replace(/x/g, "*").replace(/÷/g, "/").replace(/\s+/g, "");
  if (!/^[\d.+\-*/()]+$/.test(text)) return { ok: false, empty: false, value: null };
  let i = 0;
  function peek() { return text[i]; }
  function parseExpr() {
    let value = parseTerm();
    while (peek() === "+" || peek() === "-") {
      const op = text[i++];
      const right = parseTerm();
      value = op === "+" ? value + right : value - right;
    }
    return value;
  }
  function parseTerm() {
    let value = parseFactor();
    while (peek() === "*" || peek() === "/") {
      const op = text[i++];
      const right = parseFactor();
      if (op === "/" && right === 0) throw new Error("div0");
      value = op === "*" ? value * right : value / right;
    }
    return value;
  }
  function parseFactor() {
    if (peek() === "+") { i++; return parseFactor(); }
    if (peek() === "-") { i++; return -parseFactor(); }
    if (peek() === "(") {
      i++;
      const value = parseExpr();
      if (peek() !== ")") throw new Error("paren");
      i++;
      return value;
    }
    const start = i;
    if (peek() === ".") i++;
    while (i < text.length && /[\d.]/.test(text[i])) i++;
    if (start === i) throw new Error("num");
    const num = Number(text.slice(start, i));
    if (!Number.isFinite(num)) throw new Error("num");
    return num;
  }
  try {
    const value = parseExpr();
    if (i !== text.length || !Number.isFinite(value)) return { ok: false, empty: false, value: null };
    return { ok: true, empty: false, value: Math.round(value * 1000) / 1000 };
  } catch {
    return { ok: false, empty: false, value: null };
  }
}

// Final piece count for one entry. Weight uses round((lb*16+oz)*piecesPerOz).
export function pieces(e) {
  if (!e) return null;
  if (e.kind === "count") return e.count ?? 0;
  if (e.kind === "weight") {
    if (!e.perOz) return null;
    return Math.round((Number(e.lb || 0) * 16 + Number(e.oz || 0)) * e.perOz);
  }
  if (!e.fullBin) return null;
  return Math.round((e.fullBin * ((e.q1 || 0) + (e.q2 || 0))) / 4);
}

export function describeEntry(e) {
  if (e.kind === "count") {
    if (e.frontFull === false && e.frontCount != null && e.gross != null) {
      return "Count " + formatNumber(e.gross) + " − front " + formatNumber(e.frontCount) + " = " + formatNumber(e.count);
    }
    if (e.containerNote) return e.containerNote;
    const packed = describePackCount(e);
    if (packed) return packed;
    return "Counted";
  }
  if (e.kind === "weight") {
    const net = formatLbOz(e.lb, e.oz);
    if (e.container) {
      return formatLbOz(e.grossLb, e.grossOz) + " minus " + e.container + " " + formatLbOz(e.tareLb, e.tareOz) + " = " + net;
    }
    const t = totalOz(e.lb || 0, e.oz || 0);
    return String(e.lb || 0) + " lb " + String(e.oz || 0) + " oz = " + formatNumber(t) + " oz" + (e.perOz ? "" : " (no per-oz value yet)");
  }
  const parts = [binWord(e.q1 || 0)];
  if (e.q2) parts.push(binWord(e.q2));
  return "Bin: " + parts.join(" + ") + (e.fullBin ? " (est.)" : " (no full-bin count yet)");
}

function wholeTickets(value) {
  if (value == null || value === "") return null;
  const n = typeof value === "number" ? value : Number(String(value).replace(/,/g, "").trim());
  if (!Number.isSafeInteger(n) || n < 0) return null;
  return n;
}

function guruTicketsFor(store, code, name) {
  const rows = cachedBarcodeRows() || [];
  const wantedCode = code ? normalizeCode(code) : "";
  const wantedName = String(name || "").trim().toLowerCase();
  let byName = null;
  for (const row of rows) {
    const tickets = wholeTickets(store === "CPR" ? row.CPRTickets : row.WPRTickets);
    if (wantedCode && normalizeCode(row.code) === wantedCode) return tickets;
    const rowName = String(row[store] || "").trim().toLowerCase();
    if (byName == null && wantedName && rowName === wantedName) byName = tickets;
  }
  return byName;
}

function resolveName(items, name, code, store) {
  const found = items.find((i) => i.name === name);
  if (found) return { ...found };
  return {
    name,
    tickets: guruTicketsFor(store, code, name),
    fullBin: null,
    perOz: null,
    barcode: code || null,
    offList: true,
  };
}

export function getItems(store) {
  if (store !== "WPR" && store !== "CPR") return [];
  return storeItems(store).map((item) => ({ ...item }));
}

// Built-in groups used until the Quick Count Groups tab has been loaded.
// Match words and exclude words are pieces of the product name.
// The sheet replaces this list after a reload.
export const COUNT_GROUPS = [
  { id: "lego", label: "Legos", keyword: "lego", style: "circles", noun: "set", nouns: "sets", side: "count the sets", store: "Both" },
  { id: "monopoly", label: "Monopoly", keyword: "monopoly", style: "circles", noun: "game", nouns: "games", side: "count the games", store: "Both" },
  { id: "squish", label: "Squishmallows", keyword: "squishmallow", style: "counter", noun: "squishmallow", nouns: "squishmallows", side: "count them", store: "Both" },
  {
    id: "melissa",
    label: "Melissa & Doug Animals",
    keywords: ["melissa", "m&d", "m & d"],
    style: "circles",
    noun: "animal",
    nouns: "animals",
    side: "count the animals",
    store: "Both",
    // The sheet also has Melissa & Doug dress-up shoes and a rug. Those are not animals.
    excludeWords: ["dress-up shoes", "rug"],
  },
  {
    id: "plush",
    label: "Plush",
    keyword: "plush",
    style: "counter",
    noun: "plush",
    nouns: "plush",
    side: "count them",
    store: "Both",
    excludeWords: ["squishmallow", "melissa", "m&d", "m & d"],
  },
];

function readQuickGroups() {
  if (mem.quickGroups == null) {
    const saved = readJSON(KEYS.quickGroups, null);
    mem.quickGroups = Array.isArray(saved) ? saved.map(normalizeQuickGroup).filter(Boolean) : null;
  }
  return mem.quickGroups;
}

function applyQuickGroups(rows) {
  // A successful load replaces the cache even when the sheet list is empty.
  mem.quickGroups = Array.isArray(rows) ? rows.map(normalizeQuickGroup).filter(Boolean) : [];
  writeJSON(KEYS.quickGroups, mem.quickGroups);
}

function sourceGroups() {
  const saved = readQuickGroups();
  return Array.isArray(saved) ? saved : COUNT_GROUPS;
}

export async function saveQuickGroup(group) {
  const data = await sheetRequest("saveQuickGroup", { group });
  if (Array.isArray(data.quickGroups)) applyQuickGroups(data.quickGroups);
  return data;
}

function slugGroup(label) {
  const slug = String(label || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return slug || "group";
}

function normalizeQuickGroup(row) {
  if (!row || typeof row !== "object") return null;
  const label = String(row.label || row.group || "").trim();
  if (!label) return null;
  const style = /counter/i.test(String(row.style || "")) ? "counter" : "circles";
  const store = String(row.store || "Both").trim().toUpperCase();
  return {
    id: String(row.id || slugGroup(label)),
    label,
    style,
    keywords: splitList(row.keywords || row.keyword),
    excludeWords: splitList(row.excludeWords),
    names: splitNamePieces(row.names),
    store: store === "WPR" || store === "CPR" ? store : "Both",
    noun: row.noun || "item",
    nouns: row.nouns || "items",
    side: style === "counter" ? "minus and plus" : "tap circles",
  };
}

function splitNamePieces(value) {
  const raw = Array.isArray(value) ? value.join(",") : String(value || "");
  return raw.split(/[,;]+/).map((part) => part.trim()).filter(Boolean);
}

function splitList(value, separator = ",") {
  const raw = Array.isArray(value) ? value.join(separator) : String(value || "");
  return raw.split(separator).map((part) => part.trim()).filter(Boolean);
}

export function groupsForStore(store) {
  return sourceGroups().filter((group) => {
    const where = String(group.store || "Both").toUpperCase();
    return where === "BOTH" || where === store;
  });
}

export function groupById(id) {
  return sourceGroups().find((group) => group.id === id) || null;
}

function groupKeywords(group) {
  const list = group.keywords || (group.keyword ? [group.keyword] : []);
  return splitList(list).map((word) => word.toLowerCase());
}

function looseGroupName(value) {
  return String(value || "").trim().replace(/\s+/g, " ").toLowerCase();
}

function nameMatchesGroup(name, group) {
  const text = looseGroupName(name);
  const keywords = groupKeywords(group);
  const names = splitNamePieces(group.names).map(looseGroupName);
  const hit = keywords.some((word) => word && text.includes(word)) || names.some((wanted) => wanted && text.includes(wanted));
  if (!hit) return false;
  const excluded = splitNamePieces(group.excludeWords).map(looseGroupName);
  return !excluded.some((word) => word && text.includes(word));
}

// "lego", "legos", and "Legos" open the Lego group. The label and each keyword match.
export function groupForQuery(query, store) {
  const text = String(query || "").trim().toLowerCase();
  if (!text) return null;
  const groups = store ? groupsForStore(store) : sourceGroups();
  return groups.find((group) => {
    if (text === group.label.toLowerCase()) return true;
    return groupKeywords(group).some((word) => text === word || text === word + "s");
  }) || null;
}

// Items on this store's list for one group.
// Sorted by the number in the name, then the name.
// A group can leave out items that already belong to another group.
export function groupItems(store, groupOrId, seen) {
  const group = typeof groupOrId === "string" ? groupById(groupOrId) : groupOrId;
  if (!group) return [];
  const taken = seen || new Set();
  for (const id of group.excludeGroups || []) {
    if (taken.has(id)) continue;
    taken.add(id);
    for (const item of groupItems(store, id, taken)) taken.add(item.name.toLowerCase());
  }
  const numberIn = (name) => {
    const match = String(name || "").replace(/,/g, "").match(/(\d+(?:\.\d+)?)/);
    return match ? Number(match[1]) : Number.POSITIVE_INFINITY;
  };
  return getItems(store)
    .filter((item) => nameMatchesGroup(item.name, group) && !taken.has(String(item.name || "").toLowerCase()))
    .sort((a, b) => numberIn(a.name) - numberIn(b.name) || a.name.localeCompare(b.name));
}

export function legoItems(store) {
  return groupItems(store, "lego");
}

// Words of a query, with case and punctuation (including parentheses) removed.
// "army men (2in)" and "army men 2in" are the same three words.
function queryTokens(query) {
  return String(query || "").toLowerCase().match(/[a-z0-9]+/g) || [];
}

function nameWords(name) {
  return String(name || "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
}

// Each typed word must start a word in the name, in any order.
// "pou" matches "Pouch". "art" does not match "Smarties".
// "army men 2in" matches "Soldier Figurines 2in Asmt (Army Men)".
// Four or more digits also match a barcode.
export function itemMatchesQuery(name, codes, query) {
  const tokens = queryTokens(query);
  if (!tokens.length || !String(name || "").trim()) return false;
  const words = nameWords(name);
  const digits = (codes || []).map((code) => String(code).replace(/\D/g, "")).filter(Boolean);
  return tokens.every((token) => {
    if (words.some((word) => word.startsWith(token))) return true;
    if (token.length >= 4 && /^\d+$/.test(token) && digits.some((code) => code.includes(token))) return true;
    return false;
  });
}

function searchRank(name, query) {
  const n = String(name || "").toLowerCase();
  const q = String(query || "").trim().toLowerCase();
  if (n === q) return 0;
  if (n.startsWith(q)) return 1;
  const words = nameWords(name);
  let from = 0;
  for (const token of queryTokens(query)) {
    const at = words.findIndex((word, index) => index >= from && word.startsWith(token));
    if (at < 0) return 3;
    from = at + 1;
  }
  return 2;
}

function codesByName(store) {
  const grouped = new Map();
  const add = (name, code) => {
    const trimmed = String(name || "").trim();
    if (!trimmed) return;
    const key = trimmed.toLowerCase();
    if (!grouped.has(key)) grouped.set(key, { name: trimmed, codes: [] });
    if (code) grouped.get(key).codes.push(String(code));
  };
  const table = cachedBarcodeRows() || REAL_BARCODES;
  for (const row of table) add(row[store], row.code);
  const learned = readLearned();
  for (const key of Object.keys(learned)) {
    if (!key.startsWith(store + ":")) continue;
    if (!learned[key] || !learned[key].pending) continue;
    add(learned[key].name, learned[key].code);
  }
  return grouped;
}

// Live name / barcode suggestions for one store. Month-tab items come first.
// Barcode-sheet names that are not on the month tab are included too.
export function searchCatalog(store, query) {
  const q = String(query || "").trim();
  if (!q || (store !== "WPR" && store !== "CPR")) return [];
  const items = storeItems(store);
  const known = new Map(items.map((item) => [item.name.toLowerCase(), { ...item }]));
  const grouped = codesByName(store);
  const hits = [];
  const seen = new Set();
  const consider = (item, codes) => {
    const key = item.name.toLowerCase();
    if (seen.has(key) || !itemMatchesQuery(item.name, codes, q)) return;
    seen.add(key);
    hits.push(item);
  };
  for (const item of items) {
    const extra = grouped.get(item.name.toLowerCase());
    const codes = [item.barcode, ...(extra ? extra.codes : [])].filter(Boolean);
    consider({ ...item }, codes);
  }
  for (const entry of grouped.values()) {
    if (known.has(entry.name.toLowerCase())) continue;
    consider(resolveName(items, entry.name, entry.codes[0], store), entry.codes);
  }
  hits.sort((a, b) => searchRank(a.name, q) - searchRank(b.name, q) || a.name.localeCompare(b.name));
  return hits.slice(0, 8);
}

export function otherStoreId(store) {
  if (store === "WPR") return "CPR";
  if (store === "CPR") return "WPR";
  return null;
}

function namesAtStore(store) {
  const names = new Set(storeItems(store).map((item) => item.name.toLowerCase()));
  for (const entry of codesByName(store).values()) names.add(entry.name.toLowerCase());
  return names;
}

// Items the other store has that this store does not, using the same name search.
// Other-store suggestions stay hidden while this store still has a match.
export function searchOtherStore(store, query) {
  const other = otherStoreId(store);
  const q = String(query || "").trim();
  if (!other || !q) return [];
  if (searchCatalog(store, q).length) return [];
  const here = namesAtStore(store);
  return searchCatalog(other, q).filter((item) => !here.has(item.name.toLowerCase())).slice(0, 8);
}

function barcodesForName(store, name) {
  const wanted = String(name || "").trim().toLowerCase();
  if (!wanted) return [];
  const codes = [];
  const seen = new Set();
  const add = (code) => {
    const raw = String(code || "").replace(/[\s-]/g, "");
    if (!raw) return;
    const key = normalizeCode(raw);
    if (seen.has(key)) return;
    seen.add(key);
    codes.push(raw);
  };
  const grouped = codesByName(store).get(wanted);
  if (grouped) grouped.codes.forEach(add);
  const item = storeItems(store).find((row) => row.name.toLowerCase() === wanted);
  if (item && item.barcode) add(item.barcode);
  return codes;
}

function binRowFor(store, name) {
  const wanted = looseName(name);
  return readBinItems().find((row) => looseName(store === "CPR" ? row.CPR : row.WPR) === wanted) || null;
}

// Details to offer when this store is adding an item the other store already has.
export function otherStoreItem(fromStore, name) {
  const other = fromStore === "WPR" || fromStore === "CPR" ? fromStore : null;
  const trimmed = String(name || "").trim();
  if (!other || !trimmed) return null;
  const item = getItems(other).find((row) => row.name.toLowerCase() === trimmed.toLowerCase())
    || searchCatalog(other, trimmed).find((row) => row.name.toLowerCase() === trimmed.toLowerCase());
  if (!item) return null;
  const packs = resolvePacks(item.name, getItemPacks(other, item.name));
  const bin = binRowFor(other, item.name);
  return {
    store: other,
    name: item.name,
    tickets: item.tickets == null ? null : Number(item.tickets),
    perOz: item.perOz == null ? null : Number(item.perOz),
    fullBin: item.fullBin == null ? null : Number(item.fullBin),
    inner: packs.bag || null,
    caseSize: packs.box || null,
    barcodes: barcodesForName(other, item.name),
    bin: !!bin,
    doubleBin: !!(bin && bin.doubleBin),
    containers: backOptions(other, item.name).map((row) => row.container),
  };
}

function barcodeFreeForStore(code, store, name) {
  const found = lookupBarcode(code, store, null);
  if (!found.item) return true;
  return found.item.name.toLowerCase() === String(name || "").trim().toLowerCase();
}

function fillLocalStoreName(rows, fromStore, fromName, store, name) {
  const wanted = looseName(fromName);
  let changed = false;
  for (const row of rows) {
    const source = looseName(fromStore === "CPR" ? row.CPR : row.WPR);
    if (!source || source !== wanted) continue;
    const current = String(store === "CPR" ? row.CPR : row.WPR || "").trim();
    if (current && looseName(current) !== looseName(name)) continue;
    if (store === "CPR") row.CPR = name;
    else row.WPR = name;
    changed = true;
  }
  return changed;
}

// Copy what the other store already knows onto the item just added here.
// Barcodes fill this store's column only. The other store's name stays put.
export function copyOtherStoreDetails(store, itemName, details) {
  const name = String(itemName || "").trim();
  if (!details || !name || (store !== "WPR" && store !== "CPR")) return null;
  const fromStore = details.store;
  if (fromStore !== "WPR" && fromStore !== "CPR") return null;
  if (details.inner || details.caseSize) saveItemPacks(store, name, details.inner, details.caseSize);
  if (details.perOz > 0) rememberPerOz(store, name, details.perOz);
  if (details.fullBin > 0) saveMeasure(store, name, "fullBin", Math.round(details.fullBin));
  const linked = [];
  for (const code of details.barcodes || []) {
    if (!barcodeFreeForStore(code, store, name)) continue;
    const saved = saveBarcode(code, store, name, { pending: true, notes: "Added from " + fromStore });
    if (saved) linked.push(saved.code);
  }
  if (details.bin) {
    const rows = readBinItems();
    if (fillLocalStoreName(rows, fromStore, details.name, store, name)) {
      mem.binItems = rows;
      writeJSON(KEYS.binItems, rows);
    }
  }
  if ((details.containers || []).length) {
    const rows = readBackContainers();
    if (fillLocalStoreName(rows, fromStore, details.name, store, name)) {
      mem.backContainers = rows;
      writeJSON(KEYS.backContainers, rows);
    }
  }
  if (sheetEnabled() && !testingOn()) {
    if (details.bin) {
      enqueue({ action: "copyStoreName", kind: "bin", store, fromStore, fromName: details.name, name });
    }
    if ((details.containers || []).length) {
      enqueue({ action: "copyStoreName", kind: "back", store, fromStore, fromName: details.name, name });
    }
  }
  return { linked };
}

function rememberPerOz(store, name, perOz) {
  const rate = Number(perOz);
  if (!(rate > 0)) return;
  const saved = readPerOzMap();
  saved[store + ":" + name] = rate;
  mem.perOz = saved;
  writeJSON(KEYS.perOz, saved);
  const added = readAdded();
  for (const item of added[store] || []) {
    if (item.name.toLowerCase() === name.toLowerCase()) item.perOz = rate;
  }
  writeJSON(KEYS.added, added);
  if (sheetEnabled() && !testingOn()) {
    enqueue({ action: "savePerOz", store, item: name, perOz: rate });
  }
}

export function lookupBarcode(code, store, format) {
  const raw = String(code ?? "").replace(/[\s-]/g, "");
  const normalized = raw ? normalizeCode(raw, format) : "";
  const result = { raw, normalized, item: null, source: null };
  if (!raw || (store !== "WPR" && store !== "CPR")) return result;
  const items = storeItems(store);
  const learned = readLearned()[store + ":" + normalized];
  if (learned && learned.pending && learned.name) {
    result.item = resolveName(items, learned.name, learned.code || raw, store);
    result.source = "learned";
    return result;
  }
  const sheetRows = cachedBarcodeRows();
  const table = sheetRows || REAL_BARCODES;
  const real = table.find((row) => normalizeCode(row.code) === normalized);
  if (real) {
    const name = String(real[store] || "").trim();
    if (!name) return result;
    result.item = resolveName(items, name, String(real.code), store);
    result.source = "barcode";
    return result;
  }
  if (sheetRows) return result;
  const sample = items.find((item) => item.barcode && normalizeCode(item.barcode) === normalized);
  if (sample) {
    result.item = { ...sample };
    result.source = "sample";
  }
  return result;
}

export function saveBarcode(code, store, itemName, options = {}) {
  const name = String(itemName || "").trim();
  const raw = String(code ?? "").replace(/[\s-]/g, "");
  if (!raw || !name || (store !== "WPR" && store !== "CPR")) return null;
  const normalized = normalizeCode(raw);
  const learned = readLearned();
  const row = { code: raw, name };
  const send = sheetEnabled() && !testingOn();
  if (options.pending || !send) row.pending = true;
  learned[store + ":" + normalized] = row;
  writeJSON(KEYS.learned, learned);
  const link = rememberBarcodeLink({
    store,
    code: raw,
    normalized,
    name,
    pending: !!row.pending,
  });
  if (send) {
    enqueue({
      action: "saveBarcode",
      code: raw,
      store,
      name,
      notes: options.notes || (options.pending ? "New product" : "Matched in the app"),
      linkId: link.id,
    });
  }
  return { code: raw, normalized, store, name, pending: !!row.pending, linkId: link.id };
}

// Add a product that is not on the September list yet. It stays on this phone
// and is marked pending so the Sheets step can append it to that store's
// month tab (column A item, column B ticket value). Link the barcode with
// saveBarcode(..., { pending: true }) so the FunZone Barcodes sheet gets a row too.
export function addItem(store, { name, ticketValue } = {}) {
  const trimmed = String(name || "").trim();
  const tickets = typeof ticketValue === "number" ? ticketValue : Number(ticketValue);
  if (!trimmed || (store !== "WPR" && store !== "CPR")) return null;
  if (!Number.isSafeInteger(tickets) || tickets < 0) return null;
  const existing = storeItems(store).find((item) => item.name.toLowerCase() === trimmed.toLowerCase());
  if (existing) return null;
  const item = {
    name: trimmed,
    tickets,
    fullBin: null,
    perOz: null,
    barcode: null,
    pending: true,
  };
  const added = readAdded();
  added[store].push(item);
  writeJSON(KEYS.added, added);
  if (sheetEnabled() && !testingOn()) {
    enqueue({
      action: "addItem",
      store,
      name: item.name,
      ticketValue: item.tickets,
    });
  }
  return { ...item };
}

// Staff counted how many pieces are in 10 ounces. Divide by 10 and remember it
// on this phone immediately. Write column D unless Testing mode is on.
export function savePiecesPer10(store, itemName, piecesPer10, ounces = 10) {
  const name = String(itemName || "").trim();
  const pieces = typeof piecesPer10 === "number" ? piecesPer10 : Number(piecesPer10);
  const oz = Number(ounces);
  if (!name || (store !== "WPR" && store !== "CPR")) return null;
  if (!Number.isSafeInteger(pieces) || pieces <= 0) return null;
  if (!(oz > 0)) return null;
  const perOz = pieces / oz;
  const saved = readPerOzMap();
  saved[store + ":" + name] = perOz;
  mem.perOz = saved;
  writeJSON(KEYS.perOz, saved);
  const catalog = readCatalog();
  const block = catalog[store];
  if (block && Array.isArray(block.items)) {
    for (const item of block.items) {
      if (String(item.name || "").trim().toLowerCase() === name.toLowerCase()) item.perOz = perOz;
    }
    writeJSON(KEYS.catalog, catalog);
  }
  const added = readAdded();
  for (const item of added[store] || []) {
    if (item.name.toLowerCase() === name.toLowerCase()) item.perOz = perOz;
  }
  writeJSON(KEYS.added, added);
  if (sheetEnabled() && !testingOn()) {
    const tickets = guruTicketsFor(store, null, name);
    ensureSheetItem(store, name, tickets, null);
    enqueue({
      action: "savePerOz",
      store,
      item: name,
      piecesPer10: pieces,
      ounces: oz,
      tickets,
    });
  }
  return perOz;
}

// Remember a full-bin count (column T) or a front-of-bin count (column I).
// Used immediately. Written to the sheet unless Testing mode is on.
export function saveMeasure(store, itemName, field, pieces) {
  const name = String(itemName || "").trim();
  const count = typeof pieces === "number" ? pieces : Number(pieces);
  if (!name || (store !== "WPR" && store !== "CPR")) return null;
  if (field !== "fullBin" && field !== "frontCount") return null;
  if (!Number.isSafeInteger(count) || count <= 0) return null;
  const saved = readMeasures();
  const bucket = field === "fullBin" ? saved.fullBin : saved.front;
  bucket[store + ":" + name] = count;
  mem.measures = saved;
  writeJSON(KEYS.measures, saved);
  const catalog = readCatalog();
  const block = catalog[store];
  if (block && Array.isArray(block.items)) {
    for (const item of block.items) {
      if (String(item.name || "").trim().toLowerCase() === name.toLowerCase()) item[field] = count;
    }
    writeJSON(KEYS.catalog, catalog);
  }
  const added = readAdded();
  for (const item of added[store] || []) {
    if (String(item.name || "").toLowerCase() === name.toLowerCase()) item[field] = count;
  }
  writeJSON(KEYS.added, added);
  if (sheetEnabled() && !testingOn()) {
    const tickets = guruTicketsFor(store, null, name);
    ensureSheetItem(store, name, tickets, null);
    enqueue({
      action: field === "fullBin" ? "saveFullBin" : "saveFrontCount",
      store,
      item: name,
      pieces: count,
      tickets,
    });
  }
  return count;
}

// Rows still waiting for Google Sheets. Items go on the store's month tab.
// Barcodes go on the FunZone Barcodes sheet.
export function getPendingSheetRows() {
  const items = [];
  const added = readAdded();
  for (const store of ["WPR", "CPR"]) {
    for (const item of added[store]) {
      if (!item.pending) continue;
      items.push({
        store,
        name: item.name,
        ticketValue: item.tickets,
        columnA: item.name,
        columnB: item.tickets,
      });
    }
  }
  const barcodes = [];
  for (const [key, row] of Object.entries(readLearned())) {
    if (!row || !row.pending) continue;
    const store = key.slice(0, key.indexOf(":"));
    barcodes.push({ store, code: row.code, name: row.name });
  }
  return { items, barcodes };
}

function cleanEntry(e) {
  const out = {
    id: e.id,
    store: e.store,
    section: e.section,
    item: e.item,
    tickets: e.tickets ?? null,
    fullBin: e.fullBin ?? null,
    perOz: e.perOz ?? null,
    kind: e.kind,
  };
  for (const key of ["count", "bags", "perBag", "boxes", "loose", "perBox", "packWord", "lb", "oz", "q1", "q2", "gross", "frontCount", "container", "containerNote", "tareLb", "tareOz", "grossLb", "grossOz"]) {
    if (e[key] !== undefined && e[key] !== null && e[key] !== "") out[key] = e[key];
  }
  if (e.frontFull === true || e.frontFull === false) out.frontFull = e.frontFull;
  if (e.sheetApplied) out.sheetApplied = { ...e.sheetApplied };
  if (e.sheetSync) out.sheetSync = e.sheetSync;
  if (e.sheetError) out.sheetError = e.sheetError;
  if (e.month) out.month = String(e.month);
  if (e.tab) out.tab = String(e.tab);
  return out;
}

function monthKey(year, month) {
  return String(year) + "-" + String(month).padStart(2, "0");
}

// Current month for a store. Prefer the loaded catalog tab when it is this
// calendar month, so the saved name matches the sheet. A stale earlier tab
// does not keep last month as current.
export function activeMonth(store, now = new Date()) {
  const year = now.getFullYear();
  const monthNum = now.getMonth() + 1;
  const calendarTab = (store === "WPR" || store === "CPR") ? monthTabName(store, now) : "";
  const loaded = store ? catalogInfo(store).tab : "";
  const parsed = parseMonthTab(loaded);
  if (parsed && parsed.store === store && parsed.year === year && parsed.month === monthNum) {
    return { month: monthKey(year, monthNum), tab: parsed.name, year, monthNum };
  }
  return { month: monthKey(year, monthNum), tab: calendarTab, year, monthNum };
}

// Untagged legacy entries, and entries from another month, are not current.
export function isCurrentMonthEntry(entry, store) {
  if (!entry || typeof entry !== "object") return false;
  const wanted = store || entry.store;
  if (wanted && entry.store && entry.store !== wanted) return false;
  const active = activeMonth(wanted || entry.store);
  const month = String(entry.month || "").trim();
  if (month) return month === active.month;
  const tab = String(entry.tab || "").trim();
  if (!tab) return false;
  const parsed = parseMonthTab(tab);
  if (!parsed) return false;
  if (wanted && parsed.store !== wanted) return false;
  return parsed.year === active.year && parsed.month === active.monthNum;
}

function stampMonth(entry) {
  const active = activeMonth(entry.store);
  entry.month = active.month;
  entry.tab = active.tab;
  return entry;
}

// Drop leftover earlier-month lines from this phone. Does not write the sheet.
export function dropPriorMonthEntries() {
  const session = readSession();
  const kept = (session.entries || []).filter((entry) => isCurrentMonthEntry(entry, entry.store));
  if (kept.length === (session.entries || []).length) return false;
  session.entries = kept;
  writeJSON(KEYS.session, session);
  return true;
}

function baselineFor(entry, replaceIds) {
  const session = readSession();
  if (entry.id != null) {
    const existing = session.entries.find((item) => item.id === entry.id);
    if (!existing || !isCurrentMonthEntry(existing, existing.store)) return { ...ZERO_AMOUNT };
    return amountOf(existing.sheetApplied);
  }
  const drop = new Set(replaceIds || []);
  return (session.entries || []).reduce((sum, item) => {
    if (!drop.has(item.id)) return sum;
    if (!isCurrentMonthEntry(item, item.store)) return sum;
    const applied = amountOf(item.sheetApplied);
    return {
      pieces: sum.pieces + applied.pieces,
      ounces: sum.ounces + applied.ounces,
      quarters: sum.quarters + applied.quarters,
    };
  }, { ...ZERO_AMOUNT });
}

function queueCount(stored, delta) {
  const meaningful = delta.pieces || delta.ounces || delta.quarters;
  if (!meaningful) {
    stored.sheetSync = "saved";
    return;
  }
  stored.sheetSync = "pending";
  if (stored.frontFull === false) delta.allowNegative = true;
  enqueue({
    action: "applyCount",
    store: stored.store,
    item: stored.item,
    section: stored.section,
    kind: stored.kind,
    entryId: stored.id,
    tickets: stored.tickets,
    tab: stored.tab || activeMonth(stored.store).tab,
    delta,
  });
}

export function getCounts() {
  dropPriorMonthEntries();
  return readSession().entries.map((entry) => ({ ...entry }));
}

// Save one count. Pass replaceIds to drop earlier counts of the same item
// in this section (the "Replace earlier" choice). An entry that already has
// an id is updated in place.
export function saveCount(entry, replaceIds = []) {
  const session = readSession();
  const baseline = baselineFor(entry, replaceIds);
  let savedId;
  let stored;
  if (entry.id != null) {
    savedId = entry.id;
    session.entries = session.entries.map((existing) => {
      if (existing.id !== entry.id) return existing;
      stored = stampMonth(cleanEntry({
        ...entry,
        id: existing.id,
        store: existing.store,
        section: existing.section,
        item: existing.item,
        tickets: existing.tickets,
        fullBin: existing.fullBin,
        perOz: existing.perOz,
      }));
      return stored;
    });
  } else {
    const drop = new Set(replaceIds || []);
    stored = stampMonth(cleanEntry({ ...entry, id: session.nextId++ }));
    savedId = stored.id;
    session.entries = session.entries.filter((existing) => !drop.has(existing.id));
    session.entries.unshift(stored);
  }
  if (!stored) {
    writeJSON(KEYS.session, session);
    return null;
  }
  const delta = countSheetDelta(stored, baseline);
  const skip = !sheetEnabled() || testingOn();
  if (skip) {
    // Leave the sheet as it was. Counts made while testing stay on the phone
    // until someone edits them after testing is turned off.
    stored.sheetApplied = baseline;
    stored.sheetSync = sheetEnabled() ? "skipped" : "local";
  } else {
    stored.sheetApplied = entryAmount(stored);
    ensureSheetItem(stored.store, stored.item, stored.tickets, null);
    queueCount(stored, delta);
    nudgeCatalogCounts(stored.store, stored.item, stored.section, delta);
  }
  writeJSON(KEYS.session, session);
  return session.entries.find((existing) => existing.id === savedId) || null;
}

export function removeCount(id) {
  const session = readSession();
  const existing = session.entries.find((entry) => entry.id === id);
  session.entries = session.entries.filter((entry) => entry.id !== id);
  writeJSON(KEYS.session, session);
  const current = existing && isCurrentMonthEntry(existing, existing.store);
  if (existing && current && sheetEnabled() && !testingOn()) {
    const applied = amountOf(existing.sheetApplied);
    if (applied.pieces || applied.ounces || applied.quarters) {
      enqueue({
        action: "applyCount",
        store: existing.store,
        item: existing.item,
        section: existing.section,
        kind: existing.kind,
        entryId: existing.id,
        undo: true,
        tab: existing.tab || activeMonth(existing.store).tab,
        delta: {
          pieces: -applied.pieces,
          ounces: -applied.ounces,
          quarters: -applied.quarters,
        },
      });
      nudgeCatalogCounts(existing.store, existing.item, existing.section, {
        pieces: -applied.pieces,
        ounces: -applied.ounces,
        quarters: -applied.quarters,
      });
    }
  }
  return getCounts();
}

export function clearSession() {
  const session = readSession();
  session.entries = [];
  writeJSON(KEYS.session, session);
}

function packAliasNames(itemName) {
  const names = [];
  const add = (value) => {
    const trimmed = String(value || "").trim();
    if (!trimmed) return;
    const key = trimmed.replace(/\s+/g, " ").toLowerCase();
    if (names.some((name) => name.replace(/\s+/g, " ").toLowerCase() === key)) return;
    names.push(trimmed);
  };
  add(itemName);
  const wanted = new Set(names.map((name) => name.replace(/\s+/g, " ").toLowerCase()));
  const rows = cachedBarcodeRows() || REAL_BARCODES;
  let grew = true;
  while (grew) {
    grew = false;
    for (const row of rows) {
      const wpr = String(row.WPR || "").trim();
      const cpr = String(row.CPR || "").trim();
      const hit = (wpr && wanted.has(wpr.replace(/\s+/g, " ").toLowerCase()))
        || (cpr && wanted.has(cpr.replace(/\s+/g, " ").toLowerCase()));
      if (!hit) continue;
      const before = names.length;
      add(wpr);
      add(cpr);
      if (wpr) wanted.add(wpr.replace(/\s+/g, " ").toLowerCase());
      if (cpr) wanted.add(cpr.replace(/\s+/g, " ").toLowerCase());
      if (names.length !== before) grew = true;
    }
  }
  return names;
}

function packNameKey(name) {
  return "name:" + String(name || "").trim().replace(/\s+/g, " ").toLowerCase();
}

function packJobKey(itemName) {
  const aliases = packAliasNames(itemName).map((name) => name.replace(/\s+/g, " ").toLowerCase()).sort();
  return aliases[0] || String(itemName || "").trim().toLowerCase();
}

function packRecordForName(itemName) {
  const packs = readPacks();
  const aliases = packAliasNames(itemName);
  for (const name of aliases) {
    const shared = packRecord(packs[packNameKey(name)]);
    if (shared) return shared;
  }
  for (const name of aliases) {
    for (const store of ["WPR", "CPR"]) {
      const legacy = packRecord(packs[store + ":" + name]);
      if (legacy) return legacy;
    }
  }
  const wanted = new Set(aliases.map((name) => name.replace(/\s+/g, " ").toLowerCase()));
  for (const [key, value] of Object.entries(packs)) {
    const split = key.indexOf(":");
    if (split < 0) continue;
    const item = key.slice(split + 1).trim().replace(/\s+/g, " ").toLowerCase();
    if (!wanted.has(item)) continue;
    const record = packRecord(value);
    if (record) return record;
  }
  return null;
}

function writeSharedPack(itemName, record) {
  const packs = readPacks();
  for (const name of packAliasNames(itemName)) {
    packs[packNameKey(name)] = record;
    packs["WPR:" + name] = record;
    packs["CPR:" + name] = record;
  }
  mem.packs = packs;
  writeJSON(KEYS.packs, packs);
}

function barcodeRowPack(row) {
  if (!row || typeof row !== "object") return null;
  const record = packFromSheetRow(row);
  if (!record || (!record.bag && !record.box)) return null;
  return { bag: record.bag, box: record.box, explicit: true };
}

function applyBarcodePacks(rows) {
  const packs = readPacks();
  let changed = false;
  for (const row of rows || []) {
    const record = barcodeRowPack(row);
    if (!record) continue;
    for (const name of [row.WPR, row.CPR]) {
      const trimmed = String(name || "").trim();
      if (!trimmed) continue;
      packs[packNameKey(trimmed)] = record;
      packs["WPR:" + trimmed] = record;
      packs["CPR:" + trimmed] = record;
      changed = true;
    }
  }
  if (!changed) return;
  mem.packs = packs;
  writeJSON(KEYS.packs, packs);
}

function preferCompletePack(current, incoming) {
  if (!current) return incoming;
  if (!incoming) return current;
  const currentScore = (current.bag ? 1 : 0) + (current.box ? 1 : 0);
  const incomingScore = (incoming.bag ? 1 : 0) + (incoming.box ? 1 : 0);
  if (incomingScore > currentScore) {
    return {
      bag: incoming.bag != null ? incoming.bag : current.bag,
      box: incoming.box != null ? incoming.box : current.box,
      explicit: incoming.explicit || current.explicit,
    };
  }
  return {
    bag: current.bag != null ? current.bag : incoming.bag,
    box: current.box != null ? current.box : incoming.box,
    explicit: current.explicit || incoming.explicit,
  };
}

function namesWithBarcodePacks() {
  const names = new Set();
  for (const row of cachedBarcodeRows() || []) {
    if (!barcodeRowPack(row)) continue;
    for (const name of [row.WPR, row.CPR]) {
      const key = String(name || "").trim().replace(/\s+/g, " ").toLowerCase();
      if (key) names.add(key);
    }
  }
  return names;
}

export function getItemPacks(store, itemName) {
  const record = packRecordForName(itemName) || packRecord(readPacks()[store + ":" + itemName]);
  if (!record) return null;
  return { bag: record.bag, box: record.box, explicit: record.explicit };
}

export function getPack(store, itemName) {
  const record = packRecordForName(itemName) || packRecord(readPacks()[store + ":" + itemName]);
  if (!record || (!record.bag && !record.box)) return null;
  if (record.bag && record.box) {
    return { size: record.box, unit: "box", bag: record.bag, box: record.box };
  }
  if (record.bag) return { size: record.bag, unit: "bag" };
  return { size: record.box, unit: "box" };
}

export function getPackSize(store, itemName) {
  const pack = getPack(store, itemName);
  return pack ? pack.size : null;
}

function writePackRecord(store, name, record) {
  writeSharedPack(name, record);
  const packs = readPacks();
  packs[store + ":" + name] = record;
  mem.packs = packs;
  writeJSON(KEYS.packs, packs);
}

function packSaveCode(store, name) {
  const codes = barcodesForName(store, name);
  if (codes.length) return codes[0];
  const other = otherStoreId(store);
  if (!other) return "";
  for (const alias of packAliasNames(name)) {
    const found = barcodesForName(other, alias);
    if (found.length) return found[0];
  }
  return "";
}

// Remember how many pieces are in one pack. Inner and case are the names on screen.
// The phone still stores the older bag and box keys so a saved size keeps loading.
// Written to the Pack Sizes tab unless Testing mode is on.
export function savePackSize(store, itemName, size, unit) {
  const name = String(itemName || "").trim();
  const count = positivePack(size);
  if (!name || (store !== "WPR" && store !== "CPR") || !count) return null;
  const word = isInnerWord(unit) ? "bag" : "box";
  writePackRecord(store, name, {
    bag: word === "bag" ? count : null,
    box: word === "bag" ? null : count,
    explicit: true,
  });
  if (sheetEnabled() && !testingOn()) {
    enqueue({
      action: "savePackSize",
      store,
      item: name,
      code: packSaveCode(store, name),
      size: count,
      unit: word,
      bag: word === "bag" ? count : "",
      box: word === "bag" ? "" : count,
      inner: word === "bag" ? count : "",
      case: word === "bag" ? "" : count,
    });
  }
  return { size: count, unit: word };
}

// Save pieces in an inner and pieces in a case. Either one may be blank.
// A name-only size is left on the phone until Cassidy changes it.
export function saveItemPacks(store, itemName, bag, box) {
  const name = String(itemName || "").trim();
  const perBag = positivePack(bag);
  const perBox = positivePack(box);
  if (!name || (store !== "WPR" && store !== "CPR")) return null;
  const had = packRecordForName(name);
  writePackRecord(store, name, { bag: perBag, box: perBox, explicit: true });
  if (sheetEnabled() && !testingOn()) {
    if (!perBag && !perBox) {
      if (had) {
        enqueue({
          action: "savePackSize",
          store,
          item: name,
          code: packSaveCode(store, name),
          clear: true,
          bag: "",
          box: "",
          inner: "",
          case: "",
          size: "",
          unit: "",
        });
      }
    } else {
      enqueue({
        action: "savePackSize",
        store,
        item: name,
        code: packSaveCode(store, name),
        size: perBox || perBag,
        unit: perBox ? "box" : "bag",
        bag: perBag || "",
        box: perBox || "",
        inner: perBag || "",
        case: perBox || "",
      });
    }
  }
  return { bag: perBag, box: perBox };
}

function readContainers() {
  if (mem.containers == null) {
    const saved = readJSON(KEYS.containers, []);
    mem.containers = Array.isArray(saved) ? saved : [];
  }
  return mem.containers;
}

function applyContainers(rows) {
  const local = readContainers().filter((row) => row.localOnly);
  const names = new Set((rows || []).map((row) => String(row.name || "").trim().toLowerCase()));
  mem.containers = [...(rows || []), ...local.filter((row) => !names.has(String(row.name || "").trim().toLowerCase()))];
  writeJSON(KEYS.containers, mem.containers);
}

export function listContainers() {
  return readContainers().map((row) => ({
    name: String(row.name || "").trim(),
    lb: Number(row.lb) || 0,
    oz: Number(row.oz) || 0,
  })).filter((row) => row.name);
}

export function saveContainer(name, lb, oz) {
  const trimmed = String(name || "").trim();
  const pounds = Number(lb) || 0;
  const ounces = Number(oz) || 0;
  if (!trimmed || pounds < 0 || ounces < 0) return null;
  const rows = readContainers().filter((row) => String(row.name || "").trim().toLowerCase() !== trimmed.toLowerCase());
  rows.push({ name: trimmed, lb: pounds, oz: ounces, localOnly: true });
  mem.containers = rows;
  writeJSON(KEYS.containers, rows);
  if (sheetEnabled() && !testingOn()) {
    enqueue({ action: "saveContainer", name: trimmed, lb: pounds, oz: ounces });
  }
  return { name: trimmed, lb: pounds, oz: ounces };
}

export function lastContainer(store, itemName) {
  const map = readJSON(KEYS.lastContainer, {});
  return map[store + ":" + itemName] || "";
}

export function rememberContainer(store, itemName, containerName) {
  const map = readJSON(KEYS.lastContainer, {});
  map[store + ":" + itemName] = containerName || "";
  writeJSON(KEYS.lastContainer, map);
}

function readBackContainers() {
  if (mem.backContainers == null) {
    const saved = readJSON(KEYS.backContainers, []);
    mem.backContainers = Array.isArray(saved) ? saved : [];
  }
  return mem.backContainers;
}

function applyBackContainers(rows) {
  mem.backContainers = Array.isArray(rows) ? rows : [];
  writeJSON(KEYS.backContainers, mem.backContainers);
}

export function backOptions(store, itemName) {
  const wanted = String(itemName || "").trim().toLowerCase();
  if (!wanted || (store !== "WPR" && store !== "CPR")) return [];
  const saved = readMeasures().back || {};
  return readBackContainers().filter((row) => {
    const label = String(store === "CPR" ? row.CPR : row.WPR || "").trim().toLowerCase();
    return label && label === wanted && String(row.container || "").trim();
  }).map((row) => {
    const container = String(row.container).trim();
    const key = store + ":" + itemName + ":" + container;
    const full = saved[key] > 0 ? saved[key] : row.fullCount;
    return { container, fullCount: full > 0 ? Number(full) : null };
  });
}

export function containerPieces(fullCount, quarters) {
  if (!(Number(fullCount) > 0)) return null;
  return Math.round(Number(fullCount) * Number(quarters) / 4);
}

export function saveBackFull(store, itemName, container, pieces) {
  const name = String(itemName || "").trim();
  const box = String(container || "").trim();
  const count = Number(pieces);
  if (!name || !box || (store !== "WPR" && store !== "CPR")) return null;
  if (!Number.isSafeInteger(count) || count <= 0) return null;
  const saved = readMeasures();
  saved.back = saved.back || {};
  saved.back[store + ":" + name + ":" + box] = count;
  mem.measures = saved;
  writeJSON(KEYS.measures, saved);
  if (sheetEnabled() && !testingOn()) {
    enqueue({ action: "saveBackFull", store, item: name, container: box, pieces: count });
  }
  return count;
}

function readLinks() {
  if (mem.links == null) {
    const saved = readJSON(KEYS.barcodeLinks, []);
    mem.links = Array.isArray(saved) ? saved : [];
  }
  return mem.links;
}

function writeLinks(links) {
  mem.links = links.slice(0, 10);
  writeJSON(KEYS.barcodeLinks, mem.links);
}

function rememberBarcodeLink(link) {
  const links = readLinks();
  const row = {
    id: makeId(),
    at: Date.now(),
    undone: false,
    synced: false,
    previousName: "",
    mode: "",
    ...link,
  };
  writeLinks([row, ...links.filter((item) => item.code !== row.code || item.store !== row.store)]);
  return row;
}

function noteBarcodeSynced(linkId, result) {
  if (!linkId || !result) return;
  const links = readLinks();
  const link = links.find((item) => item.id === linkId);
  if (!link) return;
  link.synced = true;
  link.mode = result.mode || "";
  link.row = result.row || 0;
  link.previousName = result.previousName || "";
  writeLinks(links);
}

export function getBarcodeLinks() {
  return readLinks().slice(0, 10).map((item) => ({ ...item }));
}

export function undoBarcodeLink(linkId) {
  const links = readLinks();
  const link = links.find((item) => item.id === linkId);
  if (!link || link.undone) return null;
  const learned = readLearned();
  delete learned[link.store + ":" + link.normalized];
  mem.learned = learned;
  writeJSON(KEYS.learned, learned);
  const box = readOutbox().filter((job) => !(job.action === "saveBarcode" && job.linkId === link.id));
  writeOutbox(box);
  link.undone = true;
  writeLinks(links);
  if (link.synced && sheetEnabled() && !testingOn()) {
    enqueue({
      action: "undoBarcode",
      store: link.store,
      code: link.code,
      name: link.name,
      previousName: link.previousName || "",
      mode: link.mode || "updated",
    });
  }
  return { ...link };
}

function applyPackSizes(rows) {
  const packs = readPacks();
  const barcodePacked = namesWithBarcodePacks();
  const mergedByName = new Map();
  for (const row of rows || []) {
    const name = String(row && row.item || "").trim();
    if (!name) continue;
    const aliases = packAliasNames(name);
    if (aliases.some((alias) => barcodePacked.has(alias.replace(/\s+/g, " ").toLowerCase()))) continue;
    const key = packJobKey(name);
    const current = mergedByName.get(key) || packRecordForName(name);
    const incoming = mergePackRow(current, { ...row, store: row.store || "WPR" });
    if (!incoming) continue;
    const merged = preferCompletePack(current, incoming);
    mergedByName.set(key, merged);
    for (const alias of aliases) {
      packs[packNameKey(alias)] = merged;
      packs["WPR:" + alias] = merged;
      packs["CPR:" + alias] = merged;
    }
  }
  mem.packs = packs;
  writeJSON(KEYS.packs, packs);
}

export function getPrefs() {
  const saved = readJSON(KEYS.prefs, {});
  const store = saved.store === "WPR" || saved.store === "CPR" ? saved.store : null;
  const section = SECTIONS.includes(saved.section) ? saved.section : null;
  return {
    store,
    section: store ? section : null,
    zoomSide: saved.zoomSide === "left" ? "left" : "right",
  };
}

export function savePrefs(store, section) {
  const saved = readJSON(KEYS.prefs, {});
  writeJSON(KEYS.prefs, {
    ...saved,
    store: store || null,
    section: section || null,
  });
}

export function saveZoomSide(side) {
  const saved = readJSON(KEYS.prefs, {});
  const zoomSide = side === "left" ? "left" : "right";
  writeJSON(KEYS.prefs, { ...saved, zoomSide });
  return zoomSide;
}

export function resetLocalData() {
  mem.learned = {};
  mem.session = { nextId: 1, entries: [] };
  mem.packs = {};
  mem.added = { WPR: [], CPR: [] };
  mem.catalog = {};
  mem.barcodes = undefined;
  mem.outbox = [];
  mem.perOz = {};
  mem.binItems = [];
  mem.measures = { fullBin: {}, front: {}, back: {} };
  mem.containers = [];
  mem.backContainers = [];
  mem.links = [];
  mem.quickGroups = null;
  writeJSON(KEYS.learned, mem.learned);
  writeJSON(KEYS.session, mem.session);
  writeJSON(KEYS.packs, mem.packs);
  writeJSON(KEYS.added, mem.added);
  writeJSON(KEYS.prefs, {});
  writeJSON(KEYS.catalog, {});
  writeJSON(KEYS.outbox, []);
  writeJSON(KEYS.testing, {});
  writeJSON(KEYS.connection, {});
  writeJSON(KEYS.status, {});
  writeJSON(KEYS.perOz, {});
  writeJSON(KEYS.binItems, []);
  writeJSON(KEYS.measures, mem.measures);
  writeJSON(KEYS.containers, []);
  writeJSON(KEYS.backContainers, []);
  writeJSON(KEYS.barcodeLinks, []);
  writeJSON(KEYS.lastContainer, {});
  try {
    globalThis.localStorage?.removeItem(KEYS.quickGroups);
  } catch {
    // ignore
  }
  try {
    globalThis.localStorage?.removeItem(KEYS.barcodes);
  } catch {
    // ignore
  }
}

// Drop the in-memory cache so the next read comes from localStorage.
export function reloadLocalData() {
  mem.learned = null;
  mem.session = null;
  mem.packs = null;
  mem.added = null;
  mem.catalog = null;
  mem.barcodes = undefined;
  mem.outbox = null;
  mem.perOz = null;
  mem.binItems = undefined;
  mem.measures = null;
  mem.containers = null;
  mem.backContainers = null;
  mem.links = null;
  mem.quickGroups = null;
}
