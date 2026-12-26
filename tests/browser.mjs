// End-to-end check of the counting flow in headless Chrome.
// Run with a local server: python3 -m http.server 4173
// NODE_PATH must include puppeteer-core.

import assert from "node:assert/strict";
import fs from "node:fs";
import puppeteer from "puppeteer-core";

const base = process.env.FZ_URL || "http://127.0.0.1:4173/";
const outDir = process.env.FZ_SHOTS || "/tmp/fz-shots";
fs.mkdirSync(outDir, { recursive: true });

const errors = [];

function shot(page, name) {
  return page.screenshot({ path: `${outDir}/${name}.png`, fullPage: true });
}

async function text(page) {
  return page.evaluate(() => document.body.innerText);
}

async function see(page, expected) {
  await page.waitForFunction((needle) => document.body.innerText.includes(needle), { timeout: 5000 }, expected);
}

async function click(page, selector) {
  await page.waitForSelector(selector, { timeout: 5000 });
  await page.click(selector);
}

async function pad(page, keys) {
  for (const key of keys) {
    await click(page, `[data-action="pad"][data-key="${key}"]`);
  }
}

async function keypadBox(page) {
  return page.$eval(".pad", (el) => {
    const rect = el.getBoundingClientRect();
    return { top: rect.top, height: rect.height };
  });
}

async function showKeypad(page) {
  await page.waitForSelector(".pad");
  await page.evaluate(() => {
    const target = document.querySelector(".pad.ops") || document.querySelector(".pad");
    target.scrollIntoView({ block: "end" });
  });
}

async function tapPad(page, keys) {
  for (const key of keys) {
    await page.$eval(`[data-action="pad"][data-key="${key}"]`, (el) => el.click());
  }
}

async function tapField(page, field) {
  await page.$eval(`[data-action="field"][data-field="${field}"]`, (el) => el.click());
}

function assertKeypadStill(before, after, label) {
  assert.equal(after.top, before.top, `${label}: keypad top moved from ${before.top} to ${after.top}`);
  assert.equal(after.height, before.height, `${label}: keypad height changed from ${before.height} to ${after.height}`);
}

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || "/usr/local/bin/google-chrome",
  headless: "new",
  args: [
    "--no-sandbox",
    "--disable-gpu",
    "--use-fake-ui-for-media-stream",
    "--use-fake-device-for-media-stream",
  ],
});

