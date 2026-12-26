import {
  BIN_WORDS,
  SECTIONS,
  STORES,
  addItem,
  clearSession,
  containerPieces,
  backOptions,
  describeEntry,
  evalCountExpr,
  formatLbOz,
  formatNumber,
  formatPieces,
  frontNet,
  recordedCount,
  formatTickets,
  getCounts,
  isCurrentMonthEntry,
  catalogInfo,
  catalogNeedsRefresh,
  getBarcodeLinks,
  getConnection,
  EXPECTED_SCRIPT_VERSION,
  getItems,
  getItemSheetCounts,
  getStoreLocations,
  groupsForStore,
  groupById,
  groupForQuery,
  groupItems,
  getItemPacks,
  getPrefs,
  getSheetStatus,
  getTesting,
  itemMatchesQuery,
  lastContainer,
  listContainers,
  lookupBarcode,
  parsePack,
  packWord,
  isInnerWord,
  positivePack,
  resolvePacks,
  describePackCount,
  searchCatalog,
  searchOtherStore,
  otherStoreId,
  otherStoreItem,
  copyOtherStoreDetails,
  pieces,
  plural,
  rememberContainer,
  removeCount,
  saveBarcode,
  saveBackFull,
  saveConnection,
  saveContainer,
  saveCount,
  saveMeasure,
  saveItemPacks,
  onSheetRecovered,
  savePiecesPer10,
  saveQuickGroup,
  savePrefs,
  saveZoomSide,
  setTesting,
  sheetEnabled,
  tareNet,
  testConnection,
  testingOn,
  totalOz,
  refreshStore,
  ensureStoreCatalog,
  undoBarcodeLink,
  whenSheetIdle,
} from "./data.js";
import { cameraIsOn, resumeCamera, setOnCode, startCamera, stopCamera } from "./scanner.js";

const app = document.getElementById("app");

const state = {
  screen: "store",
  store: null,
  section: null,
  menuOpen: false,
  typed: "",
  pendingCode: "",
  search: "",
  newName: "",
  copyFrom: null,
  otherCatalogLoading: "",
  nameError: "",
  ticketInput: "",
  per10: "",
  perOzOz: "10",
  perOzField: "pieces",
  containerPick: "",
  containerPicks: [],
  backName: "",
  newContainerName: "",
  newContainerLb: "",
  newContainerOz: "",
  linkToast: null,
  item: null,
  justMatched: false,
  boxes: "",
  bags: "",
  loose: "",
  bagSize: "",
  boxSize: "",
  editPacks: false,
  countField: "loose",
  lb: "",
  oz: "",
  weightField: "lb",
  q1: 0,
  packWord: "case",
  countInstead: false,
  measure: "",
  measureNext: "",
  measureInput: "",
  pendingQ: 0,
  binStep: "",
  gross: 0,
  entries: [],
  editingId: null,
  returnScreen: "scan",
  lastSaved: null,
  banner: null,
  dupDraft: null,
  dupSection: null,
  groupId: "",
  groupPicks: {},
  groupConfirm: false,
  groupForm: null,
  groupsOpen: false,
  fromCamera: false,
  cameraDismissed: false,
  confirmClear: false,
  confirmRemove: null,
  sheetNote: "",
  scriptUrl: "",
  scriptPin: "",
  connMessage: "",
  connBusy: false,
  reloadNote: "",
  screenBeforeSettings: "store",
};

const BARS = [3, 1, 2, 1, 3, 2, 1, 1, 3, 1, 2, 3, 1, 2, 1, 3];

function esc(value) {
  return String(value ?? "").replace(/[&<>"]/g, (ch) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
  }[ch]));
}

function storeName(id) {
  const found = STORES.find((store) => store.id === id);
  return found ? found.name : id;
}

function monthListLabel(store) {
  const tab = (store && catalogInfo(store).tab) || getSheetStatus().tab || "";
  return tab || "this month's list";
}

function scriptCanAutoAdd() {
  const version = getSheetStatus().scriptVersion;
  return version != null && version >= 7;
}

function needsOffListTickets() {
  if (!state.item || !state.item.offList) return false;
  if (state.item.tickets != null) return false;
  if (!sheetEnabled() || getTesting().skipItems) return false;
  return !scriptCanAutoAdd();
}

function saveFailed(entry) {
  return !!(entry && entry.sheetSync === "error");
}

function saveHeadline(entry, removed) {
  if (removed) return "Removed";
  if (!entry) return "Saved";
  if (entry.sheetSync === "pending") return "Saving…";
  if (entry.sheetSync === "error") return "Not saved to the sheet";
  if (entry.sheetSync === "queued") return "Saved on this phone";
  return "Saved";
}

function cameraSaveNote(entry) {
  if (!entry) return "";
  const name = entry.item || "the count";
  if (entry.sheetSync === "pending") return "Saving " + name + " to the sheet…";
  if (entry.sheetSync === "error") {
    return "Not saved to the sheet. " + (entry.sheetError || name + " could not be written.");
  }
  if (entry.sheetSync === "queued") return "Saved " + name + " on this phone. The sheet didn't take it yet.";
  if (entry.sheetSync === "local") return "Saved " + name + " on this phone.";
  if (entry.sheetSync === "skipped") return "Saved " + name + " here. Not sent to the sheet (testing).";
  if (entry.sheetSync === "partial") return entry.sheetError || "Part of " + name + " could not be written to the sheet.";
  return "Saved " + name + ".";
}

function resetEntry() {
  state.boxes = "";
  state.bags = "";
  state.loose = "";
  state.bagSize = "";
  state.boxSize = "";
  state.editPacks = false;
  state.packWord = "case";
  state.countField = "loose";
  state.lb = "";
  state.oz = "";
  state.weightField = "lb";
  state.q1 = 0;
  state.containerPicks = [];
  state.backName = "";
}

function packsAllowed() {
  return state.section !== "Front";
}

function savedPacks() {
  if (!state.store || !state.item) return null;
  return getItemPacks(state.store, state.item.name);
}

function knownPacks() {
  if (!state.item) return { bag: null, box: null, word: "case" };
  return resolvePacks(state.item.name, savedPacks());
}

function boxWord() {
  const word = packWord(state.packWord);
  if (!word || word === "inner") return "case";
  return word;
}

