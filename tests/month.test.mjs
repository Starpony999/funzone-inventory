import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { beforeEach, describe, test } from "node:test";
import { monthTabName } from "../js/sheetmap.js";
import {
  getCounts,
  isCurrentMonthEntry,
  reloadLocalData,
  removeCount,
  resetLocalData,
  saveCount,
  setSheetClient,
  whenSheetIdle,
} from "../js/data.js";

const store = new Map();
globalThis.localStorage = {
  getItem: (key) => (store.has(key) ? store.get(key) : null),
  setItem: (key, value) => store.set(key, String(value)),
  removeItem: (key) => store.delete(key),
  clear: () => store.clear(),
};

beforeEach(async () => {
  setSheetClient(null);
  await whenSheetIdle();
  resetLocalData();
});

function previousMonth(storeId = "WPR") {
  const date = new Date();
  date.setDate(1);
  date.setMonth(date.getMonth() - 1);
  return {
    month: date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0"),
    tab: monthTabName(storeId, date),
  };
}

function recordingClient() {
  const calls = [];
  setSheetClient(async (payload) => {
    calls.push(payload);
    if (payload.action === "getCatalog") {
      return { ok: true, tab: monthTabName(payload.store || "WPR", new Date()), items: [], barcodes: [] };
    }
    return { ok: true, updates: {}, skipped: [], scriptVersion: 10 };
  });
  return calls;
}

function rewriteSession(mutator) {
  const session = JSON.parse(localStorage.getItem("fz-session"));
  mutator(session);
  localStorage.setItem("fz-session", JSON.stringify(session));
  reloadLocalData();
}

function dough(count) {
  return {
    store: "WPR",
    section: "Back",
    item: "MadLab Wonder Dough",
    tickets: 50,
    kind: "count",
    count,
    loose: count,
  };
}