try {
  const page = await browser.newPage();
  page.on("pageerror", (err) => errors.push(String(err)));
  await page.evaluateOnNewDocument(() => {
    try {
      localStorage.setItem("fz-bin-items", JSON.stringify([
        { short: "Dum Dum", WPR: "Dum Dum Pops", CPR: "Dum Dum Pops", doubleBin: true },
        { short: "Samurai", WPR: "Samurai Sword", CPR: "", doubleBin: false },
      ]));
    } catch {
      // about:blank has no storage. The real page still gets the list.
    }
  });
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await page.goto(base, { waitUntil: "networkidle0" });
  await see(page, "Which store?");
  assert.equal((await text(page)).includes("Showing sample items"), false);
  await shot(page, "01-store");

  await click(page, '[data-action="store"][data-store="WPR"]');
  await see(page, "Where are you counting?");
  await click(page, '[data-action="section"][data-section="Front"]');
  await see(page, "Scan with camera");
  assert.match(await text(page), /WPR · Front/);
  await shot(page, "02-scan");

  await click(page, '[data-action="start-camera"]');
  await page.waitForFunction(() => {
    const wrap = document.getElementById("camWrap");
    const engine = document.getElementById("engine");
    return (wrap && !wrap.hidden) || (engine && engine.textContent.trim().length > 0);
  }, { timeout: 8000 });
  await shot(page, "03-camera");
  const cameraOn = await page.$eval("#camWrap", (el) => !el.hidden).catch(() => false);
  if (cameraOn) {
    const engine = await page.$eval("#engine", (el) => el.textContent);
    assert.match(engine, /barcode reader/i);
    await click(page, '[data-action="stop-camera"]');
    await page.waitForSelector("#finder:not([hidden])");
  }

  await page.type("#typed", "011206003210");
  await click(page, '[data-action="lookup"]');
  await see(page, "Giant Smarties (36/box)");
  await see(page, "How are you counting it?");
  assert.equal((await text(page)).includes("Count instead"), false);
  await click(page, '[data-action="kind-count"]');
  await see(page, "How many pieces?");
  assert.equal((await text(page)).includes("Inners or cases?"), false);
  assert.equal((await text(page)).includes("Full boxes"), false);
  await pad(page, ["7", "5"]);
  await see(page, "75 pcs");
  await shot(page, "04-count");
  await click(page, '[data-action="save-count"]');
  await see(page, "Saved");
  await see(page, "75 pcs");

  await click(page, '[data-action="edit"]');
  await see(page, "75");
  await pad(page, ["del", "6"]);
  await see(page, "76 pcs");
  await click(page, '[data-action="save-count"]');
  await see(page, "76 pcs");
  await shot(page, "05-saved");

  await click(page, '[data-action="scan-next"]');
  await page.type("#typed", "011206003210");
  await click(page, '[data-action="lookup"]');
  await click(page, '[data-action="kind-count"]');
  await pad(page, ["3", "6"]);
  await click(page, '[data-action="save-count"]');
  await see(page, "Already counted in Front: 76 pcs");
  await see(page, "Yes, add it");
  await see(page, "Replace the earlier one");
  await see(page, "Save in Back");
  await see(page, "Save in Break Room");
  await see(page, "No, cancel");
  await shot(page, "06-duplicate");
  await click(page, '[data-action="dup-add"]');
  await see(page, "112 pcs");
  assert.match(await text(page), /Counted more than once in the same section/);

  await click(page, '[data-action="menu"]');
  await click(page, '[data-action="change-section"]');
  await see(page, "Where are you counting?");
  await click(page, '[data-action="section"][data-section="Back"]');
  await page.type("#typed", "041116023459");
  await click(page, '[data-action="lookup"]');
  await see(page, "Dum Dum Pops");
  assert.equal((await text(page)).includes("Bin percentage"), false);
  await shot(page, "07-back-no-bin");
  await click(page, '[data-action="kind-weight"]');
  await pad(page, ["1"]);
  await see(page, "76 pcs");
  await shot(page, "08-weight");
  await click(page, '[data-action="save-weight"]');
  await see(page, "Which container?");
  await see(page, "No container");
  await click(page, '[data-action="save-container-choice"]');
  await see(page, "Saved");

  await click(page, '[data-action="menu"]');
  await click(page, '[data-action="change-section"]');
  await click(page, '[data-action="section"][data-section="Front"]');
  await page.type("#typed", "041116023459");
  await click(page, '[data-action="lookup"]');
  await see(page, "How many pieces fit in the front of the bin?");
  await pad(page, ["4", "0"]);
  await click(page, '[data-action="save-measure"]');
  await see(page, "How full is the bin?");
  await see(page, "Count instead");
  assert.equal((await text(page)).includes("How are you counting it?"), false);
  await see(page, "Quarter");
  await click(page, '[data-action="bin"][data-q="1"]');
  await see(page, "Saved");
  assert.equal((await text(page)).includes("second bin"), false);
  await see(page, "125 pcs");
  assert.match(await text(page), /Front 125 \+ Back 76 = 201/);

  await click(page, '[data-action="menu"]');
  await click(page, '[data-action="change-store"]');
  await click(page, '[data-action="store"][data-store="CPR"]');
  await click(page, '[data-action="section"][data-section="Front"]');
  await page.type("#typed", "075656049338");
  await click(page, '[data-action="lookup"]');
  await see(page, "Oh So Jelle Pets");
  await see(page, "isn't on this month's list yet");
  await see(page, "Saving this count will add it to that tab");
  await see(page, "How are you counting it?");
  assert.equal((await text(page)).includes("Sept 2026"), false);
  await shot(page, "09-off-list");

  await click(page, '[data-action="back"]');
  await page.type("#typed", "097138502094");
  await click(page, '[data-action="lookup"]');
  await see(page, "Which item is this?");
  await page.$eval("#search", (el) => {
    el.value = "Dum";
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await see(page, "Dum Dum Pops");
  assert.equal(await page.$$eval('[data-action="add-new"]', (els) => els.length), 0);
  await page.$eval("#search", (el) => {
    el.value = "Squeeze Pyramid";
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await see(page, "No match");
  await see(page, "Add as a new product");
  await shot(page, "14-add-product");
  await click(page, '[data-action="add-new"]');
  await see(page, "What's the product called?");
  assert.equal(await page.$eval("#newName", (el) => el.value), "Squeeze Pyramid");
  await click(page, '[data-action="new-name-continue"]');
  await see(page, "Add this product?");
  await see(page, "097138502094");
  await shot(page, "15-confirm-product");
  await click(page, '[data-action="back"]');
  await see(page, "What's the product called?");
  assert.equal(await page.$eval("#newName", (el) => el.value), "Squeeze Pyramid");
  await click(page, '[data-action="new-name-continue"]');
  await click(page, '[data-action="new-confirm"]');
  await see(page, "Ticket price");
  assert.equal(await page.$eval('[data-action="save-new-item"]', (el) => el.disabled), true);
  await shot(page, "16-ticket-price");
  await pad(page, ["2", "5", "0"]);
  await click(page, '[data-action="save-new-item"]');
  await see(page, "How are you counting it?");
  await see(page, "Squeeze Pyramid");
  await see(page, "250 tickets");
  await see(page, "New product, saved on this phone");
  await shot(page, "17-new-product");
  await click(page, '[data-action="kind-count"]');
  await pad(page, ["2"]);
  await click(page, '[data-action="save-count"]');
  await see(page, "Saved");
  await see(page, "Squeeze Pyramid");
  await see(page, "2 pcs");
  await click(page, '[data-action="scan-next"]');
  await page.type("#typed", "097138502094");
  await click(page, '[data-action="lookup"]');
  await see(page, "Squeeze Pyramid");
  assert.equal((await text(page)).includes("Which item is this?"), false);
  await click(page, '[data-action="back"]');

  await page.type("#typed", "097138501967");
  await click(page, '[data-action="lookup"]');
  await see(page, "Which item is this?");
  await page.type("#search", "Air");
  await see(page, "Airheads Bites");
  assert.equal((await text(page)).includes("Nintendo Switch 2"), false);
  await shot(page, "10-picker");
  await click(page, '[data-action="choose"][data-name="Airheads Bites"]');
  await see(page, "recognized next time");

  await click(page, '[data-action="back"]');
  await page.type("#typed", "097138501967");
  await click(page, '[data-action="lookup"]');
  await see(page, "Airheads Bites");
  assert.equal((await text(page)).includes("Which item is this?"), false);

  await click(page, '[data-action="back"]');
  await page.type("#typed", "041116023459");
  await click(page, '[data-action="lookup"]');
  await see(page, "How many pieces fit in the front of the bin?");
  await pad(page, ["4", "0"]);
  await click(page, '[data-action="save-measure"]');
  await see(page, "How full is the bin?");
  await click(page, '[data-action="bin"][data-q="1"]');
  await see(page, "Is there a second bin?");
  await shot(page, "11-second-bin");
  await click(page, '[data-action="bin-no"]');
  await see(page, "123 pcs");

  await click(page, '[data-action="scan-next"]');
  await page.type("#typed", "041116023459");
  await click(page, '[data-action="lookup"]');
  await see(page, "How full is the bin?");
  await click(page, '[data-action="bin"][data-q="2"]');
  await see(page, "Is there a second bin?");
  await click(page, '[data-action="bin-yes"]');
  await see(page, "How full is the second bin?");
  await click(page, '[data-action="bin"][data-q="4"]');
  await see(page, "Already counted in Front");
  await click(page, '[data-action="dup-replace"]');
  await see(page, "735 pcs");
  assert.equal((await text(page)).includes("123 pcs"), false);
  assert.match(await text(page), /Bin: Half \+ Full/);

  await click(page, '[data-action="scan-next"]');
  await page.type("#typed", "041116023459");
  await click(page, '[data-action="lookup"]');
  await see(page, "How full is the bin?");
  await click(page, '[data-action="bin"][data-q="4"]');
  await click(page, '[data-action="bin-no"]');
  await see(page, "Already counted in Front");
  await click(page, '[data-action="dup-cancel"]');
  await see(page, "Scan with camera");
  assert.match(await text(page), /735 pcs/);
  assert.equal((await text(page)).includes("1,225 pcs"), false);

  await page.reload({ waitUntil: "networkidle0" });
  await see(page, "Scan with camera");
  assert.match(await text(page), /CPR · Front/);
  assert.match(await text(page), /735 pcs/);
  await shot(page, "12-session-phone");

  const removeId = await page.$eval('[data-action="remove"]', (el) => el.dataset.id);
  const removeSelector = `[data-action="remove"][data-id="${removeId}"]`;
  await click(page, removeSelector);
  await see(page, "Are you sure?");
  await see(page, "Cancel");
  await shot(page, "12b-remove-confirm");
  await click(page, '.dialog [data-action="cancel-remove"]');
  await page.waitForFunction(() => !document.body.innerText.includes("Are you sure?"));
  assert.equal(await page.$(removeSelector) != null, true);
  assert.match(await text(page), /735 pcs/);

  await click(page, removeSelector);
  await see(page, "Are you sure?");
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => !document.body.innerText.includes("Are you sure?"));
  assert.equal(await page.$(removeSelector) != null, true);

  await click(page, removeSelector);
  await see(page, "Are you sure?");
  await page.mouse.click(8, 80);
  await page.waitForFunction(() => !document.body.innerText.includes("Are you sure?"));
  assert.equal(await page.$(removeSelector) != null, true);

  const phoneOverflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
  assert.equal(phoneOverflow, false);

  await page.setViewport({ width: 1280, height: 900 });
  await shot(page, "13-session-desktop");
  const desktopOverflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
  assert.equal(desktopOverflow, false);
  await click(page, removeSelector);
  await see(page, "Are you sure?");
  await click(page, '.dialog [data-action="cancel-remove"]');
  await page.waitForFunction(() => !document.body.innerText.includes("Are you sure?"));
  assert.equal(await page.$(removeSelector) != null, true);

  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await click(page, removeSelector);
  await see(page, "Are you sure?");
  await click(page, '[data-action="confirm-remove"]');
  await page.waitForFunction((selector) => !document.querySelector(selector), { timeout: 5000 }, removeSelector);
  assert.equal((await text(page)).includes("Are you sure?"), false);

  await click(page, '[data-action="menu"]');
  await click(page, '[data-action="clear-session"]');
  await see(page, "Start a new session?");
  await click(page, '[data-action="confirm-clear"]');
  assert.equal((await text(page)).includes("Counted this session"), false);

  await page.type("#typed", "097138501967");
  await click(page, '[data-action="lookup"]');
  await see(page, "Airheads Bites");
  assert.equal((await text(page)).includes("Which item is this?"), false);

  await click(page, '[data-action="back"]');
  await click(page, '[data-action="menu"]');
  await click(page, '[data-action="change-section"]');
  await click(page, '[data-action="section"][data-section="Back"]');
  await page.type("#typed", "028400090896");
  await click(page, '[data-action="lookup"]');
  await see(page, "Which item is this?");
  await page.type("#search", "flarp");
  await click(page, '[data-action="choose"][data-name="flarp Noise Putty"]');
  await click(page, '[data-action="kind-count"]');
  await see(page, "How many pieces?");
  await click(page, '[data-action="edit-packs"]');
  await see(page, "In an inner");
  await see(page, "In a case");
  await pad(page, ["2", "5"]);
  await click(page, '[data-action="field"][data-field="boxSize"]');
  await pad(page, ["1", "0", "0"]);
  await click(page, '[data-action="field"][data-field="bags"]');
  await pad(page, ["2"]);
  await click(page, '[data-action="field"][data-field="boxes"]');
  await pad(page, ["1"]);
  await click(page, '[data-action="field"][data-field="loose"]');
  await pad(page, ["3"]);
  await see(page, "153 pcs");
  await see(page, "2 inners × 25");
  await see(page, "1 case × 100");
  await click(page, '[data-action="edit-packs"]');
  await see(page, "Edit inner and case sizes");
  const banner = await page.$(".item-name");
  await banner.evaluate((el) => el.scrollIntoView({ block: "start" }));
  await page.screenshot({ path: `${outDir}/26-inner-and-case.png` });
  await click(page, '[data-action="save-count"]');
  await see(page, "153 pcs");
  await see(page, "2 inners × 25");
  await see(page, "1 case × 100");
  await click(page, '[data-action="scan-next"]');
  await page.type("#typed", "028400090896");
  await click(page, '[data-action="lookup"]');
  await click(page, '[data-action="kind-count"]');
  await see(page, "Inners");
  await see(page, "25 each");
  await see(page, "100 each");
  const remembered = await page.$$eval(".pack-row .lbl", (els) => els.map((el) => el.textContent.trim()));
  assert.equal(remembered[0].includes("25 each"), true);
  assert.equal(remembered[1].includes("100 each"), true);

  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await click(page, '[data-action="menu"]');
  await see(page, "TESTING MODE");
  await see(page, "Don't save counts");
  await see(page, "Don't save barcodes");
  await see(page, "Don't save new items");
  await see(page, "Reload from sheet");
  await see(page, "Recent barcode links");
  await click(page, '[data-action="testing"][data-flag="skipCounts"]');
  await see(page, "Not saving counts");
  assert.equal(await page.$eval(".badge.testing", (el) => el.textContent.trim()), "Testing");
  await page.screenshot({ path: `${outDir}/18-testing-menu.png` });
  await click(page, '[data-action="sheet-settings"]');
  await see(page, "Sheet connection");
  await see(page, "Web app link");
  await see(page, "PIN");
  await page.screenshot({ path: `${outDir}/19-sheet-settings.png` });
  await click(page, '[data-action="back"]');

  await click(page, '[data-action="menu"]');
  await click(page, '[data-action="change-store"]');
  await click(page, '[data-action="store"][data-store="WPR"]');
  await click(page, '[data-action="section"][data-section="Front"]');
  await page.type("#typed", "070330334412");
  await click(page, '[data-action="lookup"]');
  await see(page, "Princess Tiara");
  await click(page, '[data-action="kind-weight"]');
  await see(page, "Pieces by weight");
  await see(page, "Ounces");
  await pad(page, ["3", "0"]);
  await see(page, "30");
  await page.screenshot({ path: `${outDir}/20-pieces-per-10-oz.png` });
  await click(page, '[data-action="save-per10"]');
  await see(page, "Enter the weight");
  await click(page, '[data-action="field"][data-field="oz"]');
  await pad(page, ["1", "0"]);
  await see(page, "30 pcs");

  await click(page, '[data-action="back"]');
  await click(page, '[data-action="back"]');
  await see(page, "Or search by name or barcode");
  await page.click("#typed", { clickCount: 3 });
  await page.type("#typed", "samurai");
  await click(page, '[data-action="suggest"]');
  await see(page, "How many pieces fit in the front of the bin?");
  await page.screenshot({ path: `${outDir}/25-front-of-bin.png` });
  await pad(page, ["5", "0"]);
  await click(page, '[data-action="save-measure"]');
  await see(page, "How full is the bin?");
  await see(page, "Count instead");
  await page.screenshot({ path: `${outDir}/24-bin-items.png` });
  await click(page, '[data-action="count-instead"]');
  await see(page, "How many pieces?");
  await pad(page, ["1", "2", "0"]);
  await click(page, '[data-action="save-count"]');
  await see(page, "Is the front of the bin full?");
  await click(page, '[data-action="front-no"]');
  await see(page, "Count 120");
  await see(page, "front 50");
  await see(page, "70 pcs");
  await click(page, '[data-action="scan-next"]');
  await page.click("#typed", { clickCount: 3 });
  await page.type("#typed", "samurai");
  await click(page, '[data-action="suggest"]');
  await click(page, '[data-action="count-instead"]');
  await pad(page, ["1"]);
  await click(page, '[data-action="save-count"]');
  await see(page, "Is the front of the bin full?");
  await click(page, '[data-action="front-no"]');
  await see(page, "Already counted in Front");
  await click(page, '[data-action="dup-add"]');
  await see(page, "Count 1");
  await see(page, "front 50");
  await see(page, "-49 pcs");
  await page.screenshot({ path: `${outDir}/32-negative-front.png` });
  await click(page, '[data-action="scan-next"]');
  await page.type("#typed", "samurai");
  await click(page, '[data-action="suggest"]');
  await click(page, '[data-action="bin"][data-q="4"]');
  await see(page, "How many pieces fill one full bin?");
  await pad(page, ["4", "0"]);
  await click(page, '[data-action="save-measure"]');
  await see(page, "40 pcs");

  const zxingPage = await browser.newPage();
  zxingPage.on("pageerror", (err) => errors.push("zxing: " + String(err)));
  await zxingPage.evaluateOnNewDocument(() => {
    try { localStorage.clear(); } catch { /* about:blank has no storage */ }
    try { delete window.BarcodeDetector; } catch { /* already absent */ }
    try {
      Object.defineProperty(window, "BarcodeDetector", { value: undefined, configurable: true });
    } catch { /* ignore */ }
  });
  await zxingPage.setViewport({ width: 390, height: 844, isMobile: true });
  await zxingPage.goto(base, { waitUntil: "networkidle0" });
  await zxingPage.click('[data-action="store"][data-store="WPR"]');
  await zxingPage.click('[data-action="section"][data-section="Front"]');
  await see(zxingPage, "Or search by name or barcode");
  await zxingPage.type("#typed", "laser spin");
  await zxingPage.waitForSelector('[data-action="suggest"]');
  await see(zxingPage, "Laser Spin Top");
  await zxingPage.screenshot({ path: `${outDir}/21-name-search.png` });
  await zxingPage.click('[data-action="suggest"]');
  await see(zxingPage, "How are you counting it?");
  await see(zxingPage, "Laser Spin Top");
  await zxingPage.click('[data-action="back"]');
  await see(zxingPage, "Or search by name or barcode");
  await zxingPage.click("#typed", { clickCount: 3 });
  await zxingPage.type("#typed", "zzzz-not-a-product");
  await see(zxingPage, "No match.");
  await see(zxingPage, "Add as a new product");
  await zxingPage.click('[data-action="start-camera"]');
  await zxingPage.waitForFunction(() => {
    const engine = document.getElementById("engine");
    return engine && /barcode reader/i.test(engine.textContent);
  }, { timeout: 8000 });
  const zxingEngine = await zxingPage.$eval("#engine", (el) => el.textContent);
  assert.match(zxingEngine, /built-in barcode reader/i);
  assert.doesNotMatch(zxingEngine, /phone's built-in/);
  await see(zxingPage, "Fill the box with the barcode");
  const zoomOn = await zxingPage.$eval("#zoomRange", (el) => {
    const wrap = document.getElementById("camWrap");
    return !!wrap && !wrap.hidden && !el.disabled;
  });
  assert.equal(zoomOn, true);
  await zxingPage.$eval("#zoomRange", (el) => {
    el.value = "2";
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await zxingPage.waitForFunction(() => {
    const video = document.getElementById("video");
    return video && video.style.transform.includes("scale(2)");
  });
  await zxingPage.screenshot({ path: `${outDir}/22-camera-zoom.png` });
  await zxingPage.click('[data-action="stop-camera"]');

  const noticePage = await browser.newPage();
  noticePage.on("pageerror", (err) => errors.push("notice: " + String(err)));
  await noticePage.evaluateOnNewDocument(() => {
    try {
      localStorage.setItem("fz-sheet-connection", JSON.stringify({
        url: "https://sheets.example/exec",
        pin: "1234",
      }));
    } catch {
      // about:blank has no storage. The real page still gets the override.
    }
    window.fetch = () => Promise.reject(new Error("down"));
  });
  await noticePage.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await noticePage.goto(base, { waitUntil: "domcontentloaded" });
  await see(noticePage, "Showing sample items");
  await see(noticePage, "couldn't load the sheet");
  await see(noticePage, "Tap to retry");
  await noticePage.waitForSelector('[data-action="retry-catalog"]');
  await noticePage.screenshot({ path: `${outDir}/23-sample-catalog.png` });

  const extraContext = await browser.createBrowserContext();
  const extra = await extraContext.newPage();
  extra.on("pageerror", (err) => errors.push("extra: " + String(err)));
  await extra.evaluateOnNewDocument(() => {
    try {
      localStorage.setItem("fz-containers", JSON.stringify([{ name: "bucket", lb: 1, oz: 2 }]));
      localStorage.setItem("fz-bin-items", JSON.stringify([
        { short: "Dum Dum", WPR: "Dum Dum Pops", CPR: "Dum Dum Pops", doubleBin: true },
      ]));
      localStorage.setItem("fz-back-containers", JSON.stringify([
        { item: "Pops", WPR: "Dum Dum Pops", CPR: "Dum Dum Pops", container: "bucket", fullCount: 40 },
      ]));
    } catch {
      // about:blank has no storage. The real page still gets the lists.
    }
  });
  await extra.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await extra.goto(base, { waitUntil: "networkidle0" });
  await click(extra, '[data-action="store"][data-store="WPR"]');
  await click(extra, '[data-action="section"][data-section="Back"]');
  await extra.type("#typed", "041116023459");
  await click(extra, '[data-action="lookup"]');
  await see(extra, "Container");
  await click(extra, '[data-action="kind-container"]');
  await see(extra, "How full is the bucket?");
  await click(extra, '[data-action="back-q"][data-q="2"]');
  await see(extra, "Another container?");
  await see(extra, "Half bucket = 20 pcs");
  await click(extra, '[data-action="back-done"]');
  await see(extra, "Saved");
  await see(extra, "20 pcs");
  await extra.screenshot({ path: `${outDir}/27-back-container.png` });

  await click(extra, '[data-action="scan-next"]');
  await extra.click("#typed", { clickCount: 3 });
  await extra.type("#typed", "041116023459");
  await click(extra, '[data-action="lookup"]');
  await click(extra, '[data-action="kind-weight"]');
  await pad(extra, ["3"]);
  await click(extra, '[data-action="field"][data-field="oz"]');
  await pad(extra, ["4"]);
  await click(extra, '[data-action="save-weight"]');
  await see(extra, "Which container?");
  await click(extra, '[data-action="pick-container"][data-name="bucket"]');
  await see(extra, "3 lb 4 oz minus bucket 1 lb 2 oz = 2 lb 2 oz");
  await extra.screenshot({ path: `${outDir}/28-container-tare.png` });
  await click(extra, '[data-action="back"]');
  await click(extra, '[data-action="field"][data-field="lb"]');
  await pad(extra, ["del"]);
  await click(extra, '[data-action="field"][data-field="oz"]');
  await pad(extra, ["del", "4"]);
  await click(extra, '[data-action="save-weight"]');
  await click(extra, '[data-action="pick-container"][data-name="bucket"]');
  await see(extra, "That container weighs more than the scale");
  assert.equal(await extra.$eval('[data-action="save-container-choice"]', (el) => el.disabled), true);

  await click(extra, '[data-action="menu"]');
  await click(extra, '[data-action="change-section"]');
  await click(extra, '[data-action="section"][data-section="Front"]');
  await extra.click("#typed", { clickCount: 3 });
  await extra.type("#typed", "011206003210");
  await click(extra, '[data-action="lookup"]');
  await click(extra, '[data-action="kind-count"]');
  await extra.click("#countExpr", { clickCount: 3 });
  await extra.type("#countExpr", "3 x 6");
  await see(extra, "= 18");
  await see(extra, "18 pcs");
  await extra.screenshot({ path: `${outDir}/29-count-math.png` });

  await click(extra, '[data-action="back"]');
  await click(extra, '[data-action="back"]');
  await extra.click("#typed", { clickCount: 3 });
  await extra.type("#typed", "099999999999");
  await click(extra, '[data-action="lookup"]');
  await see(extra, "Which item is this?");
  await click(extra, '[data-action="choose"][data-name="Laser Spin Top (144/bag)"]');
  await see(extra, "Linked to Laser Spin Top (144/bag)");
  await see(extra, "Undo");
  await extra.screenshot({ path: `${outDir}/30-barcode-undo.png` });
  await click(extra, '[data-action="undo-link"]');
  assert.equal((await text(extra)).includes("Linked to Laser Spin Top (144/bag)"), false);
  await click(extra, '[data-action="menu"]');
  await click(extra, '[data-action="recent-links"]');
  await see(extra, "Recent barcode links");
  await see(extra, "Laser Spin Top (144/bag)");
  await see(extra, "undone");

  await click(extra, '[data-action="menu"]');
  await click(extra, '[data-action="change-section"]');
  await click(extra, '[data-action="section"][data-section="Front"]');
  await extra.click("#typed", { clickCount: 3 });
  await extra.type("#typed", "011206003210");
  await click(extra, '[data-action="lookup"]');
  await click(extra, '[data-action="kind-count"]');
  await pad(extra, ["1", "0"]);
  await click(extra, '[data-action="save-count"]');
  await see(extra, "Saved");
  await click(extra, '[data-action="scan-next"]');
  await extra.click("#typed", { clickCount: 3 });
  await extra.type("#typed", "011206003210");
  await click(extra, '[data-action="lookup"]');
  await click(extra, '[data-action="kind-count"]');
  await pad(extra, ["4"]);
  await click(extra, '[data-action="save-count"]');
  await see(extra, "Already counted in Front: 10 pcs");
  await see(extra, "This count: 4 pcs");
  await click(extra, '[data-action="dup-section"][data-section="Back"]');
  await see(extra, "Saved");
  assert.match(await text(extra), /WPR · Front/);
  await see(extra, "Front 10 + Back 4 = 14");
  await extra.screenshot({ path: `${outDir}/31-save-other-section.png` });

  await click(extra, '[data-action="scan-next"]');
  await extra.click("#typed", { clickCount: 3 });
  await extra.type("#typed", "011206003210");
  await click(extra, '[data-action="lookup"]');
  await click(extra, '[data-action="kind-count"]');
  await pad(extra, ["2"]);
  await click(extra, '[data-action="save-count"]');
  await see(extra, "Already counted in Front: 10 pcs");
  await click(extra, '[data-action="dup-section"][data-section="Back"]');
  await see(extra, "Already counted in Back: 4 pcs");
  await see(extra, "This count: 2 pcs");
  await see(extra, "Save in Break Room");
  await click(extra, '[data-action="dup-add"]');
  await see(extra, "Front 10 + Back 6 = 16");

  await click(extra, '[data-action="scan-next"]');
  await extra.click("#typed", { clickCount: 3 });
  await extra.type("#typed", "041116023459");
  await click(extra, '[data-action="lookup"]');
  await see(extra, "How many pieces fit in the front of the bin?");
  await pad(extra, ["4", "0"]);
  await click(extra, '[data-action="save-measure"]');
  await see(extra, "How full is the bin?");
  await click(extra, '[data-action="bin"][data-q="1"]');
  await see(extra, "Saved");
  await see(extra, "125 pcs");
  await click(extra, '[data-action="scan-next"]');
  await extra.click("#typed", { clickCount: 3 });
  await extra.type("#typed", "041116023459");
  await click(extra, '[data-action="lookup"]');
  await click(extra, '[data-action="bin"][data-q="1"]');
  await see(extra, "Already counted in Front");
  await click(extra, '[data-action="dup-section"][data-section="Break Room"]');
  await see(extra, "Saved");
  await see(extra, "Bin: Quarter (est.)");
  await see(extra, "Break Room");
  assert.match(await text(extra), /WPR · Front/);

  const legoContext = await browser.createBrowserContext();
  const legoPage = await legoContext.newPage();
  legoPage.on("pageerror", (err) => errors.push("lego: " + String(err)));
  await legoPage.evaluateOnNewDocument(() => {
    try {
      localStorage.setItem("fz-sheet-catalog", JSON.stringify({
        WPR: {
          tab: "WPR - Nov 2026",
          fetchedAt: Date.now(),
          items: [
            { name: "Lego 13,000", tickets: 13000 },
            { name: "Dum Dum Pops", tickets: 20 },
            { name: "Lego 8,000", tickets: 8000 },
            { name: "Monopoly Sparkle Edition", tickets: 6000 },
            { name: "Bluey Monopoly Junior", tickets: 4000 },
            { name: "Squishmallow 8in Dog", tickets: 2000 },
            { name: "2,000 Plush", tickets: 2000 },
            { name: "Melissa & Doug Elephant", tickets: 15000 },
            { name: "Melissa & Doug Dress-up shoes", tickets: 500 },
          ],
        },
      }));
    } catch {
      // about:blank has no storage. The real page still gets the list.
    }
  });
  await legoPage.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await legoPage.goto(base, { waitUntil: "networkidle0" });
  await click(legoPage, '[data-action="store"][data-store="WPR"]');
  await click(legoPage, '[data-action="section"][data-section="Front"]');
  await see(legoPage, "Quick count groups (5)");
  assert.equal(await legoPage.$eval(".group-menu-toggle", (el) => el.getAttribute("aria-expanded")), "false");
  assert.equal(await legoPage.$eval("#quickCountGroups", (el) => getComputedStyle(el).display), "none");
  await click(legoPage, '[data-action="toggle-groups"]');
  await see(legoPage, "Legos");
  await see(legoPage, "Monopoly");
  await see(legoPage, "Add a group");
  await click(legoPage, '[data-action="add-group"]');
  await see(legoPage, "This writes a row on the Quick Count Groups sheet.");
  await click(legoPage, '[data-action="back"]');
  await see(legoPage, "Quick count groups (5)");
  await see(legoPage, "Add a group");
  await legoPage.click("#typed", { clickCount: 3 });
  await legoPage.type("#typed", "lego");
  await see(legoPage, "count the sets");
  await click(legoPage, '[data-action="open-group"][data-group="lego"]');
  await see(legoPage, "Lego 8,000");
  await see(legoPage, "8,000 tickets");
  await see(legoPage, "Lego 13,000");
  assert.equal((await text(legoPage)).includes("Dum Dum Pops"), false);
  await click(legoPage, '[data-action="group-pick"][data-index="0"][data-choice="1"]');
  await click(legoPage, '[data-action="group-pick"][data-index="1"][data-choice="more"]');
  await legoPage.type(".group-extra", "3 x 2");
  await see(legoPage, "= 6");
  await legoPage.screenshot({ path: `${outDir}/33-legos.png` });
  await click(legoPage, '[data-action="save-group"]');
  await see(legoPage, "Saved");
  await see(legoPage, "1 pcs");
  await see(legoPage, "6 pcs");
  await click(legoPage, '[data-action="scan-next"]');
  await legoPage.click("#typed", { clickCount: 3 });
  await legoPage.type("#typed", "monopoly");
  await see(legoPage, "count the games");
  await click(legoPage, '[data-action="open-group"][data-group="monopoly"]');
  await see(legoPage, "Bluey Monopoly Junior");
  await see(legoPage, "Monopoly Sparkle Edition");
  assert.equal((await text(legoPage)).includes("Lego 8,000"), false);
  await click(legoPage, '[data-action="group-pick"][data-index="0"][data-choice="2"]');
  await legoPage.screenshot({ path: `${outDir}/34-monopoly.png` });
  await click(legoPage, '[data-action="save-group"]');
  await see(legoPage, "Saved");
  await see(legoPage, "2 pcs");
  await click(legoPage, '[data-action="scan-next"]');
  await click(legoPage, '[data-action="open-group"][data-group="lego"]');
  await click(legoPage, '[data-action="group-pick"][data-index="0"][data-choice="2"]');
  await click(legoPage, '[data-action="save-group"]');
  await see(legoPage, "already counted in Front");
  await click(legoPage, '[data-action="group-add"]');
  await see(legoPage, "Saved");
  await click(legoPage, '[data-action="scan-next"]');
  await click(legoPage, '[data-action="open-group"][data-group="squish"]');
  await see(legoPage, "Squishmallow 8in Dog");
  assert.equal((await text(legoPage)).includes("2,000 Plush"), false);
  await click(legoPage, '[data-action="group-plus"]');
  assert.equal(await legoPage.$eval("[data-counter]", (el) => el.textContent.trim()), "1");
  await click(legoPage, '[data-action="group-minus"]');
  assert.equal(await legoPage.$eval("[data-counter]", (el) => el.textContent.trim()), "0");
  assert.equal(await legoPage.$eval('[data-action="group-minus"]', (el) => el.disabled), true);
  await click(legoPage, '[data-action="back"]');
  await click(legoPage, '[data-action="open-group"][data-group="plush"]');
  await see(legoPage, "2,000 Plush");
  assert.equal((await text(legoPage)).includes("Squishmallow"), false);
  await click(legoPage, '[data-action="back"]');
  await click(legoPage, '[data-action="open-group"][data-group="melissa"]');
  await see(legoPage, "Melissa & Doug Elephant");
  assert.equal((await text(legoPage)).includes("Dress-up shoes"), false);
  await legoPage.screenshot({ path: `${outDir}/35-groups.png` });

  const packContext = await browser.createBrowserContext();
  const packPage = await packContext.newPage();
  packPage.on("pageerror", (err) => errors.push("pack: " + String(err)));
  await packPage.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await packPage.goto(base, { waitUntil: "networkidle0" });
  await click(packPage, '[data-action="store"][data-store="WPR"]');
  await click(packPage, '[data-action="section"][data-section="Back"]');
  await packPage.type("#typed", "011206003210");
  await click(packPage, '[data-action="lookup"]');
  await click(packPage, '[data-action="kind-count"]');
  await see(packPage, "Cases");
  await see(packPage, "36 each");
  await see(packPage, "Loose pieces");
  assert.equal((await text(packPage)).includes("Inners"), false);
  await pad(packPage, ["2"]);
  await click(packPage, '[data-action="field"][data-field="loose"]');
  await pad(packPage, ["4"]);
  await see(packPage, "76 pcs");
  await see(packPage, "2 cases × 36");
  await click(packPage, '[data-action="edit-packs"]');
  await see(packPage, "In an inner");
  await click(packPage, '[data-action="field"][data-field="bagSize"]');
  await pad(packPage, ["1", "0"]);
  await click(packPage, '[data-action="field"][data-field="bags"]');
  await pad(packPage, ["1"]);
  await see(packPage, "86 pcs");
  await see(packPage, "1 inner × 10");

  const deskContext = await browser.createBrowserContext();
  const deskPage = await deskContext.newPage();
  deskPage.on("pageerror", (err) => errors.push("desk: " + String(err)));
  await deskPage.setViewport({ width: 1280, height: 900 });
  await deskPage.goto(base, { waitUntil: "networkidle0" });
  await click(deskPage, '[data-action="store"][data-store="CPR"]');
  await click(deskPage, '[data-action="section"][data-section="Back"]');
  await see(deskPage, "Quick count");
  await see(deskPage, "Legos");
  assert.equal(await deskPage.$eval(".group-menu-toggle", (el) => getComputedStyle(el).display), "none");
  assert.notEqual(await deskPage.$eval("#quickCountGroups", (el) => getComputedStyle(el).display), "none");
  await deskPage.type("#typed", "028400090896");
  await click(deskPage, '[data-action="lookup"]');
  await see(deskPage, "Which item is this?");
  await deskPage.type("#search", "flarp");
  await click(deskPage, '[data-action="choose"][data-name="flarp Noise Putty"]');
  await click(deskPage, '[data-action="kind-count"]');
  await see(deskPage, "Inners or cases?");
  await click(deskPage, '[data-action="edit-packs"]');
  await see(deskPage, "In an inner");
  await see(deskPage, "In a case");
  await pad(deskPage, ["2", "5"]);
  await click(deskPage, '[data-action="field"][data-field="boxSize"]');
  await pad(deskPage, ["1", "0", "0"]);
  await click(deskPage, '[data-action="field"][data-field="bags"]');
  await pad(deskPage, ["2"]);
  await click(deskPage, '[data-action="field"][data-field="boxes"]');
  await pad(deskPage, ["1"]);
  await click(deskPage, '[data-action="field"][data-field="loose"]');
  await pad(deskPage, ["3"]);
  await see(deskPage, "153 pcs");
  await see(deskPage, "2 inners × 25");
  await see(deskPage, "1 case × 100");
  await click(deskPage, '[data-action="edit-packs"]');
  await deskPage.screenshot({ path: `${outDir}/26-inner-and-case-desktop.png` });
  const deskOverflow = await deskPage.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
  assert.equal(deskOverflow, false);

  const otherContext = await browser.createBrowserContext();
  const otherPage = await otherContext.newPage();
  otherPage.on("pageerror", (err) => errors.push("other: " + String(err)));
  await otherPage.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await otherPage.goto(base, { waitUntil: "networkidle0" });
  await click(otherPage, '[data-action="store"][data-store="WPR"]');
  await click(otherPage, '[data-action="section"][data-section="Back"]');
  await otherPage.type("#typed", "nintendo");
  await see(otherPage, "Nintendo Switch");
  assert.equal((await text(otherPage)).includes("At CPR — tap to add to WPR"), false);
  assert.equal((await text(otherPage)).includes("Nintendo Switch 2"), false);
  await otherPage.$eval("#typed", (el) => {
    el.value = "";
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await otherPage.type("#typed", "097138502094");
  await click(otherPage, '[data-action="lookup"]');
  await see(otherPage, "Which item is this?");
  await otherPage.type("#search", "nintendo");
  await see(otherPage, "Nintendo Switch");
  assert.equal((await text(otherPage)).includes("At CPR — tap to add to WPR"), false);
  assert.equal((await text(otherPage)).includes("Nintendo Switch 2"), false);
  await otherPage.$eval("#search", (el) => {
    el.value = "flarp";
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await see(otherPage, "At CPR — tap to add to WPR");
  await see(otherPage, "flarp Noise Putty");
  assert.equal(await otherPage.$eval('[data-action="add-other"][data-name="flarp Noise Putty"] .ticket-num', (el) => el.textContent.trim()), "CPR");
  await click(otherPage, '[data-action="back"]');
  await otherPage.type("#typed", "flarp");
  await see(otherPage, "No match.");
  await see(otherPage, "At CPR — tap to add to WPR");
  await see(otherPage, "flarp Noise Putty");
  assert.equal(await otherPage.$eval('[data-action="add-other"][data-name="flarp Noise Putty"] .ticket-num', (el) => el.textContent.trim()), "CPR");
  assert.equal((await otherPage.$eval('[data-action="add-other"][data-name="flarp Noise Putty"]', (el) => el.innerText)).includes("400"), false);
  await otherPage.screenshot({ path: `${outDir}/36-other-store-phone.png` });
  await click(otherPage, '[data-action="add-other"][data-name="flarp Noise Putty"]');
  await see(otherPage, "What's the product called?");
  assert.equal(await otherPage.$eval("#newName", (el) => el.value), "flarp Noise Putty");
  await click(otherPage, '[data-action="new-name-continue"]');
  await see(otherPage, "Add this product?");
  await see(otherPage, "From CPR");
  await see(otherPage, "400 tickets");
  await click(otherPage, '[data-action="new-confirm"]');
  await see(otherPage, "Ticket price");
  await see(otherPage, "CPR uses 400");
  assert.equal(await otherPage.$eval(".figure", (el) => el.textContent.trim()), "400");
  await click(otherPage, '[data-action="save-new-item"]');
  await see(otherPage, "How are you counting it?");
  await see(otherPage, "flarp Noise Putty");
  await see(otherPage, "400 tickets");

  await otherPage.setViewport({ width: 1280, height: 900 });
  const deskOther = await otherContext.newPage();
  deskOther.on("pageerror", (err) => errors.push("other-desk: " + String(err)));
  await deskOther.setViewport({ width: 1280, height: 900 });
  await deskOther.goto(base, { waitUntil: "networkidle0" });
  await click(deskOther, '[data-action="store"][data-store="CPR"]');
  await click(deskOther, '[data-action="section"][data-section="Back"]');
  await deskOther.type("#typed", "nintendo");
  await see(deskOther, "Nintendo Switch 2");
  assert.equal((await text(deskOther)).includes("At WPR — tap to add to CPR"), false);
  assert.equal(await deskOther.$$eval('[data-action="add-other"]', (els) => els.length), 0);
  await deskOther.$eval("#typed", (el) => {
    el.value = "";
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await deskOther.type("#typed", "samurai");
  await see(deskOther, "At WPR — tap to add to CPR");
  await see(deskOther, "Samurai Sword");
  assert.equal(await deskOther.$eval('[data-action="add-other"][data-name="Samurai Sword"] .ticket-num', (el) => el.textContent.trim()), "WPR");
  await deskOther.screenshot({ path: `${outDir}/37-other-store-desktop.png` });

  const sheetContext = await browser.createBrowserContext();
  const sheetPage = await sheetContext.newPage();
  sheetPage.on("pageerror", (err) => errors.push("sheet: " + String(err)));
  await sheetPage.evaluateOnNewDocument(() => {
    try {
      localStorage.setItem("fz-sheet-connection", JSON.stringify({
        url: "https://sheets.example/exec",
        pin: "1234",
      }));
    } catch {
      // about:blank has no storage. The real page still gets the override.
    }
    const items = [
      { name: "Dum Dum Pops", tickets: 20, perOz: 4.76, fullBin: 500 },
      { name: "18in Inflatable Geometric Animal Vinyl Ball", tickets: 150 },
    ];
    const barcodes = [
      { code: "111111111111", WPR: "DC Comics Inflatable 18in Knobby Balls (4 pack)", CPR: "", WPRTickets: 150 },
      { code: "222222222222", WPR: "Mystery Vinyl Ball", CPR: "", WPRTickets: null },
      { code: "041116023459", WPR: "Dum Dum Pops", CPR: "Dum Dum Pops", WPRTickets: 20 },
    ];
    window.fetch = async (_url, options) => {
      const body = JSON.parse(options.body);
      const reply = (data) => Promise.resolve({
        text: async () => JSON.stringify({ scriptVersion: 8, ...data }),
      });
      if (body.action === "ping") return reply({ ok: true, message: "Connected." });
      if (body.action === "getCatalog") {
        return reply({
          ok: true,
          tab: "WPR - Dec 2026",
          items,
          barcodes,
          binItems: [],
          packSizes: [],
          locations: [],
        });
      }
      if (body.action === "applyCount") {
        if (body.item === "Dum Dum Pops") {
          return reply({
            ok: false,
            error: "not-on-sheet",
            message: "Dum Dum Pops is not on WPR - Dec 2026.",
          });
        }
        if (!items.some((item) => item.name === body.item)) {
          items.push({ name: body.item, tickets: body.tickets == null ? 150 : body.tickets });
        }
        return reply({ ok: true, added: true, tickets: body.tickets, updates: { L: body.delta && body.delta.pieces }, skipped: [] });
      }
      if (body.action === "addItem") {
        if (!items.some((item) => item.name === body.name)) {
          items.push({ name: body.name, tickets: body.ticketValue });
        }
        return reply({ ok: true, mode: "appended", tab: "WPR - Dec 2026" });
      }
      if (body.action === "saveBarcode") {
        const row = barcodes.find((item) => item.code === String(body.code || "").replace(/[\s-]/g, ""));
        if (row) row[body.store] = body.name;
        else barcodes.push({ code: body.code, WPR: body.store === "WPR" ? body.name : "", CPR: body.store === "CPR" ? body.name : "" });
        return reply({ ok: true, mode: "updated" });
      }
      return reply({ ok: true });
    };
  });
  await sheetPage.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await sheetPage.goto(base, { waitUntil: "networkidle0" });
  await click(sheetPage, '[data-action="store"][data-store="WPR"]');
  await see(sheetPage, "Where are you counting?");
  await click(sheetPage, '[data-action="section"][data-section="Break Room"]');
  await see(sheetPage, "Connected to WPR - Dec 2026");
  await sheetPage.type("#typed", "111111111111");
  await click(sheetPage, '[data-action="lookup"]');
  await see(sheetPage, "DC Comics Inflatable 18in Knobby Balls (4 pack)");
  await see(sheetPage, "isn't on WPR - Dec 2026 yet");
  await see(sheetPage, "Saving this count will add it to that tab");
  await see(sheetPage, "150 tickets");
  await see(sheetPage, "How are you counting it?");
  assert.equal((await text(sheetPage)).includes("Sept 2026"), false);
  await sheetPage.screenshot({ path: `${outDir}/38-off-list-dec.png`, fullPage: true });
  await click(sheetPage, '[data-action="kind-count"]');
  await pad(sheetPage, ["4"]);
  await click(sheetPage, '[data-action="save-count"]');
  await see(sheetPage, "Saved");
  await see(sheetPage, "Saved to the sheet.");
  await click(sheetPage, '[data-action="scan-next"]');

  await sheetPage.type("#typed", "222222222222");
  await click(sheetPage, '[data-action="lookup"]');
  await see(sheetPage, "Mystery Vinyl Ball");
  await see(sheetPage, "isn't on WPR - Dec 2026 yet");
  await see(sheetPage, "How are you counting it?");
  await click(sheetPage, '[data-action="kind-count"]');
  await pad(sheetPage, ["3"]);
  await click(sheetPage, '[data-action="save-count"]');
  await see(sheetPage, "Saved to the sheet.");
  await click(sheetPage, '[data-action="scan-next"]');

  await sheetPage.type("#typed", "041116023459");
  await click(sheetPage, '[data-action="lookup"]');
  await see(sheetPage, "Dum Dum Pops");
  await click(sheetPage, '[data-action="kind-count"]');
  await pad(sheetPage, ["2"]);
  await click(sheetPage, '[data-action="save-count"]');
  await see(sheetPage, "Not saved to the sheet");
  await see(sheetPage, "This count was not saved to the sheet");
  await see(sheetPage, "Dum Dum Pops is not on WPR - Dec 2026");
  assert.equal((await text(sheetPage)).includes("Saved to the sheet."), false);
  await sheetPage.screenshot({ path: `${outDir}/39-not-saved.png`, fullPage: true });

  const keypadContext = await browser.createBrowserContext();
  const keypadPage = await keypadContext.newPage();
  keypadPage.on("pageerror", (err) => errors.push("keypad: " + String(err)));
  await keypadPage.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await keypadPage.goto(base, { waitUntil: "networkidle0" });
  await click(keypadPage, '[data-action="store"][data-store="WPR"]');
  await click(keypadPage, '[data-action="section"][data-section="Front"]');
  await keypadPage.type("#typed", "011206003210");
  await click(keypadPage, '[data-action="lookup"]');
  await click(keypadPage, '[data-action="kind-count"]');
  await see(keypadPage, "How many pieces?");
  await showKeypad(keypadPage);
  const countStart = await keypadBox(keypadPage);
  await tapPad(keypadPage, ["7"]);
  assertKeypadStill(countStart, await keypadBox(keypadPage), "count after one digit");
  await tapPad(keypadPage, ["5"]);
  assertKeypadStill(countStart, await keypadBox(keypadPage), "count after two digits");
  await tapPad(keypadPage, ["+"]);
  assertKeypadStill(countStart, await keypadBox(keypadPage), "count after plus");
  await tapPad(keypadPage, ["3"]);
  assertKeypadStill(countStart, await keypadBox(keypadPage), "count after plus and another number");
  await tapPad(keypadPage, ["del", "del", "del", "del"]);
  assertKeypadStill(countStart, await keypadBox(keypadPage), "count after clearing back to empty");
  await keypadPage.screenshot({ path: `${outDir}/40-count-keypad-stable.png` });

  await click(keypadPage, '[data-action="back"]');
  await click(keypadPage, '[data-action="kind-weight"]');
  await see(keypadPage, "Enter the weight");
  await showKeypad(keypadPage);
  const weightStart = await keypadBox(keypadPage);
  await tapPad(keypadPage, ["1", "2"]);
  assertKeypadStill(weightStart, await keypadBox(keypadPage), "weight after lb digits");
  await tapField(keypadPage, "oz");
  assertKeypadStill(weightStart, await keypadBox(keypadPage), "weight after switching to oz");
  await tapPad(keypadPage, ["3", ".", "5"]);
  assertKeypadStill(weightStart, await keypadBox(keypadPage), "weight after oz digits");
  await tapField(keypadPage, "lb");
  assertKeypadStill(weightStart, await keypadBox(keypadPage), "weight after switching back to lb");
  await tapPad(keypadPage, ["del", "del"]);
  await tapField(keypadPage, "oz");
  await tapPad(keypadPage, ["del", "del", "del"]);
  assertKeypadStill(weightStart, await keypadBox(keypadPage), "weight after clearing back to empty");
  await keypadPage.screenshot({ path: `${outDir}/41-weight-keypad-stable.png` });

  await click(keypadPage, '[data-action="back"]');
  await click(keypadPage, '[data-action="back"]');
  await click(keypadPage, '[data-action="menu"]');
  await click(keypadPage, '[data-action="change-section"]');
  await click(keypadPage, '[data-action="section"][data-section="Back"]');
  await keypadPage.type("#typed", "011206003210");
  await click(keypadPage, '[data-action="lookup"]');
  await click(keypadPage, '[data-action="kind-count"]');
  await see(keypadPage, "Loose pieces");
  await showKeypad(keypadPage);
  const packStart = await keypadBox(keypadPage);
  await tapPad(keypadPage, ["2"]);
  assertKeypadStill(packStart, await keypadBox(keypadPage), "pack count after cases digit");
  await tapPad(keypadPage, ["+"]);
  assertKeypadStill(packStart, await keypadBox(keypadPage), "pack count after plus");
  await tapPad(keypadPage, ["1"]);
  assertKeypadStill(packStart, await keypadBox(keypadPage), "pack count after plus and another number");
  await tapField(keypadPage, "loose");
  assertKeypadStill(packStart, await keypadBox(keypadPage), "pack count after switching to loose");
  await tapPad(keypadPage, ["4"]);
  assertKeypadStill(packStart, await keypadBox(keypadPage), "pack count after loose digit");
  await tapField(keypadPage, "boxes");
  assertKeypadStill(packStart, await keypadBox(keypadPage), "pack count after switching to cases");
  await tapPad(keypadPage, ["del", "del", "del"]);
  await tapField(keypadPage, "loose");
  await tapPad(keypadPage, ["del"]);
  assertKeypadStill(packStart, await keypadBox(keypadPage), "pack count after clearing back to empty");
  await keypadPage.screenshot({ path: `${outDir}/42-pack-keypad-stable.png` });

  await click(keypadPage, '[data-action="edit-packs"]');
  await tapField(keypadPage, "bagSize");
  await tapPad(keypadPage, ["2", "5"]);
  await click(keypadPage, '[data-action="edit-packs"]');
  await see(keypadPage, "Inners");
  await see(keypadPage, "Loose pieces");
  await showKeypad(keypadPage);
  const innerStart = await keypadBox(keypadPage);
  await tapPad(keypadPage, ["2"]);
  assertKeypadStill(innerStart, await keypadBox(keypadPage), "inner count after digit");
  await tapPad(keypadPage, ["+"]);
  assertKeypadStill(innerStart, await keypadBox(keypadPage), "inner count after plus");
  await tapPad(keypadPage, ["1"]);
  assertKeypadStill(innerStart, await keypadBox(keypadPage), "inner count after plus and another number");
  await tapField(keypadPage, "boxes");
  assertKeypadStill(innerStart, await keypadBox(keypadPage), "after switching to cases");
  await tapPad(keypadPage, ["1"]);
  assertKeypadStill(innerStart, await keypadBox(keypadPage), "case count after digit");
  await tapField(keypadPage, "loose");
  assertKeypadStill(innerStart, await keypadBox(keypadPage), "after switching to loose");
  await tapPad(keypadPage, ["3"]);
  assertKeypadStill(innerStart, await keypadBox(keypadPage), "loose count after digit");
  await tapField(keypadPage, "bags");
  assertKeypadStill(innerStart, await keypadBox(keypadPage), "after switching back to inners");
  await tapPad(keypadPage, ["del", "del", "del"]);
  assertKeypadStill(innerStart, await keypadBox(keypadPage), "inner count after clearing back to empty");

  assert.deepEqual(errors, []);
  console.log("browser flow ok");
  console.log("screenshots", outDir);
} finally {
  await browser.close();
}