function capWord(word, n) {
  const text = Number(n) === 1 ? word : plural(word);
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function enteredBagSize() {
  return positivePack(exprNumber(state.bagSize));
}

function enteredBoxSize() {
  return positivePack(exprNumber(state.boxSize));
}

function usingPacks() {
  return packsAllowed() && (state.editPacks || enteredBagSize() != null || enteredBoxSize() != null);
}

function filteredItems() {
  const items = state.store ? getItems(state.store) : [];
  const query = state.search.trim();
  const list = query
    ? items.filter((item) => itemMatchesQuery(item.name, [item.barcode], query))
    : items;
  return list.sort((a, b) => a.name.localeCompare(b.name));
}

function countsIn(section) {
  if (!state.store || !section || !state.item) return [];
  return state.entries.filter((entry) => (
    entry.store === state.store
    && entry.section === section
    && entry.item === state.item.name
    && isCurrentMonthEntry(entry, state.store)
  ));
}

function earlierHere() {
  return countsIn(state.section);
}

function dupSectionNow() {
  return state.dupSection || state.section;
}

function cameraNext() {
  if (state.cameraDismissed || !state.fromCamera) return "stop";
  if (state.screen === "scan") return "show";
  return "stop";
}

function padScreen() {
  return state.screen === "count"
    || state.screen === "weight"
    || state.screen === "new-tickets"
    || state.screen === "off-list-tickets"
    || state.screen === "per10"
    || state.screen === "measure"
    || state.screen === "back-full"
    || state.screen === "new-container";
}

let paintedScreen = "";

function render(keepScroll) {
  const live = document.getElementById("camWrap");
  const keep = !!(live && cameraIsOn());
  const next = cameraNext();
  const holdScroll = keepScroll || (paintedScreen === state.screen && padScreen());
  const y = holdScroll ? window.scrollY : 0;
  paintedScreen = state.screen;
  if (keep && next === "show") live.remove();
  else if (keep) stopCamera();
  app.innerHTML = shell();
  window.scrollTo(0, y);
  document.body.classList.toggle("modal-open", !!(state.dupDraft || state.confirmClear || state.groupConfirm || state.confirmRemove != null));
  const fresh = document.getElementById("camWrap");
  if (keep && next === "show" && fresh) {
    fresh.replaceWith(live);
    if (live.hidden || live.classList.contains("parked")) resumeCamera();
  } else if (next === "show" && !cameraIsOn()) {
    startCamera();
  }
  if (state.screen === "scan") paintSuggestions();
  if (state.screen === "group-form") ensurePreviewCatalogs();
}

function statusNote() {
  const flags = getTesting();
  const held = [];
  if (flags.skipCounts) held.push("counts");
  if (flags.skipBarcodes) held.push("barcodes");
  if (flags.skipItems) held.push("new items");
  if (held.length) {
    return {
      testing: true,
      text: "Testing mode is on. Not saving " + held.join(", ") + " to the Google Sheet.",
    };
  }
  const conn = getConnection();
  const status = getSheetStatus();
  if (!conn.configured) {
    return { testing: false, text: "Google Sheet isn't connected yet. Open the menu and choose Sheet connection." };
  }
  if (status.error) {
    return { testing: false, text: status.message || "Couldn't reach the Google Sheet. Showing the copy saved on this phone." };
  }
  if (status.tab) return { testing: false, text: "Connected to " + status.tab + ". Counts are saved to the Google Sheet." };
  return { testing: false, text: "The Google Sheet is connected. Pick a store and counts will be saved there." };
}

function sampleBanner() {
  if (!state.store) return "";
  if (catalogInfo(state.store).source === "sheet") return "";
  const status = getSheetStatus();
  if (!getConnection().configured && !status.error) return "";
  const detail = status.message
    ? `<div class="small" style="margin-top:6px">${esc(status.message)}</div>`
    : "";
  return `
    <div class="note sample">
      Showing sample items — couldn't load the sheet. Tap to retry.
      <button class="btn" data-action="retry-catalog">Retry</button>
      ${detail}
    </div>`;
}

function scriptUpdateHtml() {
  if (!getConnection().configured) return "";
  const version = getSheetStatus().scriptVersion;
  if (version == null || version >= EXPECTED_SCRIPT_VERSION) return "";
  return `
    <div class="note script-update">
      <strong>Your sheet script needs an update.</strong>
      Session cards cannot show Front, Back, and Break Room totals from the sheet until the script is the new one. Counts for an item that is not on this month's tab also stay on this phone until then, unless the older script can add that item first.
      Open the Apps Script project, select everything in Code.gs, and paste in the new file.
      Then Deploy → Manage deployments → the pencil → Version: New version → Deploy.
      The link and PIN stay the same. Come back here and tap Reload from sheet.
    </div>`;
}

function notesHtml() {
  const note = statusNote();
  const sample = sampleBanner();
  const showNote = note.testing || !sample;
  return `
    ${scriptUpdateHtml()}
    ${showNote ? `<p class="note${note.testing ? " testing" : ""}">${esc(note.text)}</p>` : ""}
    ${state.reloadNote ? `<p class="note${/^Not saved/.test(state.reloadNote) ? " fail" : ""}">${esc(state.reloadNote)}</p>` : ""}
    ${sample}`;
}

function linkToastHtml() {
  const toast = state.linkToast;
  if (!toast || toast.until < Date.now()) return "";
  return `<div class="toast" role="status">Linked to ${esc(toast.name)}. <button type="button" class="btn link" data-action="undo-link" data-id="${esc(toast.id)}">Undo</button></div>`;
}

function shell() {
  return `
    <div id="statusNotes">${notesHtml()}</div>
    ${header()}
    ${linkToastHtml()}
    ${body()}
    ${sidebar()}
    ${dialog()}
  `;
}

function sidebar() {
  const flags = getTesting();
  const stores = STORES.map((store) => `
    <button type="button" class="seg ${state.store === store.id ? "on" : ""}" data-action="store" data-store="${store.id}">${esc(store.id)}</button>`).join("");
  const sections = SECTIONS.map((section) => `
    <button type="button" class="seg ${state.section === section ? "on" : ""}" data-action="section" data-section="${esc(section)}">${esc(section)}</button>`).join("");
  return `
    <aside class="sidebar">
      <div class="side-brand">
        <img src="apple-touch-icon.png?v=2" alt="" width="52" height="52">
        <div>Fun Zone<br>Inventory</div>
      </div>
      <div class="side-label">Store</div>
      <div class="seg-row">${stores}</div>
      <div class="side-label">Section</div>
      <div class="seg-row">${sections}</div>
      <div class="side-links">
        <div class="side-label">Menu</div>
        ${state.section ? `<button class="btn link" data-action="change-section">Change section</button>` : ""}
        ${state.store ? `<button class="btn link" data-action="change-store">Change store</button>` : ""}
        ${state.entries.length ? `<button class="btn link danger" data-action="clear-session">Start a new session</button>` : ""}
        ${state.store ? `<button class="btn link" data-action="recent-links">Recent barcode links</button>` : ""}
        ${state.store ? `<button class="btn link" data-action="reload-sheet">Reload from sheet</button>` : ""}
        <button class="btn link" data-action="sheet-settings">Sheet connection</button>
        ${zoomSideControl()}
        <div class="menu-label">Testing mode</div>
        ${testingSwitch("skipCounts", "Don't save counts", flags.skipCounts)}
        ${testingSwitch("skipBarcodes", "Don't save barcodes", flags.skipBarcodes)}
        ${testingSwitch("skipItems", "Don't save new items", flags.skipItems)}
      </div>
    </aside>`;
}

function zoomSideControl() {
  const side = getPrefs().zoomSide === "left" ? "left" : "right";
  const button = (value, label) => `
    <button type="button" class="btn ${side === value ? "selected" : ""}" data-action="zoom-side" data-value="${value}">${label}</button>`;
  return `
    <div class="menu-label">Zoom slider side</div>
    <div class="choice-row zoom-side">
      ${button("right", "Right")}
      ${button("left", "Left")}
    </div>`;
}

function testingSwitch(flag, label, on) {
  return `
    <button class="switch" role="switch" aria-checked="${on ? "true" : "false"}" data-action="testing" data-flag="${flag}">
      <span>${label}</span>
      <span class="switch-ui" aria-hidden="true"></span>
    </button>`;
}

function header() {
  const place = state.store
    ? `<div class="badge">${esc(state.store)}${state.section ? " · " + esc(state.section) : ""}</div>`
    : "";
  const testingBadge = testingOn() ? `<div class="badge testing">Testing</div>` : "";
  const flags = getTesting();
  const menu = state.menuOpen ? `
    <div class="menu" role="menu">
      ${state.section ? `<button class="btn quiet" data-action="change-section">Change section</button>` : ""}
      ${state.store ? `<button class="btn quiet" data-action="change-store">Change store</button>` : ""}
      ${state.entries.length ? `<button class="btn quiet danger" data-action="clear-session">Start a new session</button>` : ""}
      ${zoomSideControl()}
      <div class="menu-label">Testing mode</div>
      ${testingSwitch("skipCounts", "Don't save counts", flags.skipCounts)}
      ${testingSwitch("skipBarcodes", "Don't save barcodes", flags.skipBarcodes)}
      ${testingSwitch("skipItems", "Don't save new items", flags.skipItems)}
      ${state.store ? `<button class="btn quiet" data-action="recent-links">Recent barcode links</button>` : ""}
      ${state.store ? `<button class="btn quiet" data-action="reload-sheet">Reload from sheet</button>` : ""}
      <button class="btn quiet" data-action="sheet-settings">Sheet connection</button>
    </div>` : "";
  return `
    <header class="header">
      <div class="header-top">
        <div class="brand">Fun Zone Inventory</div>
        <div class="header-side">
          ${testingBadge}
          <button class="menu-btn" data-action="menu" aria-label="Menu" aria-expanded="${state.menuOpen ? "true" : "false"}">☰</button>
          ${menu}
        </div>
      </div>
      ${place}
    </header>`;
}

function backButton(label) {
  return `<button class="btn link" data-action="back">← ${esc(label)}</button>`;
}

function body() {
  switch (state.screen) {
    case "store": return storeScreen();
    case "section": return sectionScreen();
    case "scan": return scanScreen();
    case "pick": return pickScreen();
    case "new-name": return newNameScreen();
    case "new-confirm": return newConfirmScreen();
    case "new-tickets": return newTicketsScreen();
    case "off-list-tickets": return offListTicketsScreen();
    case "kind": return kindScreen();
    case "per10": return per10Screen();
    case "count": return countScreen();
    case "weight": return weightScreen();
    case "container": return containerScreen();
    case "new-container": return newContainerScreen();
    case "back-type": return backTypeScreen();
    case "back-fill": return backFillScreen();
    case "back-full": return backFullScreen();
    case "back-more": return backMoreScreen();
    case "links": return linksScreen();
    case "group": return groupScreen();
    case "group-form": return groupFormScreen();
    case "bin":
    case "bin2": return binScreen();
    case "bin2ask": return binAskScreen();
    case "front-full": return frontFullScreen();
    case "measure": return measureScreen();
    case "saved": return savedScreen();
    case "settings": return settingsScreen();
    default: return storeScreen();
  }
}

function settingsScreen() {
  return `
    ${backButton("Back")}
    <h1>Sheet connection</h1>
    <p class="sub">Paste the web app link and the PIN from the setup steps. They stay on this phone. Nothing here is put in the public website.</p>
    <label class="field-label" for="scriptUrl">Web app link</label>
    <input id="scriptUrl" type="url" inputmode="url" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="https://script.google.com/macros/s/…/exec" value="${esc(state.scriptUrl)}">
    <label class="field-label" for="scriptPin">PIN</label>
    <input id="scriptPin" type="password" autocomplete="off" placeholder="The PIN Cassidy chose" value="${esc(state.scriptPin)}">
    <div class="stack" style="margin-top:16px">
      <button class="btn primary" data-action="save-connection">Save on this phone</button>
      <button class="btn" data-action="test-connection" ${state.connBusy ? "disabled" : ""}>Test connection</button>
    </div>
    ${state.connMessage ? `<p class="small" style="margin-top:12px">${esc(state.connMessage)}</p>` : ""}
    <p class="small" style="margin-top:16px">Testing the connection does not change the spreadsheet. The month tab is created the first time someone picks a store.</p>`;
}

function storeScreen() {
  const buttons = STORES.map((store) => `
    <button class="btn ${state.store === store.id ? "selected" : ""}" data-action="store" data-store="${store.id}">
      <span>${esc(store.name)}</span>
      <span class="store-code">${esc(store.id)}</span>
    </button>`).join("");
  return `
    <h1>Which store?</h1>
    <p class="sub">Pick where you are counting today.</p>
    <div class="stack">${buttons}</div>`;
}

function sectionScreen() {
  const buttons = SECTIONS.map((section) => `
    <button class="btn ${state.section === section ? "selected" : ""}" data-action="section" data-section="${esc(section)}">
      <span>${esc(section)}</span>
      ${state.section === section ? `<span class="side" style="color:var(--accent)">Current</span>` : ""}
    </button>`).join("");
  const back = state.section ? backButton("Back to scanning") : backButton("Stores");
  return `
    ${back}
    <h1>Where are you counting?</h1>
    <p class="sub">This stays selected until you change it in the menu.</p>
    <div class="stack">${buttons}</div>`;
}

function scanScreen() {
  const secure = window.isSecureContext
    ? ""
    : `<p class="block-warn">The camera only works on a secure page (https). Search by name or barcode instead.</p>`;
  const stripes = BARS.map((width) => `<i style="width:${width * 2}px"></i>`).join("");
  const storeGroups = groupsForStore(state.store);
  const groups = storeGroups.map((group) => {
    const chip = group.style === "counter" ? "+ / − counter" : "Tap circles";
    return `
      <div class="group-tile">
        <button class="btn group-open" data-action="open-group" data-group="${esc(group.id)}">
          <span class="group-copy"><span>${esc(group.label)}</span><span class="side">${esc(group.side || "count")}</span></span>
          <span class="group-chip">${chip}</span>
        </button>
        <button type="button" class="group-edit" data-action="edit-group" data-group="${esc(group.id)}">Edit</button>
      </div>`;
  }).join("");
  const groupCount = storeGroups.length;
  return `
    <div class="scan-home">
      <div class="finder" id="finder">
        <div class="stripes" aria-hidden="true">${stripes}</div>
        <p class="muted">Point the camera at the barcode on the box.</p>
        <button class="btn primary" data-action="start-camera">Scan with camera</button>
      </div>
      <div class="cam-slot">
        <div id="camWrap" class="cam${getPrefs().zoomSide === "left" ? " zoom-left" : ""}" hidden>
          <video id="video" playsinline muted autoplay></video>
          <div class="guide"></div>
          <div class="cam-tools">
            <button type="button" id="torchBtn" class="cam-tool" hidden aria-pressed="false">Light</button>
          </div>
          <div class="zoom-rail">
            <button type="button" class="zoom-step" data-zoom="in" aria-label="Zoom in">+</button>
            <div class="zoom-rotator">
              <input id="zoomRange" type="range" min="1" max="4" step="0.1" value="1" aria-label="Zoom">
            </div>
            <button type="button" class="zoom-step" data-zoom="out" aria-label="Zoom out">−</button>
          </div>
          <div id="flash"></div>
          <div id="camMsg">Fill the box with the barcode</div>
          <button id="stopBtn" class="btn" data-action="stop-camera">Stop camera</button>
        </div>
        <p id="engine" class="engine"></p>
        ${secure}
      </div>
      <div class="search-block">
        <div class="search-label">Or search by name or barcode</div>
        <div class="row search-row">
          <input id="typed" type="text" inputmode="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="Name or barcode" value="${esc(state.typed)}">
          <button class="btn primary lookup" data-action="lookup">Look up</button>
        </div>
        <div id="suggest" class="suggest"></div>
      </div>
    </div>
    <h2 class="quick-head">Quick count</h2>
    <div class="group-menu${state.groupsOpen ? " open" : ""}">
      <button type="button" class="group-menu-toggle" data-action="toggle-groups" aria-expanded="${state.groupsOpen ? "true" : "false"}" aria-controls="quickCountGroups">
        <span>Quick count groups (${groupCount})</span>
        <span class="group-menu-chevron" aria-hidden="true"></span>
      </button>
      <div class="group-buttons" id="quickCountGroups">${groups}
        <button type="button" class="group-add" data-action="add-group">
          <div class="group-add-plus" aria-hidden="true">+</div>
          <div class="group-add-title">Add a group</div>
          <p>Name it here. It is saved on the Quick Count Groups sheet.</p>
        </button>
      </div>
    </div>
    ${sessionList()}`;
}

function blankGroupForm() {
  return {
    previousLabel: "",
    label: "",
    style: "counter",
    keywords: "",
    excludeWords: "",
    store: "Both",
    names: "",
    busy: false,
    error: "",
    confirmDelete: false,
  };
}

function openGroupForm(group) {
  state.menuOpen = false;
  state.groupForm = group ? {
    previousLabel: group.label,
    label: group.label,
    style: group.style === "circles" ? "circles" : "counter",
    keywords: (group.keywords || (group.keyword ? [group.keyword] : [])).join(", "),
    excludeWords: (group.excludeWords || []).join(", "),
    store: group.store || "Both",
    names: (group.names || []).join(", "),
    busy: false,
    error: "",
    confirmDelete: false,
  } : blankGroupForm();
  state.screen = "group-form";
  render();
}

function formGroup() {
  const form = state.groupForm || blankGroupForm();
  return {
    label: form.label.trim() || "New group",
    style: form.style,
    keywords: form.keywords,
    excludeWords: form.excludeWords,
    names: form.names,
    store: form.store || "Both",
  };
}

function previewStores() {
  const where = String((state.groupForm || {}).store || "Both").toUpperCase();
  if (where === "WPR" || where === "CPR") return [where];
  return ["WPR", "CPR"];
}

function previewColumn(store) {
  const heading = `Matches at ${esc(store)}`;
  if (sheetEnabled() && catalogInfo(store).source !== "sheet") {
    const failed = state.previewError && state.previewError[store];
    return `<section class="preview-col"><p class="preview-count">${heading}</p><p class="small">${failed ? esc(failed) : "Loading…"}</p></section>`;
  }
  const items = groupItems(store, formGroup());
  const list = items.length
    ? `<ul>${items.map((item) => `<li>${esc(item.name)}</li>`).join("")}</ul>`
    : `<p class="small">No items match yet.</p>`;
  return `<section class="preview-col"><p class="preview-count">${heading} (${items.length})</p>${list}</section>`;
}

function groupPreviewHtml() {
  const stores = previewStores();
  return `<div class="preview-cols${stores.length > 1 ? " both" : ""}">${stores.map(previewColumn).join("")}</div>`;
}

function ensurePreviewCatalogs() {
  if (state.screen !== "group-form" || !sheetEnabled()) return;
  for (const store of previewStores()) {
    if (catalogInfo(store).source === "sheet") continue;
    ensureStoreCatalog(store).then((result) => {
      if (!result || !result.ok) {
        state.previewError = { ...(state.previewError || {}), [store]: (result && result.message) || "Couldn't load that store." };
      }
      if (state.screen === "group-form") refreshGroupPreview();
    });
  }
}

function groupFormScreen() {
  const form = state.groupForm || blankGroupForm();
  const choice = (action, value, current, label) => `
    <button type="button" class="btn ${current === value ? "selected" : ""}" data-action="${action}" data-value="${esc(value)}">${esc(label)}</button>`;
  const editing = !!form.previousLabel;
  const remove = form.confirmDelete ? `
    <div class="card">
      <p>Delete ${esc(form.previousLabel)} from the sheet?</p>
      <div class="stack">
        <button class="btn danger solid" data-action="delete-group" ${form.busy ? "disabled" : ""}>Delete this group</button>
        <button class="btn" data-action="cancel-delete-group">Keep it</button>
      </div>
    </div>` : (editing ? `<button class="btn danger" data-action="ask-delete-group">Delete this group</button>` : "");
  return `
    ${backButton("Back")}
    <h1>${editing ? "Edit group" : "Add a group"}</h1>
    <p class="sub">This writes a row on the Quick Count Groups sheet.</p>
    <label class="field-label" for="groupLabel">Group name</label>
    <input id="groupLabel" type="text" autocomplete="off" value="${esc(form.label)}">
    <div class="field-label">Style</div>
    <div class="choice-row">
      ${choice("group-style", "counter", form.style, "Counter")}
      ${choice("group-style", "circles", form.style, "Circles")}
    </div>
    <label class="field-label" for="groupMatch">Match words</label>
    <input id="groupMatch" type="text" autocomplete="off" placeholder="game" value="${esc(form.keywords)}">
    <label class="field-label" for="groupExclude">Exclude words</label>
    <input id="groupExclude" type="text" autocomplete="off" placeholder="optional" value="${esc(form.excludeWords)}">
    <div class="field-label">Store</div>
    <div class="choice-row">
      ${choice("group-store", "Both", form.store, "Both")}
      ${choice("group-store", "WPR", form.store, "WPR")}
      ${choice("group-store", "CPR", form.store, "CPR")}
    </div>
    <label class="field-label" for="groupAlso">Also include</label>
    <input id="groupAlso" type="text" autocomplete="off" placeholder="catan, qwirkle" value="${esc(form.names)}">
    <div id="groupPreview" class="group-preview">${groupPreviewHtml()}</div>
    ${form.error ? `<p class="warn">${esc(form.error)}</p>` : ""}
    <div class="stack" style="margin-top:16px">
      <button class="btn primary" data-action="save-group-form" ${form.busy ? "disabled" : ""}>${editing ? "Save changes" : "Save group"}</button>
      ${remove}
    </div>`;
}

function refreshGroupPreview() {
  const preview = document.getElementById("groupPreview");
  if (preview) preview.innerHTML = groupPreviewHtml();
}

async function submitGroupForm(remove) {
  const form = state.groupForm;
  if (!form || form.busy) return;
  if (!remove && !form.label.trim()) {
    form.error = "Type a group name.";
    render();
    return;
  }
  if (!getConnection().configured) {
    form.error = "Open the menu and choose Sheet connection first.";
    render();
    return;
  }
  form.busy = true;
  form.error = "";
  render();
  try {
    await saveQuickGroup({
      previousLabel: form.previousLabel,
      label: form.label.trim(),
      style: form.style,
      keywords: form.keywords,
      excludeWords: form.excludeWords,
      names: form.names,
      store: form.store,
      remove: !!remove,
    });
    state.groupForm = null;
    state.screen = "scan";
    state.reloadNote = remove ? "Deleted the group." : "Saved the group on the sheet.";
    render();
  } catch (err) {
    form.busy = false;
    form.error = err?.code === "unknown-action"
      ? "Your sheet script needs an update before a group can be saved from here."
      : (err?.message || "Couldn't save the group.");
    render();
  }
}

function bumpCounter(index, delta) {
  const group = currentGroup();
  const item = group ? groupItems(state.store, group)[index] : null;
  if (!item) return;
  const next = Math.max(0, counterCount(item) + delta);
  state.groupPicks = { ...state.groupPicks, [item.name]: { count: next } };
  const num = document.querySelector(`[data-counter="${index}"]`);
  if (num) num.textContent = formatNumber(next);
  const minus = document.querySelector(`[data-action="group-minus"][data-index="${index}"]`);
  if (minus) minus.disabled = next <= 0;
  const save = document.querySelector('[data-action="save-group"]');
  if (save) save.disabled = !groupCanSave();
}

function sectionTotal(name) {
  return countsInSection(name).reduce((sum, entry) => sum + (pieces(entry) || 0), 0);
}

function openGroup(id) {
  const group = groupById(id) || groupForQuery(id, state.store);
  if (!group) return;
  state.groupId = group.id;
  state.typed = "";
  state.groupConfirm = false;
  state.menuOpen = false;
  const picks = {};
  if (group.style === "counter") {
    for (const item of groupItems(state.store, group)) {
      picks[item.name] = { count: Math.max(0, sectionTotal(item.name)) };
    }
  }
  state.groupPicks = picks;
  state.screen = "group";
  render();
}

function currentGroup() {
  return groupById(state.groupId);
}

function groupPick(name) {
  return state.groupPicks[name] || { choice: "", extra: "" };
}

function groupRowResult(pick) {
  if (!pick || !pick.choice) return { untouched: true };
  if (pick.choice === "0" || pick.choice === "1" || pick.choice === "2") {
    return { count: Number(pick.choice) };
  }
  const parsed = evalCountExpr(pick.extra || "");
  if (!parsed.ok || parsed.empty || !Number.isFinite(parsed.value)) return { invalid: true };
  return { count: parsed.value };
}

function counterCount(item) {
  const pick = state.groupPicks[item.name];
  if (pick && Number.isFinite(Number(pick.count))) return Math.max(0, Number(pick.count));
  return Math.max(0, sectionTotal(item.name));
}

function groupRows() {
  const group = currentGroup();
  if (!group) return [];
  return groupItems(state.store, group).map((item) => {
    if (group.style === "counter") {
      const count = counterCount(item);
      if (count === Math.max(0, sectionTotal(item.name))) return { item, untouched: true, count };
      return { item, count };
    }
    return { item, ...groupRowResult(groupPick(item.name)) };
  });
}

function groupCanSave() {
  const rows = groupRows();
  if (rows.some((row) => row.invalid)) return false;
  return rows.some((row) => !row.untouched);
}

function groupScreen() {
  const group = currentGroup();
  if (!group) return "";
  const items = groupItems(state.store, group);
  const rows = items.length
    ? items.map((item, index) => {
      const price = item.tickets == null ? "" : `<div class="small">${esc(formatTickets(item.tickets))}</div>`;
      const controls = group.style === "counter" ? counterControls(item, index) : circleControls(item, index);
      return `
        <article class="group-row">
          <div class="group-name">${esc(item.name)}</div>
          ${price}
          ${controls}
        </article>`;
    }).join("")
    : `<p class="sub">No ${esc(group.label)} items are on this store's list.</p>`;
  const hint = group.style === "counter"
    ? "Use minus and plus. The number starts at what is already counted in this section, and minus stops at 0."
    : `How many of each ${group.noun} are in ${state.section || "this section"}? Leave one alone if you are not counting it.`;
  return `
    ${backButton("Back")}
    <h1>${esc(group.label)}</h1>
    <p class="sub">${esc(hint)}</p>
    <div class="group-list">${rows}</div>
    <button class="btn primary save" data-action="save-group" ${groupCanSave() ? "" : "disabled"}>Save ${esc(group.label)}</button>`;
}

function circleControls(item, index) {
  const pick = groupPick(item.name);
  const choice = (value, label) => `
    <button type="button" class="group-dot ${pick.choice === value ? "on" : ""}" data-action="group-pick" data-index="${index}" data-choice="${value}" role="radio" aria-checked="${pick.choice === value ? "true" : "false"}">${label}</button>`;
  const extra = pick.choice === "more"
    ? `<input class="group-extra" data-index="${index}" type="text" inputmode="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="How many? 3 x 2" value="${esc(pick.extra)}">
       <p class="math" id="groupLive${index}">${esc(exprLive(pick.extra))}</p>`
    : "";
  return `
    <div class="group-dots" role="radiogroup" aria-label="${esc(item.name)}">
      ${choice("0", "0")}${choice("1", "1")}${choice("2", "2")}${choice("more", "3+")}
    </div>
    ${extra}`;
}

function counterControls(item, index) {
  const count = counterCount(item);
  return `
    <div class="counter" aria-label="${esc(item.name)}">
      <button type="button" class="counter-btn" data-action="group-minus" data-index="${index}" aria-label="Fewer" ${count <= 0 ? "disabled" : ""}>−</button>
      <div class="counter-num" data-counter="${index}">${esc(formatNumber(count))}</div>
      <button type="button" class="counter-btn" data-action="group-plus" data-index="${index}" aria-label="More">+</button>
    </div>`;
}

function groupDialog() {
  const group = currentGroup();
  const chosen = groupRows().filter((row) => !row.untouched && !row.invalid);
  const already = chosen.filter((row) => countsInSection(row.item.name).length);
  const noun = already.length === 1 ? group.noun : group.nouns;
  const verb = already.length === 1 ? "is" : "are";
  return `
    <div class="overlay" role="dialog" aria-modal="true" aria-labelledby="groupDup">
      <div class="backdrop"></div>
      <div class="dialog">
        <h2 id="groupDup">${already.length} ${esc(noun)} ${verb} already counted in ${esc(state.section)}</h2>
        <p class="muted" style="margin-top:6px">Add these counts to what's there, or replace the earlier ones?</p>
        <div class="stack">
          <button class="btn primary" data-action="group-add">Add them</button>
          <button class="btn quiet" data-action="group-replace">Replace the earlier ones</button>
          <button class="btn quiet" data-action="group-back" style="color:var(--muted)">Go back</button>
        </div>
      </div>
    </div>`;
}

function countsInSection(name) {
  return state.entries.filter((entry) => (
    entry.store === state.store
    && entry.section === state.section
    && entry.item === name
    && isCurrentMonthEntry(entry, state.store)
  ));
}

function saveGroup() {
  if (!groupCanSave()) return;
  const group = currentGroup();
  if (group && group.style === "counter") {
    commitGroup("set");
    return;
  }
  const chosen = groupRows().filter((row) => !row.untouched && !row.invalid);
  const already = chosen.some((row) => countsInSection(row.item.name).length);
  if (already) {
    state.groupConfirm = true;
    render();
    return;
  }
  commitGroup("add");
}

function commitGroup(mode) {
  const chosen = groupRows().filter((row) => !row.untouched && !row.invalid);
  let last = null;
  for (const row of chosen) {
    const earlier = countsInSection(row.item.name);
    const replace = mode === "replace" || (mode === "set" && earlier.length > 0);
    if (row.count === 0 && !replace) continue;
    last = saveCount({
      store: state.store,
      section: state.section,
      item: row.item.name,
      tickets: row.item.tickets,
      fullBin: row.item.fullBin,
      perOz: row.item.perOz,
      kind: "count",
      count: row.count,
      loose: row.count,
    }, replace ? earlier.map((entry) => entry.id) : []);
  }
  state.entries = getCounts();
  state.lastSaved = last ? last.id : null;
  state.groupConfirm = false;
  state.groupPicks = {};
  state.banner = "saved";
  state.sheetNote = sheetNoteFor(last);
  state.screen = "saved";
  render();
  const savedId = state.lastSaved;
  whenSheetIdle().then(() => refreshAfterSheet(savedId));
}

function otherStoreReady() {
  const other = otherStoreId(state.store);
  if (!other) return false;
  if (!sheetEnabled()) return true;
  return catalogInfo(other).source === "sheet";
}

function otherStoreMatches(query) {
  if (!state.store || !String(query || "").trim() || !otherStoreReady()) return [];
  return searchOtherStore(state.store, query);
}

function otherStoreSection(query, currentCount) {
  const other = otherStoreId(state.store);
  if (!other || !String(query || "").trim() || currentCount > 0) return "";
  if (!otherStoreReady()) {
    return `<p class="other-store-label">Looking at ${esc(other)}…</p>`;
  }
  const items = otherStoreMatches(query);
  if (!items.length) return "";
  const rows = items.map((item) => `
    <button type="button" class="btn other-store" data-action="add-other" data-name="${esc(item.name)}">
      <span>${esc(item.name)}</span>
      <span class="ticket-num">${esc(other)}</span>
    </button>`).join("");
  return `
    <p class="other-store-label">At ${esc(other)} — tap to add to ${esc(state.store)}</p>
    ${rows}`;
}

function pickEmpty(items) {
  const extra = otherStoreSection(state.search, items.length);
  if (items.length > 0 || !state.search.trim()) return extra;
  return `
    <div class="muted" style="padding:8px 4px 4px">No match. Try fewer letters, or add it as a new product.</div>
    ${extra}
    <button class="btn primary" data-action="add-new">Add as a new product</button>`;
}

function pickScreen() {
  const items = filteredItems();
  return `
    ${backButton("Cancel")}
    <h1>Which item is this?</h1>
    <p class="sub">New barcode ${esc(state.pendingCode)}. Pick it once and we'll remember it.</p>
    <input id="search" type="search" placeholder="Search items" value="${esc(state.search)}" autocomplete="off">
    <div class="pick-list" id="pickList">${pickButtons(items)}${pickEmpty(items)}</div>`;
}

function newNameScreen() {
  const ready = state.newName.trim().length > 0;
  const duplicate = state.nameError
    ? `
      <div id="nameWarn">
        <div class="block-warn">This store already has “${esc(state.nameError)}”. Pick it from the list, or use a different name.</div>
        <button class="btn" data-action="choose" data-name="${esc(state.nameError)}" style="margin-top:12px"><span>Use ${esc(state.nameError)}</span></button>
      </div>`
    : "";
  return `
    ${backButton("Back")}
    <h1>What's the product called?</h1>
    <p class="sub">${state.pendingCode
      ? `Barcode ${esc(state.pendingCode)} isn't on the ${esc(storeName(state.store))} list yet.`
      : `This name isn't on the ${esc(storeName(state.store))} list yet.`}</p>
    <input id="newName" type="text" autocomplete="off" autocapitalize="words" placeholder="Product name" value="${esc(state.newName)}">
    <div class="stack" style="margin-top:12px">
      ${duplicate}
      <button class="btn primary" data-action="new-name-continue" ${ready ? "" : "disabled"}>Continue</button>
    </div>`;
}

function newConfirmScreen() {
  return `
    ${backButton("Go back")}
    <h1>Add this product?</h1>
    <p class="sub">${state.pendingCode
      ? "Check the name and the barcode before it is saved on this phone."
      : "Check the name before it is saved on this phone."}</p>
    <div class="card banner">
      <div class="item-name">${esc(state.newName.trim())}</div>
      ${state.pendingCode ? `<div class="muted" style="margin-top:8px">Barcode ${esc(state.pendingCode)}</div>` : ""}
      <div class="small" style="margin-top:6px">${esc(storeName(state.store))} · ${esc(state.store)}</div>
      ${copiedDetailsHtml()}
    </div>
    <div class="stack">
      <button class="btn primary" data-action="new-confirm">Confirm</button>
      <button class="btn" data-action="back"><span>Go back</span></button>
    </div>`;
}

function newTicketsScreen() {
  const ready = state.ticketInput !== "";
  return `
    ${backButton("Back")}
    <h1>Ticket price</h1>
    <p class="sub">${state.copyFrom && state.ticketInput !== ""
      ? `How many tickets is ${esc(state.newName.trim())}? ${esc(state.copyFrom.store)} uses ${esc(state.ticketInput)}. Change it if ${esc(state.store)} is different.`
      : `How many tickets is ${esc(state.newName.trim())}? Enter a whole number.`}</p>
    <div class="figure">${esc(state.ticketInput || "0")}</div>
    ${numPad(false)}
    <button class="btn primary save" data-action="save-new-item" ${ready ? "" : "disabled"}>Continue</button>`;
}

function offListTicketsScreen() {
  const ready = state.ticketInput !== "";
  const listName = monthListLabel(state.store);
  return `
    ${backButton("Scan again")}
    ${itemBanner()}
    <h1>Ticket price</h1>
    <p class="sub">How many tickets is ${esc(state.item ? state.item.name : "this item")}? Enter a whole number so it can be added to ${esc(listName)}.</p>
    <div class="figure">${esc(state.ticketInput || "0")}</div>
    ${numPad(false)}
    <button class="btn primary save" data-action="save-off-list-tickets" ${ready ? "" : "disabled"}>Continue</button>`;
}

function per10Screen() {
  const ounces = Number(state.perOzOz);
  const ready = Number(state.per10) > 0 && ounces > 0;
  const held = getTesting().skipItems
    ? `<p class="small">Testing mode: this is used for the count, and it is not written to the sheet.</p>`
    : `<p class="small">This is saved on the item so it is not asked again.</p>`;
  return `
    ${backButton("Cancel")}
    ${itemBanner()}
    <h1>Pieces by weight</h1>
    <p class="sub">How many pieces are in a weighed amount of ${esc(state.item ? state.item.name : "this item")}?</p>
    <div class="fields">
      ${fieldButton(state.perOzField === "oz", state.perOzOz, "Ounces", "peroz")}
      ${fieldButton(state.perOzField === "pieces", state.per10, "Pieces", "per10")}
    </div>
    ${numPad(state.perOzField === "oz")}
    ${held}
    <button class="btn primary save" data-action="save-per10" ${ready ? "" : "disabled"}>Continue</button>`;
}

function pickButtons(items) {
  return items.map((item) => `
    <button class="btn" data-action="choose" data-name="${esc(item.name)}">
      <span>${esc(item.name)}</span>
      <span class="ticket-num">${item.tickets == null ? "" : esc(formatNumber(item.tickets))}</span>
    </button>`).join("");
}

function itemBanner() {
  if (!state.item) return "";
  const remembered = state.justMatched
    ? `<div class="ok">Barcode ${esc(state.pendingCode)} ${state.item.pending ? "saved for this product" : "matched"}. It will be recognized next time.</div>`
    : "";
  const offList = state.item.offList
    ? `<div class="small warn" style="margin-top:8px">This name isn't on ${esc(monthListLabel(state.store))} yet. Saving this count will add it to that tab.</div>`
    : "";
  const pending = state.item.pending
    ? `<div class="small" style="margin-top:8px">New product, saved on this phone. ${getTesting().skipItems ? "Not sent to the sheet (testing)." : "It will be added to the sheet."}</div>`
    : "";
  return `
    <div class="card banner">
      <div class="item-name">${esc(state.item.name)}</div>
      <div class="muted" style="margin-top:4px">${esc(formatTickets(state.item.tickets))}</div>
      ${remembered}
      ${pending}
      ${offList}
    </div>`;
}