describe("cross-month session", { concurrency: false }, () => {
  test("saving a count tags the entry with this month and tab", async () => {
    recordingClient();
    const saved = saveCount(dough(38));
    await whenSheetIdle();
    const now = new Date();
    const month = now.getFullYear() + "-" + String(now.getMonth() + 1).padStart(2, "0");
    assert.equal(saved.month, month);
    assert.equal(saved.tab, monthTabName("WPR", now));
    assert.equal(isCurrentMonthEntry(saved, "WPR"), true);
  });

  test("edit, remove, and replace after a month rollover never subtract from the new month", async () => {
    const calls = recordingClient();
    const saved = saveCount(dough(38));
    await whenSheetIdle();
    const earlier = previousMonth();
    rewriteSession((session) => {
      session.entries[0].month = earlier.month;
      session.entries[0].tab = earlier.tab;
    });

    const edited = saveCount({ ...dough(24), id: saved.id });
    await whenSheetIdle();
    assert.equal(edited.count, 24);
    assert.equal(isCurrentMonthEntry(edited, "WPR"), true);

    rewriteSession((session) => {
      session.entries[0].month = earlier.month;
      session.entries[0].tab = earlier.tab;
      session.entries[0].sheetApplied = { pieces: 38, ounces: 0, quarters: 0 };
    });
    removeCount(saved.id);
    await whenSheetIdle();

    const leftover = saveCount(dough(38));
    await whenSheetIdle();
    rewriteSession((session) => {
      const row = session.entries.find((entry) => entry.id === leftover.id);
      row.month = earlier.month;
      row.tab = earlier.tab;
    });
    const replaced = saveCount(dough(24), [leftover.id]);
    await whenSheetIdle();
    assert.equal(replaced.count, 24);

    const deltas = calls.filter((call) => call.action === "applyCount").map((call) => call.delta.pieces);
    assert.equal(deltas.includes(-14), false);
    assert.equal(deltas.includes(-38), false);
    assert.deepEqual(deltas.filter((pieces) => pieces < 0), []);
    assert.equal(deltas.filter((pieces) => pieces === 24).length, 2);
    assert.equal(calls.filter((call) => call.action === "applyCount").every((call) => call.tab && call.jobId), true);
  });

  test("legacy untagged session entries do not replace or send a subtraction", async () => {
    const calls = recordingClient();
    localStorage.setItem("fz-session", JSON.stringify({
      nextId: 2,
      entries: [{
        id: 1,
        store: "WPR",
        section: "Back",
        item: "MadLab Wonder Dough",
        tickets: 50,
        kind: "count",
        count: 38,
        loose: 38,
        sheetApplied: { pieces: 38, ounces: 0, quarters: 0 },
        sheetSync: "saved",
      }],
    }));
    reloadLocalData();
    assert.equal(isCurrentMonthEntry({ store: "WPR", item: "MadLab Wonder Dough" }, "WPR"), false);

    const replaced = saveCount(dough(24), [1]);
    await whenSheetIdle();
    assert.equal(replaced.count, 24);

    localStorage.setItem("fz-session", JSON.stringify({
      nextId: 3,
      entries: [{
        id: 2,
        store: "WPR",
        section: "Back",
        item: "MadLab Wonder Dough",
        tickets: 50,
        kind: "count",
        count: 38,
        sheetApplied: { pieces: 38, ounces: 0, quarters: 0 },
      }],
    }));
    reloadLocalData();
    removeCount(2);
    await whenSheetIdle();

    const counts = calls.filter((call) => call.action === "applyCount");
    assert.equal(counts.length, 1);
    assert.equal(counts[0].delta.pieces, 24);
    assert.equal(counts.some((call) => call.delta.pieces < 0), false);
  });

  test("reading the session drops prior-month entries without writing the sheet", async () => {
    const calls = recordingClient();
    const earlier = previousMonth();
    const now = new Date();
    const currentMonth = now.getFullYear() + "-" + String(now.getMonth() + 1).padStart(2, "0");
    localStorage.setItem("fz-session", JSON.stringify({
      nextId: 4,
      entries: [
        {
          id: 1,
          store: "WPR",
          section: "Back",
          item: "MadLab Wonder Dough",
          kind: "count",
          count: 38,
          month: earlier.month,
          tab: earlier.tab,
          sheetApplied: { pieces: 38, ounces: 0, quarters: 0 },
        },
        {
          id: 2,
          store: "WPR",
          section: "Back",
          item: "Dum Dum Pops",
          kind: "count",
          count: 4,
          sheetApplied: { pieces: 4, ounces: 0, quarters: 0 },
        },
        {
          id: 3,
          store: "WPR",
          section: "Back",
          item: "Samurai Sword",
          kind: "count",
          count: 2,
          month: currentMonth,
          tab: monthTabName("WPR", now),
          sheetApplied: { pieces: 2, ounces: 0, quarters: 0 },
        },
      ],
    }));
    reloadLocalData();
    const kept = getCounts();
    await whenSheetIdle();
    assert.deepEqual(kept.map((entry) => entry.item), ["Samurai Sword"]);
    assert.equal(calls.filter((call) => call.action === "applyCount").length, 0);
    assert.equal(JSON.parse(localStorage.getItem("fz-sheet-outbox") || "[]").length, 0);
  });

  test("Front short-bin counts and typed negative counts still save as negative", async () => {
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
    saveCount({
      store: "WPR",
      section: "Back",
      item: "Dum Dum Pops",
      tickets: 20,
      kind: "count",
      count: -12,
      loose: -12,
    });
    await whenSheetIdle();
    const counts = calls.filter((call) => call.action === "applyCount");
    assert.equal(counts[0].delta.pieces, -48);
    assert.equal(counts[0].delta.allowNegative, true);
    assert.equal(counts[1].delta.pieces, -12);
    assert.equal(getCounts()[0].count, -12);
    assert.equal(getCounts()[1].count, -48);
  });

  test("duplicate prompts ignore earlier-month and untagged leftovers", () => {
    const src = readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
    const countsIn = src.slice(src.indexOf("function countsIn("), src.indexOf("function earlierHere("));
    const countsInSection = src.slice(src.indexOf("function countsInSection("), src.indexOf("function saveGroup("));
    assert.match(countsIn, /isCurrentMonthEntry\(entry, state\.store\)/);
    assert.match(countsInSection, /isCurrentMonthEntry\(entry, state\.store\)/);
  });
});