function countSideLabel() {
  if (!packsAllowed() || !state.item) return "pieces";
  const packs = knownPacks();
  if (packs.bag && packs.box) return "inners + cases";
  if (packs.bag) return "inners + loose";
  if (packs.box) return plural(packs.word || "case") + " + loose";
  return "pieces";
}

function kindScreen() {
  const countSide = countSideLabel();
  const backs = state.item ? backOptions(state.store, state.item.name) : [];
  const container = state.section === "Back" && backs.length
    ? `<button class="btn" data-action="kind-container"><span>Container</span><span class="side">how full</span></button>`
    : "";
  return `
    ${backButton("Scan again")}
    ${itemBanner()}
    <h1 class="tight">How are you counting it?</h1>
    <div class="stack" style="margin-top:12px">
      <button class="btn" data-action="kind-count"><span>Item count</span><span class="side">${esc(countSide)}</span></button>
      <button class="btn" data-action="kind-weight"><span>Weight</span><span class="side">lb + oz</span></button>
      ${container}
    </div>`;
}

function isFrontBin() {
  return state.section === "Front" && !!(state.item && state.item.bin);
}

function needsFrontCount() {
  return isFrontBin() && recordedCount(state.item && state.item.frontCount) == null;
}

function askFrontCount(next) {
  state.measure = "front";
  state.measureInput = "";
  state.measureNext = next;
  state.screen = "measure";
  render();
}

function landOnItem() {
  state.countInstead = false;
  state.measure = "";
  state.measureNext = "";
  state.binStep = "";
  if (needsOffListTickets()) {
    state.ticketInput = "";
    state.screen = "off-list-tickets";
    render();
    return;
  }
  if (needsFrontCount()) {
    askFrontCount("bin");
    return;
  }
  state.screen = isFrontBin() ? "bin" : "kind";
  render();
}

function fieldButton(active, value, label, field) {
  return `
    <button type="button" class="field ${active ? "on" : ""}" data-action="field" data-field="${field}">
      <div class="num">${esc(value || "0")}</div>
      <div class="lbl">${esc(label)}</div>
    </button>`;
}

function padAllowsDot() {
  return (state.screen === "weight" && state.weightField === "oz")
    || (state.screen === "per10" && state.perOzField === "oz")
    || (state.screen === "new-container" && state.weightField === "oz")
    || state.screen === "count";
}

function padUsesMath() {
  return state.screen === "count";
}

function numPad(allowDot, math) {
  const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", allowDot || math ? "." : "", "0", "del"];
  const ops = math ? ["+", "-", "x", "/", "(", ")"] : [];
  const button = (key) => (
    key === ""
      ? `<div class="pad-gap" aria-hidden="true"></div>`
      : `<button type="button" tabindex="-1" data-action="pad" data-key="${key === "del" ? "del" : esc(key)}">${key === "del" ? "⌫" : key === "x" ? "×" : esc(key)}</button>`
  );
  return `<div class="pad" data-allow-dot="${allowDot || math ? "1" : "0"}">${keys.map(button).join("")}</div>${ops.length ? `<div class="pad ops">${ops.map(button).join("")}</div>` : ""}`;
}

function exprLive(text) {
  const parsed = evalCountExpr(text);
  if (!parsed.ok || parsed.empty) return "";
  return "= " + formatNumber(parsed.value);
}

function exprNumber(text) {
  if (!String(text ?? "").trim()) return 0;
  const parsed = evalCountExpr(text);
  return parsed.ok ? parsed.value : null;
}

function sizeTextOk(text, size) {
  return String(text || "").trim() === "" || size != null;
}

function packMath() {
  const using = usingPacks();
  const perBag = enteredBagSize();
  const perBox = enteredBoxSize();
  const nBags = exprNumber(state.bags);
  const nBoxes = exprNumber(state.boxes);
  const nLoose = exprNumber(state.loose);
  const ready = nLoose != null && (!using || (nBags != null && nBoxes != null));
  const sizesOk = sizeTextOk(state.bagSize, perBag) && sizeTextOk(state.boxSize, perBox);
  const bagsText = String(state.bags).trim();
  const boxesText = String(state.boxes).trim();
  const looseText = String(state.loose).trim();
  const missingSize = using && ((bagsText && perBag == null) || (boxesText && perBox == null));
  let total = null;
  if (ready && sizesOk && !missingSize) {
    total = using
      ? (perBag ? (nBags || 0) * perBag : 0) + (perBox ? (nBoxes || 0) * perBox : 0) + (nLoose || 0)
      : nLoose;
  }
  const touched = using ? bagsText || boxesText || looseText : looseText;
  return {
    using,
    perBag,
    perBox,
    nBags,
    nBoxes,
    nLoose,
    total,
    canSave: total != null && touched !== "" && Number.isFinite(total),
  };
}

function packRow(active, value, label, hint, field) {
  return `
    <button type="button" class="field pack-row ${active ? "on" : ""}" data-action="field" data-field="${field}">
      <span class="lbl">${esc(label)}${hint ? `<span class="hint">${esc(hint)}</span>` : ""}</span>
      <span class="num">${esc(value || "0")}</span>
    </button>`;
}

function countActiveText() {
  return {
    bags: state.bags,
    boxes: state.boxes,
    loose: state.loose,
    bagSize: state.bagSize,
    boxSize: state.boxSize,
  }[state.countField] || "";
}

function countActiveLive() {
  const activeText = countActiveText();
  if (state.countField === "bagSize" || state.countField === "boxSize") return "";
  return /[+\-x×/()]/.test(String(activeText)) ? exprLive(activeText) : "";
}

function countTotalHtml(math) {
  if (math.total == null) return "Finish the math";
  return `<strong>${esc(formatNumber(math.total))} pcs</strong>`;
}

function packTotalHtml(math, equation) {
  const eq = math.total == null ? "Finish the math" : (equation || "\u00a0");
  const amount = math.total == null ? "\u00a0" : `${esc(formatNumber(math.total))} pcs`;
  return `<div class="eq" id="packEq">${esc(eq)}</div><strong>${amount}</strong>`;
}

function weightMathHtml() {
  const ounces = totalOz(state.lb || 0, state.oz || 0);
  const perOz = state.item ? state.item.perOz : null;
  const count = pieces({ kind: "weight", lb: Number(state.lb || 0), oz: Number(state.oz || 0), perOz });
  const rate = perOz ? " × " + (Math.round(perOz * 100) / 100) + " per oz = " : "";
  const result = perOz
    ? `<strong>${esc(formatNumber(count))} pcs</strong>`
    : `<span> · no per-oz value for this item yet</span>`;
  return `${esc(formatNumber(ounces))} oz${esc(rate)}${result}`;
}

function countScreen() {
  const math = packMath();
  const looseLive = exprLive(state.loose);
  const activeLive = countActiveLive();
  const word = boxWord();
  const rows = [];
  if (math.perBag || state.editPacks) {
    rows.push(packRow(state.countField === "bags", state.bags, "Inners", math.perBag ? " · " + formatNumber(math.perBag) + " each" : "", "bags"));
  }
  if (math.perBox || state.editPacks) {
    rows.push(packRow(state.countField === "boxes", state.boxes, capWord(word, 2), math.perBox ? " · " + formatNumber(math.perBox) + " each" : "", "boxes"));
  }
  if (state.editPacks || (math.using && (math.perBag || math.perBox))) {
    rows.push(packRow(state.countField === "loose", state.loose, "Loose pieces", "", "loose"));
  }
  const equation = describePackCount({
    bags: math.nBags,
    perBag: math.perBag,
    boxes: math.nBoxes,
    perBox: math.perBox,
    loose: math.nLoose,
    packWord: word,
  });
  const totalLine = `<div class="piece-total pad-slot" id="exprTotal">${packTotalHtml(math, equation)}</div>`;
  const editor = math.using
    ? `
      ${state.editPacks ? `
        <p class="sub">How many pieces are in each? Leave one blank if you don't use it.</p>
        <div class="fields">
          ${fieldButton(state.countField === "bagSize", state.bagSize, "In an inner", "bagSize")}
          ${fieldButton(state.countField === "boxSize", state.boxSize, "In a " + word, "boxSize")}
        </div>` : ""}
      ${rows.length ? `<div class="pack-rows">${rows.join("")}</div>` : ""}
      ${rows.length ? `<p class="math pad-slot" id="exprLive">${activeLive ? esc(activeLive) : ""}</p>` : ""}
      ${rows.length ? totalLine : ""}
      <div class="center"><button class="btn link" data-action="edit-packs">${state.editPacks ? "Done" : "Edit inner and case sizes"}</button></div>`
    : `
      <div class="muted">How many pieces?</div>
      <div class="figure" id="exprFigure">${esc(state.loose || "0")}</div>
      <p class="math pad-slot" id="exprLive">${looseLive ? esc(looseLive) : ""}</p>
      <input id="countExpr" class="expr" type="text" inputmode="none" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="Or type 3 x 6" value="${esc(state.loose)}">
      <div class="math pad-slot" id="exprTotal">${countTotalHtml(math)}</div>
      ${packsAllowed() ? `<div class="center"><button class="btn link" data-action="edit-packs">Inners or cases?</button></div>` : ""}`;
  return `
    ${backButton("Back")}
    ${itemBanner()}
    ${editor}
    ${numPad(false, true)}
    <button class="btn primary save" data-action="save-count" ${math.canSave ? "" : "disabled"}>${state.editingId != null ? "Update" : "Save"}</button>`;
}

function weightScreen() {
  const canSave = !!(state.lb || state.oz);
  return `
    ${backButton("Back")}
    ${itemBanner()}
    <div class="muted" style="margin-bottom:8px">Enter the weight. Tap lb or oz to switch.</div>
    <div class="fields">
      ${fieldButton(state.weightField === "lb", state.lb, "lb", "lb")}
      ${fieldButton(state.weightField === "oz", state.oz, "oz", "oz")}
    </div>
    <div class="math pad-slot" id="weightMath">${weightMathHtml()}</div>
    ${numPad(state.weightField === "oz")}
    <button class="btn primary save" data-action="save-weight" ${canSave ? "" : "disabled"}>Continue</button>`;
}

function containerScreen() {
  const list = listContainers();
  const picked = state.containerPick;
  const chosen = list.find((row) => row.name === picked);
  const grossLb = Number(state.lb || 0);
  const grossOz = Number(state.oz || 0);
  let math = "No container. The weight is saved as entered.";
  let warn = "";
  let canSave = true;
  if (chosen) {
    const net = tareNet(grossLb, grossOz, chosen.lb, chosen.oz);
    if (!net.ok) {
      math = "";
      warn = "That container weighs more than the scale. Pick another container, or go back and check the weight.";
      canSave = false;
    } else {
      math = formatLbOz(grossLb, grossOz) + " minus " + chosen.name + " " + formatLbOz(chosen.lb, chosen.oz) + " = " + formatLbOz(net.lb, net.oz);
    }
  }
  const rows = [
    `<button class="btn ${picked === "" ? "selected" : ""}" data-action="pick-container" data-name=""><span>No container</span></button>`,
    ...list.map((row) => `<button class="btn ${picked === row.name ? "selected" : ""}" data-action="pick-container" data-name="${esc(row.name)}"><span>${esc(row.name)}</span><span class="side">${esc(formatLbOz(row.lb, row.oz))}</span></button>`),
    `<button class="btn" data-action="new-container"><span>+ New container</span></button>`,
  ];
  return `
    ${backButton("Back")}
    ${itemBanner()}
    <h1 class="tight">Which container?</h1>
    <p class="sub">The empty weight is taken off before the count is saved.</p>
    <div class="stack">${rows.join("")}</div>
    ${math ? `<div class="math">${esc(math)}</div>` : ""}
    ${warn ? `<p class="warn">${esc(warn)}</p>` : ""}
    <button class="btn primary save" data-action="save-container-choice" ${canSave ? "" : "disabled"}>Save weight</button>`;
}

function newContainerScreen() {
  const name = state.newContainerName.trim();
  const ready = name && (state.newContainerLb !== "" || state.newContainerOz !== "");
  return `
    ${backButton("Back")}
    <h1>New container</h1>
    <p class="sub">Name it and enter how much it weighs empty.</p>
    <label class="field-label" for="containerName">Name</label>
    <input id="containerName" type="text" autocomplete="off" placeholder="Bucket" value="${esc(state.newContainerName)}">
    <div class="fields">
      ${fieldButton(state.weightField === "lb", state.newContainerLb, "Empty lb", "clb")}
      ${fieldButton(state.weightField === "oz", state.newContainerOz, "Empty oz", "coz")}
    </div>
    ${numPad(state.weightField === "oz")}
    <button class="btn primary save" data-action="save-new-container" ${ready ? "" : "disabled"}>Save container</button>`;
}

function currentBackOptions() {
  return state.item ? backOptions(state.store, state.item.name) : [];
}

function backTypeScreen() {
  const rows = currentBackOptions().map((row) => `
    <button class="btn" data-action="back-type" data-name="${esc(row.container)}">
      <span>${esc(row.container)}</span>
      <span class="side">${row.fullCount ? esc(formatNumber(row.fullCount)) + " full" : "full count needed"}</span>
    </button>`).join("");
  return `
    ${backButton("Back")}
    ${itemBanner()}
    <h1 class="tight">Which container?</h1>
    <div class="stack">${rows}</div>`;
}

function backFillScreen() {
  const buttons = BIN_WORDS.map((bin) => `
    <button class="btn bin" data-action="back-q" data-q="${bin.q}">
      <div class="jar" aria-hidden="true"><span style="height:${bin.q * 25}%"></span></div>
      <span>${esc(bin.word)}</span>
    </button>`).join("");
  return `
    ${backButton("Back")}
    ${itemBanner()}
    <h1 class="tight">How full is the ${esc(state.backName)}?</h1>
    <div class="bins">${buttons}</div>`;
}

function backFullScreen() {
  const ready = Number(state.measureInput) > 0;
  const held = getTesting().skipItems
    ? `<p class="small">Testing mode: this is used for the count, and it is not written to the sheet.</p>`
    : `<p class="small">This is saved on the Back Containers tab so it is not asked again.</p>`;
  return `
    ${backButton("Cancel")}
    ${itemBanner()}
    <h1>How many pieces fill one ${esc(state.backName)}?</h1>
    <div class="figure">${esc(state.measureInput || "0")}</div>
    ${numPad(false)}
    ${held}
    <button class="btn primary save" data-action="save-back-full" ${ready ? "" : "disabled"}>Continue</button>`;
}

function backMoreScreen() {
  const lines = state.containerPicks.map((row) => formatBin(row.q) + " " + row.name + " = " + formatNumber(row.pieces) + " pcs");
  const total = state.containerPicks.reduce((sum, row) => sum + row.pieces, 0);
  return `
    ${backButton("Back")}
    ${itemBanner()}
    <h1 class="tight">Another container?</h1>
    <div class="math">${esc(lines.join(" + "))}<br><strong>${esc(formatNumber(total))} pcs</strong></div>
    <div class="stack">
      <button class="btn" data-action="back-another">Another container</button>
      <button class="btn primary" data-action="back-done">Done</button>
    </div>`;
}

function linksScreen() {
  const links = getBarcodeLinks();
  const rows = links.length
    ? links.map((link) => `
      <div class="link-row">
        <div><strong>${esc(link.name)}</strong><div class="small">${esc(link.code)}${link.undone ? " · undone" : ""}</div></div>
        ${link.undone ? "" : `<button class="btn quiet" data-action="undo-link" data-id="${esc(link.id)}">Undo</button>`}
      </div>`).join("")
    : `<p class="sub">No barcode links from this phone yet.</p>`;
  return `
    ${backButton("Back")}
    <h1>Recent barcode links</h1>
    <p class="sub">The last links saved on this phone. Undo removes the link here and on the barcode sheet.</p>
    ${rows}`;
}

function binScreen() {
  const second = state.screen === "bin2";
  const buttons = BIN_WORDS.map((bin) => `
    <button class="btn bin" data-action="bin" data-q="${bin.q}">
      <div class="jar" aria-hidden="true"><span style="height:${bin.q * 25}%"></span></div>
      <span>${esc(bin.word)}</span>
    </button>`).join("");
  return `
    ${backButton("Back")}
    ${itemBanner()}
    <h1 class="tight">${second ? "How full is the second bin?" : "How full is the bin?"}</h1>
    ${second ? `<p class="sub">First bin: ${esc(formatBin(state.q1))}</p>` : ""}
    <div class="bins">${buttons}</div>
    ${second ? "" : `<button class="btn count-instead" data-action="count-instead">Count instead</button>`}`;
}

function formatBin(q) {
  const found = BIN_WORDS.find((bin) => bin.q === q);
  return found ? found.word : String(q);
}

function frontFullScreen() {
  return `
    ${backButton("Back")}
    ${itemBanner()}
    <h1 class="tight">Is the front of the bin full?</h1>
    <p class="sub">You counted ${esc(formatNumber(state.gross))} pieces.</p>
    <div class="stack">
      <button class="btn" data-action="front-yes"><span>Yes</span></button>
      <button class="btn" data-action="front-no"><span>No</span></button>
    </div>`;
}

function measureScreen() {
  const front = state.measure === "front";
  const ready = Number(state.measureInput) > 0;
  const held = getTesting().skipItems
    ? `<p class="small">Testing mode: this is used for the count, and it is not written to the sheet.</p>`
    : `<p class="small">This is saved on the item so it is not asked again.</p>`;
  return `
    ${backButton("Cancel")}
    ${itemBanner()}
    <h1>${front ? "How many pieces fit in the front of the bin?" : "How many pieces fill one full bin?"}</h1>
    <p class="sub">${front ? "This is the amount in the front of a full bin." : "This is one full bin of this item."}</p>
    <div class="figure">${esc(state.measureInput || "0")}</div>
    ${numPad(false)}
    ${held}
    <button class="btn primary save" data-action="save-measure" ${ready ? "" : "disabled"}>Continue</button>`;
}

function binAskScreen() {
  return `
    ${backButton("Back")}
    ${itemBanner()}
    <h1 class="tight">Is there a second bin?</h1>
    <p class="sub">First bin: ${esc(formatBin(state.q1))}</p>
    <div class="stack">
      <button class="btn" data-action="bin-yes"><span>Yes</span></button>
      <button class="btn" data-action="bin-no"><span>No</span></button>
    </div>`;
}

function savedScreen() {
  const last = state.entries.find((entry) => entry.id === state.lastSaved);
  const removed = state.banner === "removed" && !last;
  const headline = saveHeadline(last, removed);
  const failed = saveFailed(last);
  const pending = !!(last && last.sheetSync === "pending");
  const mark = failed ? "!" : pending ? "…" : "✓";
  const markClass = failed ? "check bad" : pending ? "check wait" : "check";
  const detail = last
    ? `<div class="muted">${esc(last.item)} · ${esc(last.section)} · ${esc(formatPieces(pieces(last)))}</div>`
    : "";
  const undo = last ? `<button class="btn quiet" data-action="undo">Undo</button>` : "";
  return `
    <div class="center saved-screen" style="padding:18px 0 8px">
      <div class="${markClass}" aria-hidden="true">${mark}</div>
      <h1 class="center">${headline}</h1>
      ${detail}
      ${state.sheetNote ? `<p class="small${failed ? " warn" : ""}" style="margin-top:8px">${esc(state.sheetNote)}</p>` : ""}
    </div>
    <div class="actions">
      <button class="btn primary" data-action="scan-next">Scan next</button>
      ${undo}
    </div>
    ${sessionList()}`;
}

function sessionGroups() {
  const order = [];
  const groups = {};
  state.entries.forEach((entry) => {
    const key = entry.store + "|" + entry.item;
    if (!groups[key]) {
      groups[key] = [];
      order.push(key);
    }
    groups[key].push(entry);
  });
  return { order, groups };
}

function entryButtons(entry) {
  return `
        <div class="entry ${entry.id === state.lastSaved ? "fresh" : ""}">
          <p>${esc(describeEntry(entry))} → <b>${esc(formatPieces(pieces(entry)))}</b></p>
          <div class="btns">
            <button class="btn small" data-action="edit" data-id="${entry.id}">Edit</button>
            <button class="btn small danger" data-action="remove" data-id="${entry.id}">Remove</button>
          </div>
        </div>`;
}

function appliedPieces(entry) {
  const applied = entry.sheetApplied || {};
  if (entry.kind === "weight") {
    if (!entry.perOz) return Number(applied.ounces) ? null : 0;
    return Math.round(Number(applied.ounces || 0) * entry.perOz);
  }
  if (entry.kind === "bin") {
    if (!entry.fullBin) return Number(applied.quarters) ? null : 0;
    return Math.round(entry.fullBin * Number(applied.quarters || 0) / 4);
  }
  return Number(applied.pieces) || 0;
}

// Saved, pending, and queued lines are already in the sheet cache.
// A local or testing line only adds the part that is not already in that cache,
// so editing a previously saved count cannot add the old amount again.
function unsyncedPieces(entry) {
  if (entry.sheetSync === "saved" || entry.sheetSync === "partial" || entry.sheetSync === "pending" || entry.sheetSync === "queued") {
    return 0;
  }
  const current = pieces(entry);
  const applied = appliedPieces(entry);
  if (current == null || applied == null) return null;
  return current - applied;
}

function addLocalOnlyCounts(counts, list) {
  const next = { ...counts };
  let unknown = false;
  for (const entry of list) {
    const count = unsyncedPieces(entry);
    if (count == null) {
      unknown = true;
      continue;
    }
    if (!count) continue;
    if (entry.kind === "weight") next.weightPieces += count;
    else if (entry.kind === "bin") next.binPieces += count;
    else if (entry.section === "Front") next.front += count;
    else if (entry.section === "Back") next.back += count;
    else if (entry.section === "Break Room") next.breakRoom += count;
    next.total += count;
  }
  next.unknown = unknown;
  return next;
}

function sheetCardCounts(first, list) {
  const sheet = getItemSheetCounts(first.store, first.item);
  if (!sheet) return null;
  return addLocalOnlyCounts(sheet, list);
}

function locationRows(first, list, counts) {
  const locations = getStoreLocations(first.store);
  return locations.map((location) => {
    const section = location.key === "back" ? "Back" : location.key === "breakRoom" ? "Break Room" : "Front";
    const rows = list.filter((entry) => entry.section === section).map(entryButtons).join("");
    const amount = counts[location.key] || 0;
    return `
        <div class="sec">
          <div class="sec-top"><span>${esc(location.name)}</span><span>${esc(formatNumber(amount))} pcs</span></div>
          ${rows}
        </div>`;
  }).join("");
}

function extraCountRows(list, counts) {
  const extras = [];
  if (counts.howManyInFront) extras.push({ label: "How many in front", amount: counts.howManyInFront });
  if (counts.weightPieces || list.some((entry) => entry.kind === "weight" && unsyncedPieces(entry))) {
    extras.push({ label: "Weight", amount: counts.weightPieces || 0 });
  }
  if (counts.binPieces || list.some((entry) => entry.kind === "bin" && unsyncedPieces(entry))) {
    extras.push({ label: "Bins", amount: counts.binPieces || 0 });
  }
  return extras.map((row) => `
        <div class="sec extra">
          <div class="sec-top"><span>${esc(row.label)}</span><span>${esc(formatNumber(row.amount))} pcs</span></div>
        </div>`).join("");
}

function sessionCardFromSheet(first, list) {
  const counts = sheetCardCounts(first, list);
  if (!counts) return "";
  const dupSection = SECTIONS.some((section) => list.filter((entry) => entry.section === section).length > 1);
  const fresh = list.some((entry) => entry.id === state.lastSaved);
  return `
      <article class="card group ${fresh ? "fresh" : ""}">
        <div class="group-top">
          <div class="group-name">${esc(first.item)}</div>
          <div class="group-total">${esc(formatNumber(counts.total))} pcs</div>
        </div>
        <div class="small" style="margin-top:2px">${esc(first.store)} · ${esc(formatTickets(first.tickets))}${counts.unknown ? " · some pieces unknown" : ""}</div>
        ${dupSection ? `<div class="small warn" style="margin-top:4px">Counted more than once in the same section</div>` : ""}
        <div class="rules">${locationRows(first, list, counts)}${extraCountRows(list, counts)}</div>
      </article>`;
}

function sessionCardFromEntries(first, list) {
  const secTotals = [];
  SECTIONS.forEach((section) => {
    const inSection = list.filter((entry) => entry.section === section);
    if (!inSection.length) return;
    let total = 0;
    let unknown = false;
    inSection.forEach((entry) => {
      const count = pieces(entry);
      if (count == null) unknown = true;
      else total += count;
    });
    secTotals.push({ section, total, unknown, count: inSection.length });
  });
  const grand = secTotals.reduce((sum, row) => sum + row.total, 0);
  const anyUnknown = secTotals.some((row) => row.unknown);
  const dupSection = secTotals.some((row) => row.count > 1);
  const formula = secTotals.length > 1
    ? secTotals.map((row) => row.section + " " + formatNumber(row.total)).join(" + ") + " = " + formatNumber(grand)
    : "";
  const fresh = list.some((entry) => entry.id === state.lastSaved);
  const sections = secTotals.map((row) => {
    const rows = list.filter((entry) => entry.section === row.section).map(entryButtons).join("");
    return `
        <div class="sec">
          <div class="sec-top"><span>${esc(row.section)}</span><span>${esc(formatNumber(row.total))} pcs</span></div>
          ${rows}
        </div>`;
  }).join("");
  return `
      <article class="card group ${fresh ? "fresh" : ""}">
        <div class="group-top">
          <div class="group-name">${esc(first.item)}</div>
          <div class="group-total">${esc(formatNumber(grand))} pcs</div>
        </div>
        <div class="small" style="margin-top:2px">${esc(first.store)} · ${esc(formatTickets(first.tickets))}${formula ? " · " + esc(formula) : ""}${anyUnknown ? " · some pieces unknown" : ""}</div>
        ${dupSection ? `<div class="small warn" style="margin-top:4px">Counted more than once in the same section</div>` : ""}
        <div class="rules">${sections}</div>
      </article>`;
}

function sessionList() {
  if (!state.entries.length) return "";
  const { order, groups } = sessionGroups();
  const cards = order.map((key) => {
    const list = groups[key];
    const first = list[0];
    return sessionCardFromSheet(first, list) || sessionCardFromEntries(first, list);
  }).join("");
  const noun = order.length === 1 ? "item" : "items";
  return `
    <section class="session">
      <h2>Counted this session (${order.length} ${noun})</h2>
      <div class="stack">${cards}</div>
    </section>`;
}

function refreshSessionDom() {
  const current = document.querySelector(".session");
  const html = sessionList();
  if (!html) {
    if (current) current.remove();
    return;
  }
  const wrap = document.createElement("div");
  wrap.innerHTML = html;
  const next = wrap.firstElementChild;
  if (!next) return;
  if (current) current.replaceWith(next);
  else {
    const buttons = document.querySelector(".group-buttons");
    if (buttons) buttons.after(next);
  }
}

function refreshAfterSheet(savedId) {
  state.entries = getCounts();
  const fresh = state.entries.find((entry) => entry.id === savedId);
  if (fresh) {
    state.sheetNote = sheetNoteFor(fresh);
    if (state.screen === "scan") state.reloadNote = cameraSaveNote(fresh);
  } else if (getSheetStatus().error) {
    state.sheetNote = getSheetStatus().message;
  }
  if (state.lastSaved !== savedId) return;
  if (state.screen === "saved") render();
  else if (state.screen === "scan") {
    if (cameraIsOn()) {
      const slot = document.getElementById("statusNotes");
      if (slot) slot.innerHTML = notesHtml();
      refreshSessionDom();
    } else render();
  }
}

function dialog() {
  if (state.groupConfirm) return groupDialog();
  if (state.dupDraft && state.section) return dupDialog();
  if (state.confirmClear) return clearDialog();
  if (state.confirmRemove != null) return removeDialog();
  return "";
}

function sectionLabel(store, section) {
  const key = section === "Back" ? "back" : section === "Break Room" ? "breakRoom" : "front";
  const found = getStoreLocations(store).find((location) => location.key === key);
  return found && found.name ? found.name : section;
}

function removeDialog() {
  const entry = state.entries.find((item) => item.id === state.confirmRemove);
  if (!entry) return "";
  const count = pieces(entry);
  const amount = count == null ? "this count" : formatPieces(count);
  const location = sectionLabel(entry.store, entry.section);
  return `
    <div class="overlay" role="dialog" aria-modal="true" aria-labelledby="removeTitle">
      <div class="backdrop" data-action="cancel-remove"></div>
      <div class="dialog">
        <h2 id="removeTitle">Are you sure?</h2>
        <p class="muted" style="margin-top:6px">Remove ${esc(amount)} of ${esc(entry.item)} from ${esc(location)} at ${esc(entry.store)}?</p>
        <div class="stack">
          <button class="btn danger solid" data-action="confirm-remove">Remove</button>
          <button class="btn quiet" data-action="cancel-remove">Cancel</button>
        </div>
      </div>
    </div>`;
}

function askRemove(id) {
  const entry = state.entries.find((item) => item.id === id);
  if (!entry) return;
  state.confirmRemove = id;
  render(true);
  const cancel = document.querySelector('.dialog [data-action="cancel-remove"]');
  if (cancel) cancel.focus();
}

function cancelRemove() {
  if (state.confirmRemove == null) return;
  state.confirmRemove = null;
  render(true);
}

function finishRemove(id) {
  removeCount(id);
  state.entries = getCounts();
  if (state.lastSaved === id) state.lastSaved = null;
  state.confirmRemove = null;
  render();
}

function countedDraft() {
  return {
    ...state.dupDraft,
    perOz: state.item ? state.item.perOz : null,
    fullBin: state.item ? state.item.fullBin : null,
  };
}

// The number already entered, shaped for the section it will be saved in.
// Front keeps a loose piece count. A bin moved out of Front becomes that
// piece estimate, so Back and Break Room get column K or L, not bin quarters.
function draftForSection(section) {
  const base = countedDraft();
  if (base.kind === "bin" && section !== "Front") {
    const count = pieces(base);
    if (count == null) return null;
    return {
      kind: "count",
      count,
      loose: count,
      containerNote: describeEntry(base),
      section,
    };
  }
  if (base.kind === "count" && section === "Front") {
    const loose = { kind: "count", count: base.count, loose: base.count, section };
    if (base.frontFull === true || base.frontFull === false) {
      loose.gross = base.gross;
      loose.frontCount = base.frontCount;
      loose.frontFull = base.frontFull;
    }
    return loose;
  }
  return { ...state.dupDraft, section };
}

function dupDialog() {
  const section = dupSectionNow();
  const earlier = countsIn(section);
  const already = earlier.reduce((sum, entry) => sum + (pieces(entry) ?? 0), 0);
  const draft = countedDraft();
  const moves = SECTIONS.filter((name) => name !== section && draftForSection(name)).map((name) => `
    <button class="btn quiet" data-action="dup-section" data-section="${esc(name)}">Save in ${esc(name)}</button>`).join("");
  return `
    <div class="overlay" role="dialog" aria-modal="true" aria-labelledby="dupTitle">
      <div class="backdrop"></div>
      <div class="dialog">
        <h2 id="dupTitle">Already counted in ${esc(section)}: ${esc(formatNumber(already))} pcs</h2>
        <p class="muted" style="margin-top:6px">${esc(state.item ? state.item.name : "")}. This count: ${esc(formatPieces(pieces(draft)))}. Add this count too?</p>
        <div class="stack">
          <button class="btn primary" data-action="dup-add">Yes, add it</button>
          <button class="btn quiet" data-action="dup-replace">Replace the earlier one</button>
          ${moves ? `<p class="small">Or save this count in</p>${moves}` : ""}
          <button class="btn quiet" data-action="dup-cancel" style="color:var(--muted)">No, cancel</button>
        </div>
      </div>
    </div>`;
}

function clearDialog() {
  return `
    <div class="overlay" role="dialog" aria-modal="true" aria-labelledby="clearTitle">
      <div class="backdrop"></div>
      <div class="dialog">
        <h2 id="clearTitle">Start a new session?</h2>
        <p class="muted" style="margin-top:6px">This clears the counts saved on this phone. Barcodes this phone has learned stay. Nothing is removed from the Google Sheet.</p>
        <div class="stack">
          <button class="btn primary" data-action="confirm-clear">Clear counts</button>
          <button class="btn quiet" data-action="cancel-clear">Cancel</button>
        </div>
      </div>
    </div>`;
}

function sheetNoteFor(entry) {
  if (!entry) return "";
  if (entry.sheetSync === "skipped") return "Saved here. Not sent to the sheet (testing).";
  if (entry.sheetSync === "local") return "Saved on this phone. The Google Sheet isn't connected yet.";
  if (entry.sheetSync === "pending") return "Saving to the sheet…";
  if (entry.sheetSync === "saved") return "Saved to the sheet.";
  if (entry.sheetSync === "partial") return entry.sheetError || "Part of this count could not be written.";
  if (entry.sheetSync === "queued") return "Saved on this phone. The sheet didn't take it yet. I'll try again.";
  if (entry.sheetSync === "error") {
    const detail = entry.sheetError || "The sheet didn't take that count.";
    return "This count was not saved to the sheet. " + detail;
  }
  return "";
}

function rememberPlace() {
  savePrefs(state.store, state.section);
}

function chooseStore(id) {
  state.store = id;
  state.section = null;
  state.fromCamera = false;
  state.cameraDismissed = true;
  state.menuOpen = false;
  state.screen = "section";
  rememberPlace();
  render();
  refreshStore(id).then(() => {
    if (state.store !== id || state.screen === "settings" || cameraIsOn()) return;
    render();
  });
}

function chooseSection(section) {
  state.section = section;
  state.menuOpen = false;
  state.screen = "scan";
  rememberPlace();
  render();
}

let suggestions = [];

function looksLikeBarcode(text) {
  const raw = String(text || "").replace(/[\s-]/g, "");
  const digits = raw.replace(/\D/g, "");
  return digits.length >= 6 && digits.length >= raw.length * 0.8;
}

function paintSuggestions() {
  const box = document.getElementById("suggest");
  if (!box) return;
  const query = state.typed.trim();
  suggestions = query && state.store ? searchCatalog(state.store, query) : [];
  if (!query) {
    box.innerHTML = "";
    return;
  }
  const matched = groupForQuery(query, state.store);
  const groupButton = matched
    ? `<button type="button" class="btn" data-action="open-group" data-group="${esc(matched.id)}"><span>${esc(matched.label)}</span><span class="side">${esc(matched.side)}</span></button>`
    : "";
  const rows = suggestions.map((item, index) => `
    <button type="button" class="btn" data-action="suggest" data-index="${index}">
      <span>${esc(item.name)}</span>
      <span class="ticket-num">${item.tickets == null ? "" : esc(formatNumber(item.tickets))}</span>
    </button>`).join("");
  const other = otherStoreSection(query, suggestions.length);
  const empty = suggestions.length || matched
    ? other
    : `<div class="muted" style="padding:8px 4px 4px">No match.</div>
       ${other}
       <button type="button" class="btn primary" data-action="add-from-search">Add as a new product</button>`;
  box.innerHTML = groupButton + rows + empty;
  if (query && !suggestions.length) loadOtherCatalog();
}

function loadOtherCatalog() {
  const other = otherStoreId(state.store);
  if (!other || !sheetEnabled() || catalogInfo(other).source === "sheet") return;
  if (state.otherCatalogLoading === other) return;
  state.otherCatalogLoading = other;
  ensureStoreCatalog(other).then(() => {
    state.otherCatalogLoading = "";
    if (state.screen === "scan") paintSuggestions();
    if (state.screen === "pick") {
      const list = document.getElementById("pickList");
      if (!list) return;
      const items = filteredItems();
      list.innerHTML = pickButtons(items) + pickEmpty(items);
    }
  });
}

function copiedDetailsHtml() {
  const details = state.copyFrom;
  if (!details) return "";
  const bits = [];
  if (details.tickets != null) bits.push(formatNumber(details.tickets) + " tickets");
  if (details.inner) bits.push(formatNumber(details.inner) + " in an inner");
  if (details.caseSize) bits.push(formatNumber(details.caseSize) + " in a case");
  if (details.perOz) bits.push("pieces per ounce");
  if (details.fullBin) bits.push("full bin " + formatNumber(details.fullBin));
  if (details.bin) bits.push(details.doubleBin ? "bin, two bins" : "bin");
  if (details.containers && details.containers.length) bits.push(details.containers.join(", "));
  if (details.barcodes && details.barcodes.length) bits.push(details.barcodes.length === 1 ? "1 barcode" : details.barcodes.length + " barcodes");
  if (!bits.length) return `<div class="small" style="margin-top:8px">Copied from ${esc(details.store)}. Check the name before it is saved.</div>`;
  return `<div class="small" style="margin-top:8px">From ${esc(details.store)}: ${esc(bits.join(" · "))}. Change anything that is different here.</div>`;
}

function startAddFromOther(name) {
  const other = otherStoreId(state.store);
  const details = other ? otherStoreItem(other, name) : null;
  if (!details) return;
  state.copyFrom = details;
  state.newName = details.name;
  state.nameError = "";
  state.ticketInput = details.tickets == null ? "" : String(details.tickets);
  state.screen = "new-name";
  render();
}

function selectKnownItem(item) {
  if (!item) return;
  state.fromCamera = false;
  state.cameraDismissed = true;
  state.typed = "";
  suggestions = [];
  resetEntry();
  state.editingId = null;
  state.dupDraft = null;
  state.justMatched = false;
  state.pendingCode = item.offList && item.barcode ? String(item.barcode) : "";
  state.item = item;
  landOnItem();
}

function submitSearch() {
  const typed = state.typed.trim();
  if (!typed || !state.store) return;
  state.fromCamera = false;
  state.cameraDismissed = true;
  if (groupForQuery(typed, state.store)) {
    openGroup(typed);
    return;
  }
  const found = lookupBarcode(typed, state.store, null);
  if (found.item || looksLikeBarcode(typed)) {
    handleCode(typed, null);
    return;
  }
  const matches = searchCatalog(state.store, typed);
  if (matches.length === 1 && !otherStoreMatches(typed).length) {
    selectKnownItem(matches[0]);
    return;
  }
  if (matches.length > 1 || otherStoreMatches(typed).length) {
    paintSuggestions();
    return;
  }
  startNewFromSearch();
}

function startNewFromSearch() {
  const typed = state.typed.trim();
  if (looksLikeBarcode(typed)) {
    handleCode(typed, null);
    return;
  }
  state.pendingCode = "";
  state.search = "";
  state.copyFrom = null;
  state.newName = typed;
  state.nameError = "";
  state.ticketInput = "";
  state.screen = "new-name";
  render();
}

function handleCode(raw, format) {
  const typed = String(raw ?? "").replace(/\s/g, "");
  if (!typed || !state.store) return;
  if (!state.fromCamera) state.cameraDismissed = true;
  const found = lookupBarcode(typed, state.store, format);
  state.typed = "";
  resetEntry();
  state.editingId = null;
  state.dupDraft = null;
  state.justMatched = false;
  if (found.item) {
    state.item = found.item;
    state.pendingCode = found.raw || typed;
    landOnItem();
    return;
  } else {
    state.item = null;
    state.pendingCode = typed;
    state.search = "";
    state.screen = "pick";
  }
  render();
}

function chooseItem(name) {
  const item = getItems(state.store).find((candidate) => candidate.name === name);
  if (!item) return;
  showLinkToast(saveBarcode(state.pendingCode, state.store, item.name, { pending: !!item.pending }));
  state.item = item;
  state.justMatched = true;
  state.nameError = "";
  state.editingId = null;
  landOnItem();
}

function startNewProduct() {
  state.copyFrom = null;
  state.newName = state.search.trim();
  state.nameError = "";
  state.ticketInput = "";
  state.screen = "new-name";
  render();
}

function saveOffListTickets() {
  if (!state.item || state.ticketInput === "") return;
  const tickets = Number(state.ticketInput);
  if (!Number.isSafeInteger(tickets) || tickets < 0) return;
  state.item = { ...state.item, tickets };
  landOnItem();
}

function continueNewName() {
  const name = state.newName.trim();
  if (!name) return;
  const existing = getItems(state.store).find((item) => item.name.toLowerCase() === name.toLowerCase());
  if (existing) {
    state.nameError = existing.name;
    render();
    return;
  }
  state.newName = name;
  state.nameError = "";
  state.screen = "new-confirm";
  render();
}

function saveNewProduct() {
  if (state.ticketInput === "") return;
  const tickets = Number(state.ticketInput);
  const item = addItem(state.store, { name: state.newName.trim(), ticketValue: tickets });
  if (!item) {
    state.nameError = state.newName.trim();
    state.screen = "new-name";
    render();
    return;
  }
  if (state.copyFrom) copyOtherStoreDetails(state.store, item.name, state.copyFrom);
  state.copyFrom = null;
  showLinkToast(saveBarcode(state.pendingCode, state.store, item.name, { pending: true }));
  state.item = getItems(state.store).find((row) => row.name === item.name) || item;
  state.justMatched = true;
  state.editingId = null;
  landOnItem();
}

function savePer10() {
  const pieces = Number(state.per10);
  const ounces = Number(state.perOzOz);
  if (!Number.isSafeInteger(pieces) || pieces <= 0 || !(ounces > 0) || !state.item || !state.store) return;
  const perOz = savePiecesPer10(state.store, state.item.name, pieces, ounces);
  if (perOz == null) return;
  state.item = { ...state.item, perOz };
  state.lb = "";
  state.oz = "";
  state.weightField = "lb";
  state.screen = "weight";
  render();
}

function loadPackFields() {
  if (!packsAllowed() || !state.item) return;
  const packs = knownPacks();
  state.packWord = packs.word || "case";
  state.bagSize = packs.bag ? String(packs.bag) : "";
  state.boxSize = packs.box ? String(packs.box) : "";
  if (packs.bag && !packs.box) state.countField = "bags";
  else if (packs.box && !packs.bag) state.countField = "boxes";
  else if (packs.bag && packs.box) state.countField = "bags";
}

function sizesMatch(perBag, perBox, other) {
  const bag = other && other.bag ? other.bag : null;
  const box = other && other.box ? other.box : null;
  return perBag === bag && perBox === box;
}

function commitPackSizes() {
  if (!packsAllowed() || !state.store || !state.item) return;
  if (!sizeTextOk(state.bagSize, enteredBagSize()) || !sizeTextOk(state.boxSize, enteredBoxSize())) return;
  const perBag = enteredBagSize();
  const perBox = enteredBoxSize();
  const named = parsePack(state.item.name);
  const fromName = {
    bag: named && named.word === "inner" ? named.size : null,
    box: named && named.word !== "inner" ? named.size : null,
  };
  const stored = savedPacks();
  if (!stored && sizesMatch(perBag, perBox, fromName)) return;
  if (stored && stored.explicit && sizesMatch(perBag, perBox, stored)) return;
  if (stored && !stored.explicit && sizesMatch(perBag, perBox, resolvePacks(state.item.name, stored))) return;
  saveItemPacks(state.store, state.item.name, perBag, perBox);
}

function startCount() {
  resetEntry();
  loadPackFields();
  state.screen = "count";
  render();
}

let linkTimer = 0;

function showLinkToast(saved) {
  if (!saved || !saved.linkId) return;
  state.linkToast = { id: saved.linkId, name: saved.name, until: Date.now() + 10000 };
  clearTimeout(linkTimer);
  linkTimer = setTimeout(() => {
    if (state.linkToast && state.linkToast.id === saved.linkId) {
      state.linkToast = null;
      render();
    }
  }, 10000);
}

function undoLink(id) {
  undoBarcodeLink(id);
  if (state.linkToast && state.linkToast.id === id) state.linkToast = null;
  render();
}

function openContainers() {
  const remembered = state.item ? lastContainer(state.store, state.item.name) : "";
  state.containerPick = listContainers().some((row) => row.name === remembered) ? remembered : "";
  state.screen = "container";
  render();
}

function saveContainerChoice() {
  const chosen = listContainers().find((row) => row.name === state.containerPick);
  const grossLb = Number(state.lb || 0);
  const grossOz = Number(state.oz || 0);
  let lb = grossLb;
  let oz = grossOz;
  const extra = {};
  if (chosen) {
    const net = tareNet(grossLb, grossOz, chosen.lb, chosen.oz);
    if (!net.ok) return;
    lb = net.lb;
    oz = net.oz;
    extra.container = chosen.name;
    extra.tareLb = chosen.lb;
    extra.tareOz = chosen.oz;
    extra.grossLb = grossLb;
    extra.grossOz = grossOz;
  }
  if (state.item) rememberContainer(state.store, state.item.name, chosen ? chosen.name : "");
  saveDraft({ kind: "weight", lb, oz, ...extra });
}

function saveNewContainer() {
  const saved = saveContainer(state.newContainerName, Number(state.newContainerLb || 0), Number(state.newContainerOz || 0));
  if (!saved) return;
  state.containerPick = saved.name;
  state.newContainerName = "";
  state.newContainerLb = "";
  state.newContainerOz = "";
  state.screen = "container";
  render();
}

function startBackContainers() {
  state.containerPicks = [];
  const options = currentBackOptions();
  if (!options.length) return;
  if (options.length === 1) {
    state.backName = options[0].container;
    state.screen = "back-fill";
  } else {
    state.backName = "";
    state.screen = "back-type";
  }
  render();
}

function addBackPiece(name, full, quarters) {
  const count = containerPieces(full, quarters);
  if (count == null) return;
  state.containerPicks = [...state.containerPicks, { name, q: quarters, pieces: count }];
  state.screen = "back-more";
  render();
}

function chooseBackQuarter(quarters) {
  const opt = currentBackOptions().find((row) => row.container === state.backName);
  if (!opt) return;
  if (!opt.fullCount) {
    state.pendingQ = quarters;
    state.measureInput = "";
    state.screen = "back-full";
    render();
    return;
  }
  addBackPiece(opt.container, opt.fullCount, quarters);
}

function saveBackFullCount() {
  const pieces = Number(state.measureInput);
  if (!Number.isSafeInteger(pieces) || pieces <= 0 || !state.item) return;
  saveBackFull(state.store, state.item.name, state.backName, pieces);
  addBackPiece(state.backName, pieces, state.pendingQ);
}

function doneBack() {
  const total = state.containerPicks.reduce((sum, row) => sum + row.pieces, 0);
  const note = state.containerPicks.map((row) => formatBin(row.q) + " " + row.name).join(" + ") + " = " + formatNumber(total) + " pcs";
  saveDraft({ kind: "count", count: total, loose: total, containerNote: note });
}

function saveInSection(section) {
  const draft = draftForSection(section);
  if (!draft || section === dupSectionNow()) return;
  const { section: _section, ...count } = draft;
  state.dupDraft = count;
  if (countsIn(section).length) {
    state.dupSection = section;
    render();
    return;
  }
  state.dupSection = section;
  commit({ ...count, section }, []);
}

function saveDraft(partial) {
  if (state.editingId == null && earlierHere().length > 0) {
    state.dupDraft = partial;
    state.dupSection = null;
    render();
    return;
  }
  commit(partial, []);
}

function commit(partial, replaceIds) {
  const saved = saveCount({
    id: state.editingId ?? undefined,
    store: state.store,
    section: state.section,
    item: state.item.name,
    tickets: state.item.tickets,
    fullBin: state.item.fullBin,
    perOz: state.item.perOz,
    ...partial,
  }, replaceIds);
  state.entries = getCounts();
  state.lastSaved = saved ? saved.id : null;
  state.editingId = null;
  state.dupDraft = null;
  state.dupSection = null;
  state.banner = "saved";
  state.sheetNote = sheetNoteFor(saved);
  resetEntry();
  const backToCamera = state.fromCamera && !state.cameraDismissed;
  state.screen = backToCamera ? "scan" : "saved";
  if (backToCamera) state.reloadNote = cameraSaveNote(saved);
  render();
  const savedId = state.lastSaved;
  whenSheetIdle().then(() => refreshAfterSheet(savedId));
}

function chooseQuarter(quarters) {
  if (state.screen === "bin2") state.binStep = "second";
  else state.binStep = "";
  if (!state.item || !state.item.fullBin) {
    state.pendingQ = quarters;
    state.measure = "fullBin";
    state.measureInput = "";
    state.screen = "measure";
    render();
    return;
  }
  finishQuarter(quarters);
}

function finishQuarter(quarters) {
  if (state.binStep === "second") {
    saveDraft({ kind: "bin", q1: state.q1, q2: quarters });
    return;
  }
  if (state.store === "CPR" && state.item && state.item.doubleBin) {
    state.q1 = quarters;
    state.screen = "bin2ask";
    render();
    return;
  }
  saveDraft({ kind: "bin", q1: quarters });
}

function saveMeasureScreen() {
  const pieces = Number(state.measureInput);
  if (!Number.isSafeInteger(pieces) || pieces <= 0 || !state.item || !state.store) return;
  const field = state.measure === "front" ? "frontCount" : "fullBin";
  const saved = saveMeasure(state.store, state.item.name, field, pieces);
  if (saved == null) return;
  state.item = { ...state.item, [field]: saved };
  const quarters = state.pendingQ;
  state.measure = "";
  state.measureInput = "";
  if (field === "frontCount") {
    if (state.measureNext === "bin") {
      state.measureNext = "";
      state.screen = "bin";
      render();
      return;
    }
    state.measureNext = "";
    saveFrontAdjusted(frontNet(state.gross, saved), saved);
    return;
  }
  finishQuarter(quarters);
}

function countTotal() {
  const math = packMath();
  return math.canSave ? math.total : null;
}

function countPayload(count, extra) {
  const math = packMath();
  const nBags = math.nBags || 0;
  const nBoxes = math.nBoxes || 0;
  const nLoose = math.nLoose || 0;
  const word = boxWord();
  if (math.using) commitPackSizes();
  const bags = math.using && nBags !== 0 && math.perBag ? { bags: nBags, perBag: math.perBag } : {};
  const boxes = math.using && nBoxes !== 0 && math.perBox ? { boxes: nBoxes, perBox: math.perBox, packWord: word } : {};
  return {
    kind: "count",
    count,
    loose: nLoose,
    ...bags,
    ...boxes,
    ...extra,
  };
}

function saveCountScreen() {
  const total = countTotal();
  if (total == null) return;
  if (state.countInstead && isFrontBin()) {
    state.gross = total;
    state.screen = "front-full";
    render();
    return;
  }
  saveDraft(countPayload(total));
}

function saveFrontAdjusted(net, frontCount) {
  saveDraft(countPayload(net, {
    gross: state.gross,
    frontCount,
    frontFull: false,
  }));
}

function setPadText(id, text) {
  const el = document.getElementById(id);
  if (el) el.textContent = text;
}

function setPadHtml(id, html) {
  const el = document.getElementById(id);
  if (el) el.innerHTML = html;
}

function paintFieldValues() {
  document.querySelectorAll("[data-action='field']").forEach((button) => {
    const field = button.dataset.field;
    let active = false;
    let value = "";
    if (field === "lb" || field === "clb") {
      active = state.weightField === "lb";
      value = field === "clb" ? state.newContainerLb : state.lb;
    } else if (field === "oz" || field === "coz") {
      active = state.weightField === "oz";
      value = field === "coz" ? state.newContainerOz : state.oz;
    } else if (field === "peroz") {
      active = state.perOzField === "oz";
      value = state.perOzOz;
    } else if (field === "per10") {
      active = state.perOzField === "pieces";
      value = state.per10;
    } else {
      active = state.countField === field;
      value = {
        bags: state.bags,
        boxes: state.boxes,
        loose: state.loose,
        bagSize: state.bagSize,
        boxSize: state.boxSize,
      }[field] || "";
    }
    button.classList.toggle("on", active);
    const num = button.querySelector(".num");
    if (num) num.textContent = value || "0";
  });
}

function paintPadKeys() {
  const pad = document.querySelector(".pad:not(.ops)");
  if (!pad) return false;
  const allowDot = padAllowsDot();
  const math = padUsesMath();
  const wantDot = allowDot || math ? "1" : "0";
  if (pad.dataset.allowDot === wantDot) return true;
  const wrap = document.createElement("div");
  wrap.innerHTML = numPad(allowDot, math);
  const nextPad = wrap.querySelector(".pad:not(.ops)");
  const nextOps = wrap.querySelector(".pad.ops");
  if (!nextPad) return false;
  pad.replaceWith(nextPad);
  const ops = document.querySelector(".pad.ops");
  if (ops && nextOps) ops.replaceWith(nextOps);
  else if (!ops && nextOps) nextPad.after(nextOps);
  else if (ops && !nextOps) ops.remove();
  return true;
}

function countDomMatches() {
  const math = packMath();
  const bags = document.querySelector('[data-action="field"][data-field="bags"]');
  const boxes = document.querySelector('[data-action="field"][data-field="boxes"]');
  const bagSize = document.querySelector('[data-action="field"][data-field="bagSize"]');
  const looseRow = document.querySelector('[data-action="field"][data-field="loose"]');
  if (!!bagSize !== !!state.editPacks) return false;
  if (!!bags !== !!(math.perBag || state.editPacks)) return false;
  if (!!boxes !== !!(math.perBox || state.editPacks)) return false;
  if (!!looseRow !== !!(state.editPacks || (math.using && (math.perBag || math.perBox)))) return false;
  return true;
}

function paintCountPad() {
  if (!countDomMatches()) return false;
  const math = packMath();
  paintFieldValues();
  if (!math.using) {
    setPadText("exprFigure", state.loose || "0");
    setPadText("exprLive", exprLive(state.loose));
    const input = document.getElementById("countExpr");
    if (input && input.value !== state.loose) input.value = state.loose;
    setPadHtml("exprTotal", countTotalHtml(math));
  } else {
    const bagsLbl = document.querySelector('[data-action="field"][data-field="bags"] .lbl');
    const boxesLbl = document.querySelector('[data-action="field"][data-field="boxes"] .lbl');
    if (bagsLbl) bagsLbl.innerHTML = `Inners${math.perBag ? `<span class="hint"> · ${esc(formatNumber(math.perBag))} each</span>` : ""}`;
    if (boxesLbl) boxesLbl.innerHTML = `${esc(capWord(boxWord(), 2))}${math.perBox ? `<span class="hint"> · ${esc(formatNumber(math.perBox))} each</span>` : ""}`;
    setPadText("exprLive", countActiveLive());
    const equation = describePackCount({
      bags: math.nBags,
      perBag: math.perBag,
      boxes: math.nBoxes,
      perBox: math.perBox,
      loose: math.nLoose,
      packWord: boxWord(),
    });
    setPadHtml("exprTotal", packTotalHtml(math, equation));
  }
  const save = document.querySelector('[data-action="save-count"]');
  if (save) save.disabled = !math.canSave;
  return !!document.querySelector(".pad");
}

function paintPadScreen() {
  if (!padScreen() || !document.querySelector(".pad")) return false;
  const y = window.scrollY;
  paintPadKeys();
  if (state.screen === "count" && !paintCountPad()) return false;
  else if (state.screen === "weight") {
    paintFieldValues();
    setPadHtml("weightMath", weightMathHtml());
    const save = document.querySelector('[data-action="save-weight"]');
    if (save) save.disabled = !(state.lb || state.oz);
  } else if (state.screen === "new-tickets" || state.screen === "off-list-tickets") {
    const figure = document.querySelector(".figure");
    if (figure) figure.textContent = state.ticketInput || "0";
    const save = document.querySelector(state.screen === "new-tickets" ? '[data-action="save-new-item"]' : '[data-action="save-off-list-tickets"]');
    if (save) save.disabled = state.ticketInput === "";
  } else if (state.screen === "per10") {
    paintFieldValues();
    const ounces = Number(state.perOzOz);
    const save = document.querySelector('[data-action="save-per10"]');
    if (save) save.disabled = !(Number(state.per10) > 0 && ounces > 0);
  } else if (state.screen === "measure" || state.screen === "back-full") {
    const figure = document.querySelector(".figure");
    if (figure) figure.textContent = state.measureInput || "0";
    const save = document.querySelector(state.screen === "measure" ? '[data-action="save-measure"]' : '[data-action="save-back-full"]');
    if (save) save.disabled = !(Number(state.measureInput) > 0);
  } else if (state.screen === "new-container") {
    paintFieldValues();
    const save = document.querySelector('[data-action="save-new-container"]');
    if (save) save.disabled = !state.newContainerName.trim() || (state.newContainerLb === "" && state.newContainerOz === "");
  }
  if (window.scrollY !== y) window.scrollTo(0, y);
  return true;
}

function padPress(key) {
  const countMath = state.screen === "count";
  let allowDot = (state.screen === "weight" && state.weightField === "oz")
    || (state.screen === "per10" && state.perOzField === "oz")
    || (state.screen === "new-container" && state.weightField === "oz")
    || countMath;
  let value = "";
  let set = () => {};
  if (state.screen === "new-tickets" || state.screen === "off-list-tickets") {
    value = state.ticketInput;
    set = (next) => { state.ticketInput = next; };
  } else if (state.screen === "per10") {
    if (state.perOzField === "oz") {
      value = state.perOzOz;
      set = (next) => { state.perOzOz = next; };
    } else {
      value = state.per10;
      set = (next) => { state.per10 = next; };
    }
  } else if (state.screen === "measure" || state.screen === "back-full") {
    value = state.measureInput;
    set = (next) => { state.measureInput = next; };
  } else if (state.screen === "new-container") {
    if (state.weightField === "lb") {
      value = state.newContainerLb;
      set = (next) => { state.newContainerLb = next; };
    } else {
      value = state.newContainerOz;
      set = (next) => { state.newContainerOz = next; };
    }
  } else if (state.screen === "weight") {
    if (state.weightField === "lb") {
      value = state.lb;
      set = (next) => { state.lb = next; };
    } else {
      value = state.oz;
      set = (next) => { state.oz = next; };
    }
  } else if (state.countField === "bags") {
    value = state.bags;
    set = (next) => { state.bags = next; };
  } else if (state.countField === "boxes") {
    value = state.boxes;
    set = (next) => { state.boxes = next; };
  } else if (state.countField === "bagSize") {
    value = state.bagSize;
    set = (next) => { state.bagSize = next; };
  } else if (state.countField === "boxSize") {
    value = state.boxSize;
    set = (next) => { state.boxSize = next; };
  } else {
    value = state.loose;
    set = (next) => { state.loose = next; };
  }
  const mathKey = "+-x/()".includes(key);
  if (key === "del") set(value.slice(0, -1));
  else if (key === ".") {
    if (!allowDot || (!countMath && value.includes("."))) return;
    set((value || "0") + ".");
  } else if (mathKey) {
    if (!countMath || value.length >= 24) return;
    if (key === "-" && (value === "" || value === "0")) set("-");
    else set(value + key);
  } else {
    const limit = countMath ? 24 : 6;
    if (value.length >= limit) return;
    set(!countMath && value === "0" ? key : value + key);
  }
  if (!paintPadScreen()) render(true);
}

function backTarget() {
  if (state.screen === "new-name") return "pick";
  if (state.screen === "new-confirm") return "new-name";
  if (state.screen === "new-tickets") return "new-confirm";
  if (state.screen === "off-list-tickets") return "scan";
  if (state.screen === "per10") return "kind";
  if (state.screen === "container") return "weight";
  if (state.screen === "new-container") return "container";
  if (state.screen === "back-full") return "back-fill";
  if (state.screen === "back-fill") return state.containerPicks.length ? "back-more" : (currentBackOptions().length > 1 ? "back-type" : "kind");
  if (state.screen === "back-type" || state.screen === "back-more") return "kind";
  if (state.screen === "links") return state.screenBeforeSettings || "scan";
  if (state.screen === "group" || state.screen === "group-form") return "scan";
  if (state.screen === "measure") {
    if (state.measure === "front" && state.measureNext === "bin") return "scan";
    return state.measure === "front" ? "front-full" : "bin";
  }
  if (state.screen === "front-full") return "count";
  if (state.screen === "pick" || state.screen === "kind") return "scan";
  if (state.screen === "bin2") return "bin2ask";
  if (state.screen === "bin2ask") return "bin";
  if (state.screen === "count" && state.countInstead && state.editingId == null) return "bin";
  if (state.screen === "bin" && isFrontBin() && state.editingId == null) return "scan";
  if (state.screen === "count" || state.screen === "weight" || state.screen === "bin") {
    return state.editingId != null ? state.returnScreen || "saved" : "kind";
  }
  if (state.screen === "section") return state.section ? "scan" : "store";
  if (state.screen === "settings") return state.screenBeforeSettings || "store";
  return "scan";
}

function goBack() {
  const to = backTarget();
  if (to === "scan") state.editingId = null;
  if ((state.screen === "count" || state.screen === "weight" || state.screen === "bin") && state.editingId != null) {
    state.editingId = null;
  }
  state.screen = to;
  state.dupDraft = null;
  render();
}

function startEdit(id) {
  const entry = state.entries.find((candidate) => candidate.id === id);
  if (!entry) return;
  const catalog = getItems(entry.store);
  state.item = catalog.find((item) => item.name === entry.item) || {
    name: entry.item,
    tickets: entry.tickets,
    fullBin: entry.fullBin,
    perOz: entry.perOz,
    barcode: null,
    offList: true,
  };
  state.editingId = entry.id;
  state.returnScreen = state.screen === "saved" ? "saved" : "scan";
  state.justMatched = false;
  state.dupDraft = null;
  resetEntry();
  if (needsOffListTickets()) {
    state.ticketInput = "";
    state.screen = "off-list-tickets";
    render();
    return;
  }
  if (entry.kind === "count") {
    state.countInstead = entry.frontFull === true || entry.frontFull === false;
    loadPackFields();
    state.loose = entry.loose !== undefined && entry.loose !== null ? String(entry.loose) : String(entry.count ?? "");
    if (packsAllowed()) {
      if (entry.packWord && !isInnerWord(entry.packWord)) state.packWord = packWord(entry.packWord) || entry.packWord;
      if (entry.perBag) state.bagSize = String(entry.perBag);
      if (entry.perBox && !isInnerWord(entry.packWord)) state.boxSize = String(entry.perBox);
      if (isInnerWord(entry.packWord) && entry.perBox && !entry.perBag) state.bagSize = String(entry.perBox);
      if (entry.bags) state.bags = String(entry.bags);
      if (isInnerWord(entry.packWord) && entry.boxes && !entry.bags) state.bags = String(entry.boxes);
      else if (entry.boxes) state.boxes = String(entry.boxes);
    }
    if (state.bags) state.countField = "bags";
    else if (state.boxes) state.countField = "boxes";
    else state.countField = state.bagSize || state.boxSize ? "loose" : "loose";
    state.screen = "count";
  } else if (entry.kind === "weight") {
    if (entry.perOz && !state.item.perOz) state.item = { ...state.item, perOz: entry.perOz };
    state.lb = String(entry.grossLb != null ? entry.grossLb : (entry.lb ?? ""));
    state.oz = String(entry.grossOz != null ? entry.grossOz : (entry.oz ?? ""));
    state.screen = "weight";
  } else {
    state.screen = "bin";
  }
  render();
}

function onClick(event) {
  const button = event.target.closest("[data-action]");
  if (state.menuOpen && !event.target.closest(".menu") && !(button && button.dataset.action === "menu")) {
    state.menuOpen = false;
    if (!button) {
      render();
      return;
    }
  }
  if (!button) return;
  const action = button.dataset.action;
  if (button.disabled) return;
  switch (action) {
    case "menu":
      state.menuOpen = !state.menuOpen;
      render();
      break;
    case "store":
      chooseStore(button.dataset.store);
      break;
    case "section":
      chooseSection(button.dataset.section);
      break;
    case "change-section":
      state.menuOpen = false;
      state.screen = "section";
      render();
      break;
    case "change-store":
      state.menuOpen = false;
      state.section = null;
      state.screen = "store";
      rememberPlace();
      render();
      break;
    case "zoom-side":
      saveZoomSide(button.dataset.value);
      state.menuOpen = true;
      render();
      break;
    case "testing": {
      const flag = button.dataset.flag;
      const current = getTesting();
      setTesting({ [flag]: !current[flag] });
      state.menuOpen = true;
      render();
      break;
    }
    case "reload-sheet":
      reloadFromSheet();
      break;
    case "sheet-settings": {
      const conn = getConnection();
      state.scriptUrl = conn.url;
      state.scriptPin = conn.pin;
      state.connMessage = "";
      state.connBusy = false;
      state.screenBeforeSettings = state.screen === "settings" ? state.screenBeforeSettings : state.screen;
      state.menuOpen = false;
      state.screen = "settings";
      render();
      break;
    }
    case "save-connection":
      saveConnection({ url: state.scriptUrl, pin: state.scriptPin });
      state.connMessage = state.scriptUrl.trim()
        ? "Saved on this phone."
        : "Cleared. This phone is not connected.";
      render();
      break;
    case "test-connection":
      saveAndTest();
      break;
    case "clear-session":
      state.menuOpen = false;
      state.confirmClear = true;
      render();
      break;
    case "confirm-clear":
      clearSession();
      state.entries = [];
      state.lastSaved = null;
      state.banner = null;
      state.confirmClear = false;
      state.screen = "scan";
      render();
      break;
    case "cancel-clear":
      state.confirmClear = false;
      render();
      break;
    case "start-camera":
      state.fromCamera = true;
      state.cameraDismissed = false;
      if (cameraIsOn()) resumeCamera();
      else startCamera();
      break;
    case "stop-camera":
      state.fromCamera = false;
      state.cameraDismissed = true;
      stopCamera();
      break;
    case "retry-catalog":
      retryCatalog();
      break;
    case "lookup":
      submitSearch();
      break;
    case "open-group":
      openGroup(button.dataset.group);
      break;
    case "toggle-groups":
      state.groupsOpen = !state.groupsOpen;
      render(true);
      break;
    case "add-group":
      openGroupForm(null);
      break;
    case "edit-group":
      openGroupForm(groupById(button.dataset.group));
      break;
    case "group-style":
      if (state.groupForm) state.groupForm.style = button.dataset.value === "circles" ? "circles" : "counter";
      render();
      break;
    case "group-store":
      if (state.groupForm) state.groupForm.store = button.dataset.value || "Both";
      render();
      break;
    case "save-group-form":
      submitGroupForm(false);
      break;
    case "ask-delete-group":
      if (state.groupForm) state.groupForm.confirmDelete = true;
      render();
      break;
    case "cancel-delete-group":
      if (state.groupForm) state.groupForm.confirmDelete = false;
      render();
      break;
    case "delete-group":
      submitGroupForm(true);
      break;
    case "group-plus":
      bumpCounter(Number(button.dataset.index), 1);
      break;
    case "group-minus":
      bumpCounter(Number(button.dataset.index), -1);
      break;
    case "group-pick": {
      const index = Number(button.dataset.index);
      const item = groupItems(state.store, currentGroup())[index];
      if (!item) break;
      const previous = groupPick(item.name);
      state.groupPicks = {
        ...state.groupPicks,
        [item.name]: { choice: button.dataset.choice, extra: previous.extra || "" },
      };
      const y = window.scrollY;
      render();
      window.scrollTo(0, y);
      if (button.dataset.choice === "more") {
        document.querySelector(`.group-extra[data-index="${index}"]`)?.focus();
      }
      break;
    }
    case "save-group":
      saveGroup();
      break;
    case "group-add":
      commitGroup("add");
      break;
    case "group-replace":
      commitGroup("replace");
      break;
    case "group-back":
      state.groupConfirm = false;
      render();
      break;
    case "suggest":
      selectKnownItem(suggestions[Number(button.dataset.index)]);
      break;
    case "add-from-search":
      startNewFromSearch();
      break;
    case "add-other":
      startAddFromOther(button.dataset.name);
      break;
    case "back":
      goBack();
      break;
    case "choose":
      chooseItem(button.dataset.name);
      break;
    case "add-new":
      startNewProduct();
      break;
    case "new-name-continue":
      continueNewName();
      break;
    case "new-confirm":
      if (!state.copyFrom) state.ticketInput = "";
      state.screen = "new-tickets";
      render();
      break;
    case "save-new-item":
      saveNewProduct();
      break;
    case "save-off-list-tickets":
      saveOffListTickets();
      break;
    case "kind-count":
      startCount();
      break;
    case "kind-weight":
      if (!state.item || !state.item.perOz) {
        state.per10 = "";
        state.perOzOz = "10";
        state.perOzField = "pieces";
        state.screen = "per10";
      } else {
        state.lb = "";
        state.oz = "";
        state.weightField = "lb";
        state.screen = "weight";
      }
      render();
      break;
    case "kind-container":
      startBackContainers();
      break;
    case "save-per10":
      savePer10();
      break;
    case "kind-bin":
      state.screen = "bin";
      render();
      break;
    case "field":
      if (button.dataset.field === "lb" || button.dataset.field === "oz" || button.dataset.field === "clb" || button.dataset.field === "coz") {
        state.weightField = button.dataset.field === "oz" || button.dataset.field === "coz" ? "oz" : "lb";
      } else if (button.dataset.field === "peroz") state.perOzField = "oz";
      else if (button.dataset.field === "per10") state.perOzField = "pieces";
      else state.countField = button.dataset.field;
      if (!paintPadScreen()) render(true);
      break;
    case "pad":
      padPress(button.dataset.key);
      break;
    case "edit-packs":
      if (!packsAllowed()) break;
      if (state.editPacks) {
        commitPackSizes();
        state.editPacks = false;
        if (!enteredBagSize() && !enteredBoxSize()) state.countField = "loose";
        else if (state.countField === "bagSize" || state.countField === "boxSize") {
          state.countField = enteredBagSize() ? "bags" : "boxes";
        }
      } else {
        state.editPacks = true;
        if (!enteredBagSize()) state.countField = "bagSize";
        else if (!enteredBoxSize()) state.countField = "boxSize";
      }
      render(true);
      break;
    case "save-count":
      saveCountScreen();
      break;
    case "count-instead":
      state.countInstead = true;
      state.binStep = "";
      startCount();
      break;
    case "front-yes":
      saveDraft(countPayload(state.gross, { frontFull: true, gross: state.gross }));
      break;
    case "front-no":
      if (recordedCount(state.item && state.item.frontCount) == null) {
        askFrontCount("adjust");
      } else {
        saveFrontAdjusted(frontNet(state.gross, state.item.frontCount), state.item.frontCount);
      }
      break;
    case "save-measure":
      saveMeasureScreen();
      break;
    case "save-weight":
      openContainers();
      break;
    case "pick-container":
      state.containerPick = button.dataset.name || "";
      render();
      break;
    case "new-container":
      state.newContainerName = "";
      state.newContainerLb = "";
      state.newContainerOz = "";
      state.weightField = "lb";
      state.screen = "new-container";
      render();
      break;
    case "save-new-container":
      saveNewContainer();
      break;
    case "save-container-choice":
      saveContainerChoice();
      break;
    case "back-type":
      state.backName = button.dataset.name || "";
      state.screen = "back-fill";
      render();
      break;
    case "back-q":
      chooseBackQuarter(Number(button.dataset.q));
      break;
    case "save-back-full":
      saveBackFullCount();
      break;
    case "back-another":
      state.screen = currentBackOptions().length > 1 ? "back-type" : "back-fill";
      render();
      break;
    case "back-done":
      doneBack();
      break;
    case "recent-links":
      state.menuOpen = false;
      state.screen = "links";
      render();
      break;
    case "undo-link":
      undoLink(button.dataset.id);
      break;
    case "bin":
      chooseQuarter(Number(button.dataset.q));
      break;
    case "bin-yes":
      state.binStep = "second";
      state.screen = "bin2";
      render();
      break;
    case "bin-no":
      saveDraft({ kind: "bin", q1: state.q1 });
      break;
    case "scan-next":
      state.item = null;
      state.editingId = null;
      state.screen = "scan";
      render();
      break;
    case "undo":
      if (state.lastSaved == null) break;
      removeCount(state.lastSaved);
      state.entries = getCounts();
      state.lastSaved = null;
      state.banner = "removed";
      render();
      break;
    case "edit":
      startEdit(Number(button.dataset.id));
      break;
    case "remove":
      askRemove(Number(button.dataset.id));
      break;
    case "confirm-remove":
      if (state.confirmRemove == null) break;
      finishRemove(state.confirmRemove);
      break;
    case "cancel-remove":
      cancelRemove();
      break;
    case "dup-add":
      commit({ ...state.dupDraft, section: dupSectionNow() }, []);
      break;
    case "dup-replace":
      commit({ ...state.dupDraft, section: dupSectionNow() }, countsIn(dupSectionNow()).map((entry) => entry.id));
      break;
    case "dup-section":
      saveInSection(button.dataset.section);
      break;
    case "dup-cancel":
      state.dupDraft = null;
      state.dupSection = null;
      resetEntry();
      state.item = null;
      state.editingId = null;
      state.screen = "scan";
      render();
      break;
    default:
      break;
  }
}

function onInput(event) {
  if (event.target.classList && event.target.classList.contains("group-extra")) {
    const item = groupItems(state.store, currentGroup())[Number(event.target.dataset.index)];
    if (!item) return;
    const previous = groupPick(item.name);
    state.groupPicks = {
      ...state.groupPicks,
      [item.name]: { choice: previous.choice || "more", extra: event.target.value },
    };
    const live = document.getElementById("groupLive" + event.target.dataset.index);
    if (live) live.textContent = exprLive(event.target.value);
    const save = document.querySelector('[data-action="save-group"]');
    if (save) save.disabled = !groupCanSave();
    return;
  }
  if (event.target.id === "countExpr") {
    state.loose = event.target.value;
    if (!paintPadScreen()) {
      const fig = document.getElementById("exprFigure");
      const live = document.getElementById("exprLive");
      if (fig) fig.textContent = state.loose || "0";
      if (live) live.textContent = exprLive(state.loose);
    }
    return;
  }
  if (event.target.id === "containerName") {
    state.newContainerName = event.target.value;
    const save = document.querySelector('[data-action="save-new-container"]');
    if (save) save.disabled = !state.newContainerName.trim() || (state.newContainerLb === "" && state.newContainerOz === "");
    return;
  }
  if (state.groupForm && event.target.id === "groupLabel") {
    state.groupForm.label = event.target.value;
    refreshGroupPreview();
    return;
  }
  if (state.groupForm && event.target.id === "groupMatch") {
    state.groupForm.keywords = event.target.value;
    refreshGroupPreview();
    return;
  }
  if (state.groupForm && event.target.id === "groupExclude") {
    state.groupForm.excludeWords = event.target.value;
    refreshGroupPreview();
    return;
  }
  if (state.groupForm && event.target.id === "groupAlso") {
    state.groupForm.names = event.target.value;
    refreshGroupPreview();
    return;
  }
  if (event.target.id === "typed") {
    state.typed = event.target.value;
    paintSuggestions();
    return;
  }
  if (event.target.id === "newName") {
    state.newName = event.target.value;
    if (state.nameError) {
      state.nameError = "";
      document.getElementById("nameWarn")?.remove();
    }
    const next = document.querySelector('[data-action="new-name-continue"]');
    if (next) next.disabled = !state.newName.trim();
    return;
  }
  if (event.target.id === "scriptUrl") {
    state.scriptUrl = event.target.value;
    return;
  }
  if (event.target.id === "scriptPin") {
    state.scriptPin = event.target.value;
    return;
  }
  if (event.target.id === "search") {
    state.search = event.target.value;
    const list = document.getElementById("pickList");
    if (!list) return;
    const items = filteredItems();
    list.innerHTML = pickButtons(items) + pickEmpty(items);
    if (state.search.trim() && !items.length) loadOtherCatalog();
  }
}

function onKey(event) {
  if (event.key === "Escape" && state.confirmRemove != null) {
    event.preventDefault();
    cancelRemove();
    return;
  }
  if (event.key === "Enter" && event.target.id === "typed") {
    event.preventDefault();
    submitSearch();
    return;
  }
  if (event.key === "Enter" && event.target.id === "newName") {
    event.preventDefault();
    continueNewName();
    return;
  }
  if (event.target.matches("input, textarea")) return;
  if (state.screen !== "count" && state.screen !== "weight" && state.screen !== "new-tickets" && state.screen !== "off-list-tickets" && state.screen !== "per10" && state.screen !== "measure") return;
  if (/^\d$/.test(event.key) || event.key === "Backspace" || event.key === ".") {
    event.preventDefault();
    padPress(event.key === "Backspace" ? "del" : event.key);
  }
}

async function saveAndTest() {
  saveConnection({ url: state.scriptUrl, pin: state.scriptPin });
  state.connBusy = true;
  state.connMessage = "Checking…";
  render();
  const result = await testConnection();
  state.connBusy = false;
  state.connMessage = result.message;
  if (state.screen === "settings") render();
}

function syncLiveLists() {
  const slot = document.getElementById("statusNotes");
  if (slot) slot.innerHTML = notesHtml();
  paintSuggestions();
  const list = document.getElementById("pickList");
  if (list) {
    const items = filteredItems();
    list.innerHTML = pickButtons(items) + pickEmpty(items);
  }
  if (state.entries.length) refreshSessionDom();
}

function showCatalog(result, before) {
  if (!result || !result.ok || !state.store) return;
  const after = catalogInfo(state.store);
  const sameSheet = before.source === "sheet" && after.source === "sheet" && before.tab === after.tab
    && getItems(state.store).length === before.count;
  if (sameSheet || cameraIsOn()) syncLiveLists();
  else render();
}

function reloadFromSheet() {
  state.menuOpen = false;
  if (!state.store) return;
  if (!sheetEnabled()) {
    state.reloadNote = "Google Sheet isn't connected yet.";
    render();
    return;
  }
  state.reloadNote = "Loading the sheet…";
  render();
  refreshStore(state.store).then((result) => {
    state.reloadNote = result && result.ok
      ? "Updated from the sheet."
      : (result && result.message) || "Couldn't reach the sheet.";
    if (cameraIsOn()) syncLiveLists();
    else render();
  });
}

function retryCatalog() {
  if (!state.store || !sheetEnabled()) return;
  if (!catalogNeedsRefresh(state.store) && !getSheetStatus().error) return;
  const before = { ...catalogInfo(state.store), count: getItems(state.store).length };
  refreshStore(state.store).then((result) => showCatalog(result, before));
}

function watchCatalog() {
  onSheetRecovered(() => retryCatalog());
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      if (cameraIsOn()) stopCamera();
      return;
    }
    retryCatalog();
    if (state.screen === "scan" && state.fromCamera && !state.cameraDismissed && !cameraIsOn()) {
      startCamera();
    }
  });
  window.addEventListener("focus", () => retryCatalog());
  setInterval(retryCatalog, 3 * 60 * 1000);
}

function boot() {
  const prefs = getPrefs();
  state.entries = getCounts();
  if (prefs.store) {
    state.store = prefs.store;
    state.section = prefs.section;
    state.screen = prefs.section ? "scan" : "section";
  }
  setOnCode((text, format) => {
    state.fromCamera = true;
    state.cameraDismissed = false;
    handleCode(text, format);
  });
  watchCatalog();
  document.addEventListener("click", onClick);
  document.addEventListener("input", onInput);
  document.addEventListener("keydown", onKey);
  render();
  // Opening the app always loads the sheet. The 5-minute check is only for
  // the background retry below.
  if (state.store) {
    refreshStore(state.store).then(() => {
      if (state.screen === "settings" || cameraIsOn()) return;
      render();
    });
  }
}

boot();
