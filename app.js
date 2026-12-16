const STORAGE_KEY = "things_to_buy_v1";
const SYNC_STORAGE_KEY = "things_to_buy_sync_v1";
const SORT_STORAGE_KEY = "things_to_buy_sort_v1";
const AI_STORAGE_KEY = "things_to_buy_ai_v1";
const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash";
const SYNC_FILENAME = "things-to-buy-data.json";
const SYNC_DESCRIPTION = "Things to Buy App — Private Sync Data";
const TOMBSTONE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const SORT_MODES = ["oldest", "alerts", "name", "newest"];
const SORT_LABELS = { oldest: "Oldest", alerts: "Alerts", name: "A–Z", newest: "Newest" };

const CATEGORY_COLORS = {
  blue: "--cat-blue",
  teal: "--cat-teal",
  green: "--cat-green",
  orange: "--cat-orange",
  pink: "--cat-pink",
  purple: "--cat-purple",
  indigo: "--cat-indigo",
  red: "--cat-red"
};

const COLOR_KEYS = Object.keys(CATEGORY_COLORS);

const DEFAULT_CATEGORIES = [
  { id: "general", name: "General", color: "blue" }
];

const DEFAULT_CHANGE_CATEGORIES = [
  { id: "to-change", name: "To Change", color: "teal" }
];

function todayISO() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function shiftTodayISO(deltaDays) {
  const dt = new Date();
  dt.setDate(dt.getDate() + deltaDays);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, "0");
  const d = String(dt.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function nowISO() {
  return new Date().toISOString();
}

function makeId(prefix) {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

function pruneTombstones(map, referenceMs = Date.now()) {
  const out = {};
  if (!map || typeof map !== "object") return out;
  Object.keys(map).forEach((key) => {
    const ts = map[key];
    if (typeof ts !== "string") return;
    const ms = Date.parse(ts);
    if (!Number.isNaN(ms) && referenceMs - ms <= TOMBSTONE_TTL_MS) {
      out[key] = ts;
    }
  });
  return out;
}

function normalizeCategoryArray(rawList, fallbackList, updatedAt, fallbackTs) {
  const source = Array.isArray(rawList) && rawList.length ? rawList : fallbackList;
  return source
    .filter((c) => c && typeof c.id === "string" && typeof c.name === "string")
    .map((c) => ({
      id: c.id,
      name: c.name,
      color: CATEGORY_COLORS[c.color] ? c.color : "blue",
      updatedAt: typeof c.updatedAt === "string" ? c.updatedAt : (updatedAt || fallbackTs)
    }));
}

function parseAlertDays(val) {
  if (val === null || val === undefined || val === "") return null;
  const num = Math.floor(Number(val));
  return Number.isFinite(num) && num > 0 ? num : null;
}

function normalizePayload(raw, fallbackTime) {
  const defaultTs = fallbackTime || nowISO();
  const categoriesUpdatedAt = typeof raw?.categoriesUpdatedAt === "string" ? raw.categoriesUpdatedAt : (raw?.updatedAt || null);
  const changeCategoriesUpdatedAt =
    typeof raw?.changeCategoriesUpdatedAt === "string" ? raw.changeCategoriesUpdatedAt : null;
  const updatedAt = typeof raw?.updatedAt === "string" ? raw.updatedAt : null;

  const categories = Array.isArray(raw?.categories)
    ? normalizeCategoryArray(raw.categories, [], categoriesUpdatedAt, defaultTs)
    : [];

  const hasExplicitChangeCats = Array.isArray(raw?.changeCategories) && raw.changeCategories.length > 0;
  const changeCategories = hasExplicitChangeCats
    ? normalizeCategoryArray(raw.changeCategories, DEFAULT_CHANGE_CATEGORIES, changeCategoriesUpdatedAt, defaultTs)
    : DEFAULT_CHANGE_CATEGORIES.map((c) => ({ ...c, updatedAt: changeCategoriesUpdatedAt || null }));

  const validBuyCatIds = new Set(categories.map((c) => c.id));
  const fallbackBuyCatId = categories[0]?.id || DEFAULT_CATEGORIES[0].id;
  const validChangeCatIds = new Set(changeCategories.map((c) => c.id));
  const fallbackChangeCatId = changeCategories[0]?.id || DEFAULT_CHANGE_CATEGORIES[0].id;

  const items = Array.isArray(raw?.items)
    ? raw.items
        .filter((i) => i && typeof i.id === "string" && typeof i.name === "string" && !i.id.startsWith("sample-"))
        .map((i) => {
          const kind = i.kind === "change" ? "change" : "buy";
          const validIds = kind === "change" ? validChangeCatIds : validBuyCatIds;
          const fallbackId = kind === "change" ? fallbackChangeCatId : fallbackBuyCatId;
          const needsAction = typeof i.needsAction === "boolean" ? i.needsAction : Boolean(i.needsBuying);
          return {
            id: i.id,
            kind,
            name: i.name,
            categoryId: validIds.has(i.categoryId) ? i.categoryId : fallbackId,
            isRecurring: Boolean(i.isRecurring),
            needsAction,
            alertDays: parseAlertDays(i.alertDays),
            manualAlert: Boolean(i.manualAlert),
            note: typeof i.note === "string" ? i.note : "",
            updatedAt: typeof i.updatedAt === "string" ? i.updatedAt : (updatedAt || defaultTs),
            history: Array.isArray(i.history)
              ? i.history
                  .filter((h) => h && typeof h.date === "string")
                  .map((h) => ({
                    id: typeof h.id === "string" ? h.id : makeId("h"),
                    date: h.date,
                    note: typeof h.note === "string" ? h.note : ""
                  }))
                  .sort((a, b) => b.date.localeCompare(a.date))
              : []
          };
        })
    : [];

  return {
    version: 2,
    updatedAt,
    categoriesUpdatedAt,
    changeCategoriesUpdatedAt,
    categories,
    changeCategories,
    items,
    deletedItemIds: pruneTombstones(raw?.deletedItemIds),
    deletedCategoryIds: pruneTombstones(raw?.deletedCategoryIds),
    deletedChangeCategoryIds: pruneTombstones(raw?.deletedChangeCategoryIds),
    deletedHistoryIds: pruneTombstones(raw?.deletedHistoryIds)
  };
}

function loadPersistedData() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.categories) || !Array.isArray(parsed.items)) {
      return null;
    }
    const migrationTs = nowISO();
    const normalized = normalizePayload(parsed, migrationTs);
    if (!normalized.categories.length) return null;
    if (!normalized.updatedAt) normalized.updatedAt = migrationTs;
    if (!normalized.categoriesUpdatedAt) normalized.categoriesUpdatedAt = migrationTs;
    return normalized;
  } catch {
    return null;
  }
}

function loadSyncConfig() {
  try {
    const raw = localStorage.getItem(SYNC_STORAGE_KEY);
    if (!raw) return { token: "", gistId: "", lastSyncedAt: null, dirty: false };
    const parsed = JSON.parse(raw);
    return {
      token: typeof parsed.token === "string" ? parsed.token : "",
      gistId: typeof parsed.gistId === "string" ? parsed.gistId : "",
      lastSyncedAt: typeof parsed.lastSyncedAt === "string" ? parsed.lastSyncedAt : null,
      dirty: Boolean(parsed.dirty)
    };
  } catch {
    return { token: "", gistId: "", lastSyncedAt: null, dirty: false };
  }
}

function loadSortMode() {
  try {
    const val = localStorage.getItem(SORT_STORAGE_KEY);
    return SORT_MODES.includes(val) ? val : "oldest";
  } catch {
    return "oldest";
  }
}

function saveSortMode() {
  try {
    localStorage.setItem(SORT_STORAGE_KEY, state.sortBy);
  } catch {
    // Ignore storage errors
  }
}

function loadAiConfig() {
  try {
    const raw = localStorage.getItem(AI_STORAGE_KEY);
    if (!raw) return { apiKey: "", model: DEFAULT_GEMINI_MODEL };
    const parsed = JSON.parse(raw);
    return {
      apiKey: typeof parsed.apiKey === "string" ? parsed.apiKey : "",
      model: typeof parsed.model === "string" && parsed.model.trim() ? parsed.model.trim() : DEFAULT_GEMINI_MODEL
    };
  } catch {
    return { apiKey: "", model: DEFAULT_GEMINI_MODEL };
  }
}

function saveAiConfig() {
  try {
    localStorage.setItem(
      AI_STORAGE_KEY,
      JSON.stringify({
        apiKey: state.ai.apiKey,
        model: state.ai.model
      })
    );
  } catch {
    // Ignore storage errors
  }
}

const persisted = loadPersistedData();
const persistedSync = loadSyncConfig();
const persistedAi = loadAiConfig();

const state = {
  tab: "to-buy",
  category: "all",
  sortBy: loadSortMode(),
  allItemsKind: "buy",
  historyKind: "all",
  addKind: "buy",
  addRecurring: false,
  manageKind: "buy",
  searchOpen: false,
  searchQuery: "",
  categories: persisted ? persisted.categories : structuredClone(DEFAULT_CATEGORIES),
  changeCategories: persisted ? persisted.changeCategories : structuredClone(DEFAULT_CHANGE_CATEGORIES),
  items: persisted ? persisted.items : [],
  updatedAt: persisted ? persisted.updatedAt : null,
  categoriesUpdatedAt: persisted ? persisted.categoriesUpdatedAt : null,
  changeCategoriesUpdatedAt: persisted ? persisted.changeCategoriesUpdatedAt : null,
  deletedItemIds: persisted ? persisted.deletedItemIds : {},
  deletedCategoryIds: persisted ? persisted.deletedCategoryIds : {},
  deletedChangeCategoryIds: persisted ? persisted.deletedChangeCategoryIds : {},
  deletedHistoryIds: persisted ? persisted.deletedHistoryIds : {},
  collapsed: { "to-buy": {}, "to-change": {}, "all-buy": {}, "all-change": {} },
  selectedItemId: null,
  detailEditing: false,
  detailEditRecurring: false,
  detailConfirmDelete: false,
  actionItemId: null,
  editingCategoryId: null,
  editingCategoryColor: "blue",
  deletingCategoryId: null,
  newCategoryColor: "blue",
  inlineCategoryColor: "blue",
  multiSelectMode: false,
  selectedBatchIds: [],
  batchSheetSource: "ai",
  batchDraft: null,
  undoSnapshot: null,
  undoTimer: null,
  ai: {
    apiKey: persistedAi.apiKey,
    model: persistedAi.model || DEFAULT_GEMINI_MODEL,
    inFlight: false
  },
  sync: {
    token: persistedSync.token,
    gistId: persistedSync.gistId,
    lastSyncedAt: persistedSync.lastSyncedAt,
    dirty: persistedSync.dirty,
    status: persistedSync.token ? (typeof navigator !== "undefined" && !navigator.onLine ? "offline" : "idle") : "unconfigured",
    error: "",
    inFlight: false,
    rerunRequested: false,
    lastAttemptAt: 0,
    pushTimer: null
  }
};

function saveSyncConfig() {
  try {
    localStorage.setItem(
      SYNC_STORAGE_KEY,
      JSON.stringify({
        token: state.sync.token,
        gistId: state.sync.gistId,
        lastSyncedAt: state.sync.lastSyncedAt,
        dirty: state.sync.dirty
      })
    );
  } catch {
    // Ignore storage quota errors
  }
}

function buildDataPayload() {
  return {
    version: 2,
    updatedAt: state.updatedAt || nowISO(),
    categoriesUpdatedAt: state.categoriesUpdatedAt || state.updatedAt || nowISO(),
    changeCategoriesUpdatedAt: state.changeCategoriesUpdatedAt || null,
    categories: state.categories,
    changeCategories: state.changeCategories,
    items: state.items.map((item) => ({
      ...item,
      needsBuying: item.needsAction
    })),
    deletedItemIds: pruneTombstones(state.deletedItemIds),
    deletedCategoryIds: pruneTombstones(state.deletedCategoryIds),
    deletedChangeCategoryIds: pruneTombstones(state.deletedChangeCategoryIds),
    deletedHistoryIds: pruneTombstones(state.deletedHistoryIds)
  };
}

function writeLocalDataOnly() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(buildDataPayload()));
  } catch {
    // Ignore storage quota errors silently
  }
}

function saveData({
  markBuyCategoriesChanged = false,
  markChangeCategoriesChanged = false,
  skipSync = false
} = {}) {
  const ts = nowISO();
  state.updatedAt = ts;
  if (markBuyCategoriesChanged || !state.categoriesUpdatedAt) {
    state.categoriesUpdatedAt = ts;
  }
  if (markChangeCategoriesChanged) {
    state.changeCategoriesUpdatedAt = ts;
  }
  writeLocalDataOnly();

  if (!skipSync && state.sync.token) {
    state.sync.dirty = true;
    saveSyncConfig();
    schedulePush();
  }
}

const RECURRING_SVG = `
  <svg class="recurring-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-label="Recurring">
    <title>Recurring</title>
    <path d="M17 2l4 4-4 4" stroke-linecap="round" stroke-linejoin="round"></path>
    <path d="M3 11v-1a4 4 0 0 1 4-4h14" stroke-linecap="round" stroke-linejoin="round"></path>
    <path d="M7 22l-4-4 4-4" stroke-linecap="round" stroke-linejoin="round"></path>
    <path d="M21 13v1a4 4 0 0 1-4 4H3" stroke-linecap="round" stroke-linejoin="round"></path>
  </svg>
`;

const COMPLETED_SVG = `
  <svg class="purchased-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-label="Done">
    <title>Done</title>
    <path d="M5 13l4 4L19 7" stroke-linecap="round" stroke-linejoin="round"></path>
  </svg>
`;

const CHEVRON_SVG = (collapsed) => `
  <svg class="chevron ${collapsed ? "collapsed" : ""}" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true">
    <path d="M6 9l6 6 6-6" stroke-linecap="round" stroke-linejoin="round"></path>
  </svg>
`;

function escapeHTML(str) {
  return String(str).replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[ch]));
}

function activeFilterKind() {
  if (state.tab === "to-buy") return "buy";
  if (state.tab === "to-change") return "change";
  if (state.tab === "all-items") return state.allItemsKind;
  return state.historyKind;
}

function currentListKind() {
  return activeFilterKind() === "change" ? "change" : "buy";
}

function categoriesFor(kind) {
  return kind === "change" ? state.changeCategories : state.categories;
}

function setCategoriesFor(kind, nextList) {
  if (kind === "change") {
    state.changeCategories = nextList;
  } else {
    state.categories = nextList;
  }
}

function deletedCategoryMapFor(kind) {
  return kind === "change" ? state.deletedChangeCategoryIds : state.deletedCategoryIds;
}

function getCategory(kind, id) {
  const list = categoriesFor(kind);
  return list.find((c) => c.id === id) || list[0];
}

function categoryName(kind, id) {
  const cat = getCategory(kind, id);
  return cat ? cat.name : "Uncategorized";
}

function categoryRgbVar(kind, id) {
  const cat = getCategory(kind, id);
  const key = cat && CATEGORY_COLORS[cat.color] ? cat.color : "blue";
  return `var(${CATEGORY_COLORS[key]})`;
}

function actionVerb(kind) {
  return kind === "change" ? "Changed" : "Bought";
}

function neverVerb(kind) {
  return kind === "change" ? "Never changed" : "Never bought";
}

function parseISO(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function diffDays(fromISO, toISO) {
  return Math.round((parseISO(toISO) - parseISO(fromISO)) / 86400000);
}

function formatDate(iso) {
  if (!iso) return "Never";
  const dt = parseISO(iso);
  const thisYear = new Date().getFullYear();
  return dt.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: dt.getUTCFullYear() !== thisYear ? "numeric" : undefined,
    timeZone: "UTC"
  });
}

function formatHeaderToday() {
  return new Date().toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric"
  });
}

function relativeDateLabel(iso) {
  const diff = diffDays(iso, todayISO());
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  if (diff > 1) return `${diff}d ago`;
  return `In ${Math.abs(diff)}d`;
}

function addMonthsClamped(iso, months) {
  const [y, m, d] = iso.split("-").map(Number);
  const targetMonthIndex = y * 12 + (m - 1) + months;
  const targetY = Math.floor(targetMonthIndex / 12);
  const targetM = (targetMonthIndex % 12) + 1;
  const daysInTargetMonth = new Date(Date.UTC(targetY, targetM, 0)).getUTCDate();
  const clampedD = Math.min(d, daysInTargetMonth);
  return `${String(targetY).padStart(4, "0")}-${String(targetM).padStart(2, "0")}-${String(clampedD).padStart(2, "0")}`;
}

function formatElapsedSince(iso, referenceISO = todayISO()) {
  if (!iso) return "Never";
  const totalDays = diffDays(iso, referenceISO);
  if (totalDays === 0) return "Today";
  if (totalDays < 0) return `In ${Math.abs(totalDays)}d`;

  const [y1, m1] = iso.split("-").map(Number);
  const [y2, m2] = referenceISO.split("-").map(Number);
  let totalMonths = (y2 - y1) * 12 + (m2 - m1);
  let anchor = addMonthsClamped(iso, totalMonths);
  if (anchor > referenceISO) {
    totalMonths -= 1;
    anchor = addMonthsClamped(iso, totalMonths);
  }

  const remDays = diffDays(anchor, referenceISO);
  const years = Math.floor(totalMonths / 12);
  const months = totalMonths % 12;

  const parts = [];
  if (years > 0) parts.push(`${years}y`);
  if (months > 0) parts.push(`${months}m`);
  if (remDays > 0) parts.push(`${remDays}d`);
  return parts.join(" ");
}

function lastActionDate(item) {
  return item.history.length ? item.history[0].date : null;
}

function isItemOverdue(item, referenceISO = todayISO()) {
  if (!item || !item.alertDays || item.alertDays <= 0) return false;
  const last = lastActionDate(item);
  if (!last) return false;
  return diffDays(last, referenceISO) >= item.alertDays;
}

function isItemAlerted(item, referenceISO = todayISO()) {
  return Boolean(item && (item.manualAlert || isItemOverdue(item, referenceISO)));
}

function overdueDaysCount(item, referenceISO = todayISO()) {
  if (!isItemOverdue(item, referenceISO)) return -Infinity;
  return diffDays(lastActionDate(item), referenceISO) - item.alertDays;
}

function overdueSvg(alertDays) {
  return `
    <svg class="overdue-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-label="Overdue">
      <title>Alert: ${alertDays}d+ since last log</title>
      <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" stroke-linejoin="round"></path>
      <path d="M12 9v4" stroke-linecap="round"></path>
      <circle cx="12" cy="17" r="1" fill="currentColor" stroke="none"></circle>
    </svg>
  `;
}

function alertSvg(item) {
  const overdue = isItemOverdue(item);
  let title = "Urgent alert (manual)";
  if (item.manualAlert && overdue) {
    title = `Urgent alert · Overdue (${item.alertDays}d+)`;
  } else if (overdue) {
    title = item.alertDays ? `Alert: ${item.alertDays}d+ since last log` : "Overdue";
  }
  return `
    <svg class="overdue-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-label="${escapeHTML(title)}">
      <title>${escapeHTML(title)}</title>
      <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" stroke-linejoin="round"></path>
      <path d="M12 9v4" stroke-linecap="round"></path>
      <circle cx="12" cy="17" r="1" fill="currentColor" stroke="none"></circle>
    </svg>
  `;
}

function compareByOldestLastAction(a, b) {
  const aLast = lastActionDate(a);
  const bLast = lastActionDate(b);
  if (!aLast && bLast) return -1;
  if (aLast && !bLast) return 1;
  if (aLast && bLast && aLast !== bLast) return aLast.localeCompare(bLast);
  return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
}

function compareItems(a, b) {
  if (state.sortBy === "alerts") {
    const aAlert = isItemAlerted(a);
    const bAlert = isItemAlerted(b);
    if (aAlert && !bAlert) return -1;
    if (!aAlert && bAlert) return 1;
    if (aAlert && bAlert) {
      const manualDiff = (b.manualAlert ? 1 : 0) - (a.manualAlert ? 1 : 0);
      if (manualDiff !== 0) return manualDiff;
      const aOver = isItemOverdue(a);
      const bOver = isItemOverdue(b);
      if (aOver && !bOver) return -1;
      if (!aOver && bOver) return 1;
      if (aOver && bOver) {
        const diff = overdueDaysCount(b) - overdueDaysCount(a);
        if (diff !== 0) return diff;
      }
    }
    return compareByOldestLastAction(a, b);
  }
  if (state.sortBy === "name") {
    return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
  }
  if (state.sortBy === "newest") {
    const aLast = lastActionDate(a);
    const bLast = lastActionDate(b);
    if (aLast && !bLast) return -1;
    if (!aLast && bLast) return 1;
    if (aLast && bLast && aLast !== bLast) return bLast.localeCompare(aLast);
    return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
  }
  return compareByOldestLastAction(a, b);
}

function matchesSearch(item, extraNote) {
  const q = state.searchQuery.trim().toLowerCase();
  if (!q) return true;
  const hay = `${item.name} ${categoryName(item.kind, item.categoryId)} ${item.note || ""} ${extraNote || ""}`.toLowerCase();
  return hay.includes(q);
}

function renderSwatches(selectedColor, actionName) {
  return COLOR_KEYS.map((key) => {
    const selected = key === selectedColor;
    const rgb = `var(${CATEGORY_COLORS[key]})`;
    return `
      <button
        type="button"
        data-swatch-action="${actionName}"
        data-color="${key}"
        aria-label="Color ${key}"
        style="--cat-rgb: ${rgb};"
        class="swatch-btn ${selected ? "selected" : ""}"
      ></button>
    `;
  }).join("");
}

function populateCategorySelect(selectId, kind, selectedId) {
  const select = document.getElementById(selectId);
  if (!select) return;
  const list = categoriesFor(kind);
  const current = selectedId || select.value;
  select.innerHTML = list
    .map((cat) => `<option value="${escapeHTML(cat.id)}">${escapeHTML(cat.name)}</option>`)
    .join("");
  if (list.some((c) => c.id === current)) {
    select.value = current;
  } else if (list.length) {
    select.value = list[0].id;
  }
}

function renderSyncUI() {
  const pill = document.getElementById("sync-status-btn");
  const text = document.getElementById("sync-status-text");
  if (!pill || !text) return;

  pill.classList.remove("is-synced", "is-syncing", "is-error");

  const s = state.sync;
  if (!s.token) {
    text.textContent = "Sync";
  } else if (s.inFlight || s.status === "syncing") {
    pill.classList.add("is-syncing");
    text.textContent = "Syncing…";
  } else if (typeof navigator !== "undefined" && !navigator.onLine) {
    text.textContent = s.dirty ? "Offline · Pending" : "Offline";
  } else if (s.status === "error") {
    pill.classList.add("is-error");
    text.textContent = "Sync Error";
  } else if (s.dirty) {
    pill.classList.add("is-syncing");
    text.textContent = "Pending…";
  } else if (s.lastSyncedAt) {
    pill.classList.add("is-synced");
    text.textContent = "Synced";
  } else {
    text.textContent = "Sync";
  }

  const sheet = document.getElementById("sync-sheet");
  if (sheet && !sheet.classList.contains("hidden")) {
    renderSyncSheetDetails();
  }
}

function renderHeaderAndTabs() {
  const buyCount = state.items.filter((i) => i.kind === "buy" && i.needsAction).length;
  const changeCount = state.items.filter((i) => i.kind === "change" && i.needsAction).length;

  const buyBadge = document.getElementById("to-buy-badge");
  buyBadge.textContent = buyCount;
  buyBadge.classList.toggle("hidden", buyCount === 0);

  const changeBadge = document.getElementById("to-change-badge");
  changeBadge.textContent = changeCount;
  changeBadge.classList.toggle("hidden", changeCount === 0);

  const titleEl = document.getElementById("screen-title");
  const subEl = document.getElementById("screen-subtitle");

  if (state.tab === "to-buy") {
    titleEl.textContent = "To Buy";
    subEl.textContent = `${formatHeaderToday()} · ${buyCount} ${buyCount === 1 ? "item" : "items"}`;
  } else if (state.tab === "to-change") {
    titleEl.textContent = "To Change";
    subEl.textContent = `${formatHeaderToday()} · ${changeCount} ${changeCount === 1 ? "item" : "items"}`;
  } else if (state.tab === "all-items") {
    const kind = state.allItemsKind;
    const count = state.items.filter((i) => i.kind === kind).length;
    const catCount = categoriesFor(kind).length;
    titleEl.textContent = "All Items";
    subEl.textContent = `${count} ${kind === "change" ? "To Change" : "To Buy"} · ${catCount} ${catCount === 1 ? "category" : "categories"}`;
  } else {
    const totalEvents = state.items.reduce((sum, i) => sum + i.history.length, 0);
    titleEl.textContent = "History";
    subEl.textContent = `${totalEvents} logged ${totalEvents === 1 ? "event" : "events"}`;
  }

  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.tab === state.tab);
  });

  const sortBtn = document.getElementById("sort-btn");
  const sortLabel = document.getElementById("sort-label");
  if (sortBtn && sortLabel) {
    sortBtn.classList.toggle("hidden", state.tab === "history");
    sortBtn.classList.toggle("is-custom", state.sortBy !== "oldest");
    sortLabel.textContent = SORT_LABELS[state.sortBy] || "Oldest";
  }

  const batchBtn = document.getElementById("open-batch-btn");
  if (batchBtn) {
    batchBtn.classList.toggle("hidden", state.tab === "history");
    batchBtn.classList.toggle("active", state.multiSelectMode);
  }

  const multiBar = document.getElementById("multi-select-bar");
  const showMultiBar = state.multiSelectMode && (state.tab === "to-buy" || state.tab === "to-change");
  if (multiBar) {
    multiBar.classList.toggle("hidden", !showMultiBar);
    if (showMultiBar) {
      const selCount = state.selectedBatchIds.length;
      const selectedItems = state.selectedBatchIds
        .map((id) => state.items.find((i) => i.id === id))
        .filter(Boolean);
      const allFlagged = selectedItems.length > 0 && selectedItems.every((i) => Boolean(i.manualAlert));

      document.getElementById("multi-select-count").textContent = `${selCount} sel.`;
      const alertBtn = document.getElementById("multi-select-alert-btn");
      const alertLabel = document.getElementById("multi-select-alert-label");
      if (alertBtn && alertLabel) {
        alertBtn.disabled = selCount === 0;
        alertLabel.textContent = allFlagged ? "Clear" : "Alert";
      }

      const confirmBtn = document.getElementById("multi-select-confirm-btn");
      confirmBtn.disabled = selCount === 0;
      confirmBtn.textContent = `Log ${selCount ? selCount + " " : ""}${state.tab === "to-change" ? "Changed" : "Bought"}`;
    }
  }

  renderSyncUI();
}

function renderCategoryBar() {
  const bar = document.getElementById("category-bar");
  const kind = activeFilterKind();

  if (state.tab === "history" && kind === "all") {
    bar.classList.add("hidden");
    return;
  }
  bar.classList.remove("hidden");

  const list = categoriesFor(kind);
  const isActiveTab = state.tab === "to-buy" || state.tab === "to-change";
  const allCount = state.items.filter(
    (i) => i.kind === kind && (isActiveTab ? i.needsAction : true)
  ).length;

  const pills = [
    `<button type="button" data-cat-filter="all" class="cat-pill ${state.category === "all" ? "active" : ""}">
      All <span class="count">${allCount}</span>
    </button>`
  ];

  list.forEach((cat) => {
    const count = state.items.filter(
      (i) => i.kind === kind && i.categoryId === cat.id && (isActiveTab ? i.needsAction : true)
    ).length;
    pills.push(`
      <button type="button" data-cat-filter="${escapeHTML(cat.id)}" class="cat-pill ${state.category === cat.id ? "active" : ""}">
        ${escapeHTML(cat.name)} <span class="count">${count}</span>
      </button>
    `);
  });

  if (state.tab !== "history") {
    pills.push(`
      <button type="button" data-open-categories="true" class="cat-pill edit-pill">Edit</button>
    `);
  }

  bar.innerHTML = pills.join("");
}

function renderCompactLine2(item) {
  const last = lastActionDate(item);
  const lastText = last ? `${actionVerb(item.kind)} ${formatElapsedSince(last)}` : neverVerb(item.kind);
  const noteText = item.note ? ` · ${escapeHTML(item.note)}` : "";
  return `${lastText}${noteText}`;
}

function renderActionRow(item) {
  const rgb = categoryRgbVar(item.kind, item.categoryId);
  const btnText = actionVerb(item.kind);
  const alertIcon = isItemAlerted(item) ? alertSvg(item) : "";

  if (state.multiSelectMode) {
    const selected = state.selectedBatchIds.includes(item.id);
    return `
      <div class="item-card ${selected ? "is-selected" : ""}" data-batch-toggle="${escapeHTML(item.id)}">
        <div class="inline-row" style="gap:10px; min-width:0; flex:1;">
          <span class="select-check ${selected ? "checked" : ""}" aria-hidden="true">
            ${selected ? `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><path d="M5 13l4 4L19 7" stroke-linecap="round" stroke-linejoin="round"></path></svg>` : ""}
          </span>
          <div class="item-main">
            <div class="item-line1">
              <span class="cat-dot" style="--cat-rgb: ${rgb};"></span>
              <span class="item-name">${escapeHTML(item.name)}</span>
            </div>
            <div class="item-line2">${renderCompactLine2(item)}</div>
          </div>
        </div>
        <div class="item-actions">
          ${alertIcon}
          ${item.isRecurring ? RECURRING_SVG : ""}
        </div>
      </div>
    `;
  }

  return `
    <div class="item-card" data-open-detail="${escapeHTML(item.id)}">
      <div class="item-main">
        <div class="item-line1">
          <span class="cat-dot" style="--cat-rgb: ${rgb};"></span>
          <span class="item-name">${escapeHTML(item.name)}</span>
        </div>
        <div class="item-line2">${renderCompactLine2(item)}</div>
      </div>
      <div class="item-actions">
        ${alertIcon}
        ${item.isRecurring ? RECURRING_SVG : ""}
        <button type="button" class="bought-btn" data-action-id="${escapeHTML(item.id)}">${btnText}</button>
      </div>
    </div>
  `;
}

function renderAllItemsRow(item) {
  const rgb = categoryRgbVar(item.kind, item.categoryId);
  const btnText = actionVerb(item.kind);
  const alertIcon = isItemAlerted(item) ? alertSvg(item) : "";
  const controls = item.isRecurring
    ? `${alertIcon}
       ${RECURRING_SVG}
       <button type="button" class="bought-btn" data-action-id="${escapeHTML(item.id)}">${btnText}</button>`
    : `${alertIcon}
       ${!item.needsAction ? COMPLETED_SVG : ""}
       <button type="button" class="outline-btn ${item.needsAction ? "on-list" : ""}" data-toggle-need="${escapeHTML(item.id)}">
         ${item.needsAction ? "On List" : "+ Re-add"}
       </button>`;

  return `
    <div class="item-card" data-open-detail="${escapeHTML(item.id)}">
      <div class="item-main">
        <div class="item-line1">
          <span class="cat-dot" style="--cat-rgb: ${rgb};"></span>
          <span class="item-name">${escapeHTML(item.name)}</span>
        </div>
        <div class="item-line2">${renderCompactLine2(item)}</div>
      </div>
      <div class="item-actions">${controls}</div>
    </div>
  `;
}

function renderGroupedSections(collapseKey, kind, items, rowRenderer) {
  const groups = categoriesFor(kind)
    .map((cat) => {
      const groupItems = items
        .filter((i) => i.categoryId === cat.id)
        .sort(compareItems);
      if (!groupItems.length) return "";

      const collapsed = Boolean(state.collapsed[collapseKey] && state.collapsed[collapseKey][cat.id]);
      const rgb = categoryRgbVar(kind, cat.id);

      return `
        <section class="category-group">
          <button
            type="button"
            class="category-header"
            data-toggle-group="${escapeHTML(cat.id)}"
            data-group-key="${collapseKey}"
            aria-expanded="${!collapsed}"
            style="--cat-rgb: ${rgb};"
          >
            <div class="category-header-left">
              <span class="category-header-name">${escapeHTML(cat.name)}</span>
              <span class="category-header-count">${groupItems.length}</span>
            </div>
            ${CHEVRON_SVG(collapsed)}
          </button>
          ${collapsed ? "" : `<div class="list-stack">${groupItems.map(rowRenderer).join("")}</div>`}
        </section>
      `;
    })
    .filter(Boolean);

  return `<div class="groups-stack">${groups.join("")}</div>`;
}

function renderEmptyFirstLaunch(kind) {
  const label = kind === "change" ? "To Change" : "To Buy";
  const hint = kind === "change"
    ? "Tap below to add your first item to replace or maintain."
    : "Tap below to add your first item to buy.";
  return `
    <div class="empty-card">
      <div class="empty-icon">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true">
          ${kind === "change"
            ? `<path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" stroke-linecap="round" stroke-linejoin="round"></path>
               <path d="M3 3v5h5" stroke-linecap="round" stroke-linejoin="round"></path>
               <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" stroke-linecap="round" stroke-linejoin="round"></path>
               <path d="M16 16h5v5" stroke-linecap="round" stroke-linejoin="round"></path>`
            : `<path d="M6 6h15l-1.5 9h-12z" stroke-linejoin="round"></path>
               <path d="M6 6L5 3H2" stroke-linecap="round"></path>`}
        </svg>
      </div>
      <p class="empty-title">Your ${label} list is empty</p>
      <p class="empty-desc">${hint}</p>
      <div class="empty-actions">
        <button type="button" id="empty-add-btn" class="primary-pill-btn">+ Add First Item</button>
      </div>
    </div>
  `;
}

function renderActiveListView(kind, collapseKey) {
  const kindItems = state.items.filter((i) => i.kind === kind);
  if (kindItems.length === 0 && !state.searchQuery.trim()) {
    return renderEmptyFirstLaunch(kind);
  }

  const filtered = kindItems
    .filter((i) => i.needsAction)
    .filter((i) => state.category === "all" || i.categoryId === state.category)
    .filter((i) => matchesSearch(i))
    .sort(compareItems);

  const label = kind === "change" ? "To Change" : "To Buy";
  const multiBanner = state.multiSelectMode
    ? `<div class="multi-select-banner">
         <span style="font-weight:600;">Tap items to select</span>
         <div class="inline-row" style="gap:10px;">
           <button type="button" data-batch-switch-ai="true" class="sheet-link-btn" style="padding:0;">Switch to AI</button>
           <button type="button" data-batch-exit-select="true" class="sheet-muted-btn" style="padding:0;">Cancel</button>
         </div>
       </div>`
    : "";

  if (!filtered.length) {
    const desc = state.searchQuery.trim()
      ? `No items match "${escapeHTML(state.searchQuery.trim())}".`
      : `Nothing left on ${label}${state.category !== "all" ? ` in ${escapeHTML(categoryName(kind, state.category))}` : ""}.`;
    return `
      ${multiBanner}
      <div class="empty-card">
        <div class="empty-icon">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true">
            <path d="M5 13l4 4L19 7" stroke-linecap="round" stroke-linejoin="round"></path>
          </svg>
        </div>
        <p class="empty-title">All caught up!</p>
        <p class="empty-desc">${desc}</p>
      </div>
    `;
  }

  if (state.category === "all" && !state.searchQuery.trim()) {
    return `${multiBanner}${renderGroupedSections(collapseKey, kind, filtered, renderActionRow)}`;
  }

  return `${multiBanner}<div class="list-stack">${filtered.map(renderActionRow).join("")}</div>`;
}

function renderAllItemsView() {
  const kind = state.allItemsKind;
  const buyCount = state.items.filter((i) => i.kind === "buy").length;
  const changeCount = state.items.filter((i) => i.kind === "change").length;

  const switcher = `
    <div class="view-switch">
      <button type="button" data-all-kind="buy" class="view-switch-btn ${kind === "buy" ? "active" : ""}">
        To Buy (${buyCount})
      </button>
      <button type="button" data-all-kind="change" class="view-switch-btn ${kind === "change" ? "active" : ""}">
        To Change (${changeCount})
      </button>
    </div>
  `;

  const kindItems = state.items.filter((i) => i.kind === kind);
  if (kindItems.length === 0 && !state.searchQuery.trim()) {
    return `${switcher}${renderEmptyFirstLaunch(kind)}`;
  }

  const filtered = kindItems
    .filter((i) => state.category === "all" || i.categoryId === state.category)
    .filter((i) => matchesSearch(i))
    .sort(compareItems);

  if (!filtered.length) {
    return `${switcher}
      <div class="empty-card">
        <p class="empty-title">No items found</p>
        <p class="empty-desc">${state.searchQuery.trim() ? `No items match "${escapeHTML(state.searchQuery.trim())}".` : `No items in ${escapeHTML(categoryName(kind, state.category))} yet.`}</p>
      </div>
    `;
  }

  if (state.category === "all" && !state.searchQuery.trim()) {
    return `${switcher}${renderGroupedSections(`all-${kind}`, kind, filtered, renderAllItemsRow)}`;
  }

  return `${switcher}<div class="list-stack">${filtered.map(renderAllItemsRow).join("")}</div>`;
}

function renderHistoryView() {
  const filterBar = `
    <div class="view-switch cols-3">
      <button type="button" data-history-kind="all" class="view-switch-btn ${state.historyKind === "all" ? "active" : ""}">All</button>
      <button type="button" data-history-kind="buy" class="view-switch-btn ${state.historyKind === "buy" ? "active" : ""}">Bought</button>
      <button type="button" data-history-kind="change" class="view-switch-btn ${state.historyKind === "change" ? "active" : ""}">Changed</button>
    </div>
  `;

  const events = [];
  state.items.forEach((item) => {
    if (state.historyKind !== "all" && item.kind !== state.historyKind) return;
    if (state.historyKind !== "all" && state.category !== "all" && item.categoryId !== state.category) return;
    item.history.forEach((entry) => {
      if (matchesSearch(item, entry.note)) {
        events.push({ item, entry });
      }
    });
  });

  events.sort((a, b) => b.entry.date.localeCompare(a.entry.date) || a.item.name.localeCompare(b.item.name));

  if (!events.length) {
    return `${filterBar}
      <div class="empty-card">
        <p class="empty-title">No history yet</p>
        <p class="empty-desc">Tap Bought or Changed on any item to record its date and remarks.</p>
      </div>
    `;
  }

  const rows = events
    .map(({ item, entry }) => {
      const rgb = categoryRgbVar(item.kind, item.categoryId);
      const meta = `${escapeHTML(categoryName(item.kind, item.categoryId))}${entry.note ? ` · ${escapeHTML(entry.note)}` : ""}`;
      return `
        <div class="history-card" data-open-detail="${escapeHTML(item.id)}">
          <div class="history-top">
            <div class="item-line1">
              <span class="cat-dot" style="--cat-rgb: ${rgb};"></span>
              <span class="item-name">${escapeHTML(item.name)}</span>
              <span class="kind-tag ${item.kind === "change" ? "is-change" : ""}">${actionVerb(item.kind)}</span>
            </div>
            <span class="history-date">${formatDate(entry.date)}</span>
          </div>
          <div class="history-bottom">
            <span class="history-meta">${meta}</span>
            <span class="history-ago">${relativeDateLabel(entry.date)}</span>
          </div>
        </div>
      `;
    })
    .join("");

  return `${filterBar}<div class="list-stack">${rows}</div>`;
}

function renderDetailSheet() {
  const item = state.items.find((i) => i.id === state.selectedItemId);
  if (!item) return;

  const isChange = item.kind === "change";
  const content = document.getElementById("detail-content");

  if (state.detailEditing) {
    content.innerHTML = `
      <div class="sheet-header">
        <h2 class="sheet-title">Edit Item</h2>
        <button type="button" id="detail-cancel-edit" class="sheet-muted-btn">Cancel</button>
      </div>
      <form id="detail-edit-form" class="form-stack">
        <div>
          <label for="edit-item-name" class="field-label">Item Name</label>
          <input id="edit-item-name" type="text" required value="${escapeHTML(item.name)}" class="field-input" />
        </div>
        <div>
          <label for="edit-item-category" class="field-label">Category</label>
          <select id="edit-item-category" class="field-select"></select>
        </div>
        <div>
          <span class="field-label">Frequency</span>
          <div class="segmented">
            <button type="button" id="edit-type-onetime" class="seg-btn ${!state.detailEditRecurring ? "active" : ""}">One-time</button>
            <button type="button" id="edit-type-recurring" class="seg-btn ${state.detailEditRecurring ? "active" : ""}">Recurring</button>
          </div>
        </div>
        <div>
          <label for="edit-item-alert-days" class="field-label">Alert after (days, optional)</label>
          <input id="edit-item-alert-days" type="number" inputmode="numeric" min="1" step="1" value="${item.alertDays || ""}" placeholder="Leave blank for no alert" class="field-input" />
        </div>
        <div>
          <label for="edit-item-note" class="field-label">Note / Remarks</label>
          <input id="edit-item-note" type="text" value="${escapeHTML(item.note)}" placeholder="Brand, model, size, or store" class="field-input" />
        </div>
        <button type="submit" class="btn-primary">Save Changes</button>
        ${
          state.detailConfirmDelete
            ? `<div class="btn-row-2">
                 <button type="button" id="detail-delete-cancel" class="btn-secondary">Keep Item</button>
                 <button type="button" id="detail-delete-confirm" class="btn-danger">Confirm Delete</button>
               </div>`
            : `<button type="button" id="detail-delete-ask" class="btn-danger">Delete Item</button>`
        }
      </form>
    `;
    populateCategorySelect("edit-item-category", item.kind, item.categoryId);
    return;
  }

  const last = lastActionDate(item);
  const rgb = categoryRgbVar(item.kind, item.categoryId);
  const overdue = isItemOverdue(item);

  content.innerHTML = `
    <div class="sheet-header">
      <div style="min-width:0;">
        <div class="item-line1" style="font-size:12px; color:var(--text-muted); flex-wrap:wrap;">
          <span class="cat-dot" style="--cat-rgb: ${rgb};"></span>
          <span>${isChange ? "To Change" : "To Buy"}</span>
          <span>·</span>
          <span>${escapeHTML(categoryName(item.kind, item.categoryId))}</span>
          <span>·</span>
          <span>${item.isRecurring ? "Recurring" : "One-time"}</span>
          ${item.alertDays ? `<span>·</span><span>Alert ${item.alertDays}d</span>` : ""}
        </div>
        <h2 class="sheet-title" style="margin-top:2px;">${escapeHTML(item.name)}</h2>
        ${item.note ? `<p class="sheet-subtitle">Remarks: ${escapeHTML(item.note)}</p>` : ""}
        ${(item.manualAlert || overdue) ? `<div style="margin-top:6px; display:flex; gap:6px; flex-wrap:wrap;">
          ${item.manualAlert ? `<span class="overdue-badge">${alertSvg(item)} Manual Alert</span>` : ""}
          ${overdue ? `<span class="overdue-badge">${overdueSvg(item.alertDays)} Overdue (${formatElapsedSince(last)} vs ${item.alertDays}d)</span>` : ""}
        </div>` : ""}
      </div>
      <div style="display:flex; align-items:center; gap:6px; flex-shrink:0;">
        <button type="button" id="detail-start-edit" class="sheet-link-btn">Edit</button>
        <button type="button" id="detail-done-btn" class="sheet-muted-btn">Done</button>
      </div>
    </div>

    <div class="detail-alert-card ${item.manualAlert ? "is-on" : ""}">
      <div class="detail-alert-left">
        <svg class="${item.manualAlert ? "overdue-icon" : "recurring-icon"}" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true">
          <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" stroke-linejoin="round"></path>
          <path d="M12 9v4" stroke-linecap="round"></path>
          <circle cx="12" cy="17" r="1" fill="currentColor" stroke="none"></circle>
        </svg>
        <div style="min-width:0;">
          <div class="detail-alert-title">Urgent Alert</div>
          <div class="detail-alert-desc">${item.manualAlert ? "On — flagged until logged" : (overdue ? `Auto-overdue (${formatElapsedSince(last)} vs ${item.alertDays}d)` : "Flag as urgent in list & Alerts sort")}</div>
        </div>
      </div>
      <button type="button" id="detail-toggle-alert" role="switch" aria-checked="${Boolean(item.manualAlert)}" aria-label="Toggle Urgent Alert" class="ios-switch ${item.manualAlert ? "on" : ""}">
        <span class="ios-switch-knob"></span>
      </button>
    </div>

    <div class="detail-stats">
      <div class="stat-card">
        <div class="stat-label">${isChange ? "Last Changed Date" : "Last Purchase Date"}</div>
        <div class="stat-value">${last ? formatDate(last) : neverVerb(item.kind)}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">${isChange ? "Times Changed" : "Times Bought"}</div>
        <div class="stat-value">${item.history.length}</div>
      </div>
    </div>

    <div style="margin-bottom:14px;">
      <div class="field-label">${isChange ? "Change History" : "Purchase History"} (${item.history.length})</div>
      <div class="list-stack">
        ${
          item.history.length
            ? item.history
                .map((entry, idx) => `
                  <div class="history-entry-row">
                    <div style="min-width:0;">
                      <div style="font-weight:600;">${formatDate(entry.date)}</div>
                      ${entry.note ? `<div style="color:var(--text-muted); overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHTML(entry.note)}</div>` : ""}
                    </div>
                    <div style="display:flex; align-items:center; gap:8px; flex-shrink:0;">
                      <span style="color:var(--text-muted);">${idx === 0 ? "Latest" : `${Math.abs(diffDays(entry.date, item.history[idx - 1].date))}d gap`}</span>
                      <button type="button" class="mini-icon-btn danger" data-delete-history="${escapeHTML(entry.id)}" title="Delete entry" aria-label="Delete entry">
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                          <path d="M18 6L6 18M6 6l12 12" stroke-linecap="round"></path>
                        </svg>
                      </button>
                    </div>
                  </div>
                `)
                .join("")
            : `<div class="hint-box">${isChange ? "Not changed yet." : "Not purchased yet."}</div>`
        }
      </div>
    </div>

    <div class="${item.isRecurring ? "" : "btn-row-2"}">
      ${
        !item.isRecurring
          ? `<button type="button" id="detail-toggle-need" class="btn-secondary">
               ${item.needsAction ? `Remove from ${isChange ? "To Change" : "To Buy"}` : `Add to ${isChange ? "To Change" : "To Buy"}`}
             </button>`
          : ""
      }
      <button type="button" id="detail-record-action" class="btn-primary">${isChange ? "Record Change" : "Record Purchase"}</button>
    </div>
  `;
}

function renderCategoriesSheet() {
  document.getElementById("cat-new-swatches").innerHTML = renderSwatches(state.newCategoryColor, "new-cat");
  const listEl = document.getElementById("categories-list");
  const kind = state.manageKind;
  const list = categoriesFor(kind);
  const canDelete = list.length > 1;

  listEl.innerHTML = list
    .map((cat, idx) => {
      const itemCount = state.items.filter((i) => i.kind === kind && i.categoryId === cat.id).length;
      const rgb = categoryRgbVar(kind, cat.id);

      if (state.editingCategoryId === cat.id) {
        return `
          <div class="cat-manage-row editing">
            <input id="cat-edit-input-${escapeHTML(cat.id)}" type="text" value="${escapeHTML(cat.name)}" class="compact-input" />
            <div class="inline-row" style="justify-content:space-between; margin-top:8px;">
              <span class="sheet-subtitle" style="margin:0;">Color</span>
              <div id="cat-edit-swatches" class="swatch-row">${renderSwatches(state.editingCategoryColor, "edit-cat")}</div>
            </div>
            <div class="inline-row" style="justify-content:flex-end; margin-top:8px;">
              <button type="button" data-cat-edit-cancel="true" class="mini-text-btn">Cancel</button>
              <button type="button" data-cat-edit-save="${escapeHTML(cat.id)}" class="compact-btn">Save</button>
            </div>
          </div>
        `;
      }

      if (state.deletingCategoryId === cat.id) {
        const others = list.filter((c) => c.id !== cat.id);
        return `
          <div class="cat-manage-row deleting">
            <div style="font-size:12px; font-weight:600;">
              "${escapeHTML(cat.name)}" has ${itemCount} ${itemCount === 1 ? "item" : "items"}
            </div>
            <div class="inline-row" style="margin-top:8px;">
              <label for="cat-reassign-${escapeHTML(cat.id)}" style="font-size:12px; color:var(--text-muted); flex-shrink:0;">Move to:</label>
              <select id="cat-reassign-${escapeHTML(cat.id)}" class="compact-input">
                ${others.map((o) => `<option value="${escapeHTML(o.id)}">${escapeHTML(o.name)}</option>`).join("")}
              </select>
            </div>
            <div class="inline-row" style="justify-content:flex-end; margin-top:8px;">
              <button type="button" data-cat-del-cancel="true" class="mini-text-btn">Cancel</button>
              <button type="button" data-cat-del-confirm="${escapeHTML(cat.id)}" class="compact-btn" style="background:var(--danger);">Move &amp; Delete</button>
            </div>
          </div>
        `;
      }

      return `
        <div class="cat-manage-row">
          <div class="inline-row" style="min-width:0; flex:1;">
            <span class="cat-badge" style="--cat-rgb: ${rgb};">${escapeHTML(cat.name)}</span>
            <span style="font-size:12px; color:var(--text-muted); font-variant-numeric:tabular-nums;">${itemCount}</span>
          </div>
          <div class="inline-row" style="gap:4px; flex-shrink:0;">
            <button type="button" class="mini-icon-btn" data-cat-move="${escapeHTML(cat.id)}" data-delta="-1" ${idx === 0 ? "disabled" : ""} aria-label="Move ${escapeHTML(cat.name)} up">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M18 15l-6-6-6 6" stroke-linecap="round" stroke-linejoin="round"></path></svg>
            </button>
            <button type="button" class="mini-icon-btn" data-cat-move="${escapeHTML(cat.id)}" data-delta="1" ${idx === list.length - 1 ? "disabled" : ""} aria-label="Move ${escapeHTML(cat.name)} down">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M6 9l6 6 6-6" stroke-linecap="round" stroke-linejoin="round"></path></svg>
            </button>
            <button type="button" class="mini-text-btn" data-cat-edit="${escapeHTML(cat.id)}">Edit</button>
            <button type="button" class="mini-icon-btn danger" data-cat-delete="${escapeHTML(cat.id)}" ${!canDelete ? "disabled" : ""} aria-label="Delete ${escapeHTML(cat.name)}">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" stroke-linecap="round" stroke-linejoin="round"></path></svg>
            </button>
          </div>
        </div>
      `;
    })
    .join("");
}

function render() {
  renderHeaderAndTabs();
  renderCategoryBar();
  const body = document.getElementById("app-body");
  if (state.tab === "to-buy") {
    body.innerHTML = renderActiveListView("buy", "to-buy");
  } else if (state.tab === "to-change") {
    body.innerHTML = renderActiveListView("change", "to-change");
  } else if (state.tab === "all-items") {
    body.innerHTML = renderAllItemsView();
  } else {
    body.innerHTML = renderHistoryView();
  }
}

function showUndoToast(msg, canUndo = true) {
  const toast = document.getElementById("undo-toast");
  const undoBtn = document.getElementById("undo-btn");
  document.getElementById("undo-message").textContent = msg;
  undoBtn.classList.toggle("hidden", !canUndo);
  toast.classList.remove("hidden");
  clearTimeout(state.undoTimer);
  state.undoTimer = setTimeout(() => {
    toast.classList.add("hidden");
  }, 4500);
}

function undoLastAction() {
  if (!state.undoSnapshot) return;
  state.categories = state.undoSnapshot.categories;
  state.changeCategories = state.undoSnapshot.changeCategories;
  state.items = state.undoSnapshot.items;
  state.deletedItemIds = state.undoSnapshot.deletedItemIds || {};
  state.deletedCategoryIds = state.undoSnapshot.deletedCategoryIds || {};
  state.deletedChangeCategoryIds = state.undoSnapshot.deletedChangeCategoryIds || {};
  state.deletedHistoryIds = state.undoSnapshot.deletedHistoryIds || {};
  state.undoSnapshot = null;
  document.getElementById("undo-toast").classList.add("hidden");
  saveData({ markBuyCategoriesChanged: true, markChangeCategoriesChanged: true });
  if (state.selectedItemId) renderDetailSheet();
  render();
}

function openActionSheet(id) {
  const item = state.items.find((x) => x.id === id);
  if (!item) return;

  const isChange = item.kind === "change";
  state.actionItemId = id;
  document.getElementById("action-sheet-title").textContent = isChange ? "Record Change" : "Record Purchase";
  document.getElementById("action-date-label").textContent = isChange ? "Change Date" : "Purchase Date";
  document.getElementById("action-submit-btn").textContent = isChange ? "Save Change" : "Save Purchase";
  document.getElementById("action-item-subtitle").textContent = `${item.name} · ${categoryName(item.kind, item.categoryId)}`;
  document.getElementById("action-date").value = todayISO();
  document.getElementById("action-note").value = item.note || "";
  document.getElementById("action-alert-days").value = item.alertDays || "";
  document.getElementById("action-behavior-hint").textContent = isChange
    ? (item.isRecurring
      ? "Recurring — stays on To Change with updated date & remarks."
      : "One-time — moves off To Change into History.")
    : (item.isRecurring
      ? "Recurring — stays on To Buy with updated date & remarks."
      : "One-time — moves off To Buy into History.");

  document.getElementById("action-sheet").classList.remove("hidden");
  document.getElementById("action-note").focus();
}

function closeActionSheet() {
  state.actionItemId = null;
  document.getElementById("action-sheet").classList.add("hidden");
}

const BATCH_STOP_WORDS = new Set([
  "the", "and", "or", "pack", "with", "for", "from", "at", "today", "yesterday",
  "bought", "purchased", "got", "changed", "replaced", "some", "item", "items", "also", "then"
]);

function categoryKeywordsFor(kind, categoryId) {
  const name = categoryName(kind, categoryId).toLowerCase();
  return name
    .split(/[\/,&()]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2);
}

function parseBatchLocally(rawText) {
  const text = String(rawText || "").trim();
  let date = todayISO();
  if (/\byesterday\b|昨天/i.test(text)) {
    date = shiftTodayISO(-1);
  } else if (/\b(?:2|two)\s+days?\s+ago\b|前天/i.test(text)) {
    date = shiftTodayISO(-2);
  } else {
    const agoMatch = text.match(/\b(\d{1,2})\s+days?\s+ago\b/i);
    if (agoMatch) {
      date = shiftTodayISO(-Number(agoMatch[1]));
    } else {
      const isoMatch = text.match(/\b(\d{4}-\d{2}-\d{2})\b/);
      if (isoMatch) date = isoMatch[1];
    }
  }

  let note = "";
  const noteMatch = text.match(/(?:note|remark|remarks|備註)\s*[:：-]\s*([^.;\n]+)/i);
  if (noteMatch) {
    note = noteMatch[1].trim();
  }

  const allCats = [...state.categories, ...state.changeCategories];
  const mentionedCatWords = new Set();
  const textLower = text.toLowerCase();
  allCats.forEach((cat) => {
    cat.name
      .toLowerCase()
      .split(/[\/,&()]+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 2)
      .forEach((kw) => {
        if (textLower.includes(kw)) mentionedCatWords.add(kw);
      });
  });

  if (!note && mentionedCatWords.size > 0) {
    const fromMatch = text.match(/\b(?:at|from)\s+([a-z0-9\u4e00-\u9fff\s\/.'-]{2,24})/i);
    if (fromMatch) {
      const candidate = fromMatch[1].split(/[,.;\n]|(?:\s+and\s+)/i)[0].trim();
      if (Array.from(mentionedCatWords).some((kw) => candidate.toLowerCase().includes(kw))) {
        note = candidate;
      }
    }
  }

  let cleaned = text
    .replace(/(?:note|remark|remarks|備註)\s*[:：-]\s*([^.;\n]+)/gi, " ")
    .replace(/\b\d{4}-\d{2}-\d{2}\b/g, " ")
    .replace(/\b(?:today|yesterday|(?:two|three|\d{1,2})\s+days?\s+ago)\b|昨天|前天|今天|今日/gi, " ");

  mentionedCatWords.forEach((kw) => {
    const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    cleaned = cleaned.replace(new RegExp(`\\b(?:at|from)\\s+${escaped}\\b`, "gi"), " ");
  });

  cleaned = cleaned.replace(/^(?:\s*(?:i\s+)?(?:bought|purchased|got|changed|replaced)\s+|我?(?:買了|換了|更換了))/i, " ");

  const hasChanged = /\b(changed|replaced)\b|換了|更換/i.test(text);
  const hasBought = /\b(bought|purchased|got)\b|買了/i.test(text);
  const preferredKind = hasChanged && !hasBought ? "change" : (hasBought && !hasChanged ? "buy" : null);

  const chunks = cleaned
    .split(/[,;\n，、]+|\s+\band\b\s+|和|同/i)
    .map((c) => c.trim().replace(/^[-—–•.\s]+|[-—–•.\s]+$/g, ""))
    .filter(Boolean);

  const candidates = preferredKind
    ? state.items.filter((i) => i.kind === preferredKind)
    : state.items;

  function scoreItem(item, chunkLower) {
    const full = item.name.trim().toLowerCase();
    const stripParens = (s) => s.replace(/[()（）]/g, " ").replace(/\s+/g, " ").trim();
    const fullClean = stripParens(full);
    const chunkClean = stripParens(chunkLower);
    const chunkNoCat = Array.from(mentionedCatWords).reduce(
      (acc, kw) => acc.replace(kw, " ").replace(/\s+/g, " ").trim(),
      chunkClean
    );

    let score = 0;
    if (chunkLower === full || chunkNoCat === fullClean) {
      score = 100;
    } else if (full.length >= 2 && (chunkLower.includes(full) || (chunkNoCat.length >= 2 && fullClean.includes(chunkNoCat)))) {
      score = 80 + Math.min(full.length, Math.max(chunkNoCat.length, chunkClean.length));
    } else if (chunkNoCat.length >= 2 && full.includes(chunkNoCat)) {
      score = 72 + chunkNoCat.length;
    } else {
      const itemWords = fullClean.split(/\s+/).filter((w) => w.length >= 2 && !BATCH_STOP_WORDS.has(w));
      const chunkWords = chunkNoCat.split(/\s+/).filter((w) => w.length >= 2 && !BATCH_STOP_WORDS.has(w));
      let overlap = 0;
      chunkWords.forEach((cw) => {
        if (itemWords.some((iw) => iw === cw || iw.includes(cw) || cw.includes(iw))) overlap++;
      });
      if (overlap > 0) score = overlap * 32;
    }

    if (score > 0) {
      const catKws = categoryKeywordsFor(item.kind, item.categoryId);
      if (catKws.some((kw) => chunkLower.includes(kw))) {
        score += 30;
      } else if (catKws.some((kw) => mentionedCatWords.has(kw))) {
        score += 15;
      }
      if (!preferredKind && item.kind === (state.tab === "to-change" ? "change" : "buy")) {
        score += 2;
      }
    }
    return score;
  }

  const matched = [];
  const seenIds = new Set();
  const unmatched = [];

  chunks.forEach((chunk) => {
    const lower = chunk.toLowerCase();
    const words = lower.replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((w) => w && !BATCH_STOP_WORDS.has(w));
    if (!words.length && !/[\u4e00-\u9fff]/.test(lower)) return;

    let best = null;
    let bestScore = 0;
    candidates.forEach((item) => {
      const s = scoreItem(item, lower);
      if (s > bestScore) {
        bestScore = s;
        best = item;
      }
    });

    if (best && bestScore >= 30) {
      if (!seenIds.has(best.id)) {
        seenIds.add(best.id);
        matched.push({ itemId: best.id, checked: true, dateOverride: null, reason: "" });
      }
    } else {
      unmatched.push(chunk);
    }
  });

  return {
    date,
    note,
    source: "local",
    entries: matched,
    unmatched
  };
}

async function parseBatchWithGemini(rawText) {
  const catalog = state.items.map((item) => ({
    id: item.id,
    kind: item.kind,
    category: categoryName(item.kind, item.categoryId),
    name: item.name,
    note: item.note || ""
  }));

  const prompt = [
    `Today's local date is ${todayISO()}. Active tab is "${state.tab}".`,
    "Match the user's shopping/replacement note to exact items from this JSON catalog.",
    "Use store/category hints in the user note to resolve duplicate item names across categories.",
    "Return JSON only with shape:",
    '{ "date": "YYYY-MM-DD", "note": "optional shared note or empty string", "matches": [{ "itemId": "exact id", "date": "optional YYYY-MM-DD or null", "reason": "short 2-4 word match note" }], "unmatched": ["phrases not in catalog"] }',
    "Catalog:",
    JSON.stringify(catalog),
    "User text:",
    rawText
  ].join("\n");

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(state.ai.model)}:generateContent?key=${encodeURIComponent(state.ai.apiKey)}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: "application/json"
      }
    })
  });

  if (!res.ok) {
    let errText = `Gemini API error (${res.status})`;
    try {
      const errJson = await res.json();
      if (errJson && errJson.error && errJson.error.message) {
        errText = errJson.error.message;
      }
    } catch {
      // Ignore parse errors
    }
    throw new Error(errText);
  }

  const json = await res.json();
  const rawContent = json?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawContent) {
    throw new Error("Empty response from Gemini.");
  }

  const parsed = JSON.parse(rawContent);
  const validItemIds = new Set(state.items.map((i) => i.id));
  const seen = new Set();
  const entries = [];

  (Array.isArray(parsed.matches) ? parsed.matches : []).forEach((m) => {
    if (!m || !validItemIds.has(m.itemId) || seen.has(m.itemId)) return;
    seen.add(m.itemId);
    entries.push({
      itemId: m.itemId,
      checked: true,
      dateOverride: typeof m.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(m.date) ? m.date : null,
      reason: typeof m.reason === "string" ? m.reason : ""
    });
  });

  return {
    date: typeof parsed.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(parsed.date) ? parsed.date : todayISO(),
    note: typeof parsed.note === "string" ? parsed.note.trim() : "",
    source: "gemini",
    entries,
    unmatched: Array.isArray(parsed.unmatched) ? parsed.unmatched.filter((u) => typeof u === "string" && u.trim()) : []
  };
}

function renderAiKeyStatus() {
  const statusEl = document.getElementById("ai-key-status");
  const clearBtn = document.getElementById("ai-key-clear-btn");
  if (!statusEl || !clearBtn) return;
  if (state.ai.apiKey) {
    statusEl.textContent = `Gemini AI ready (${state.ai.model})`;
    clearBtn.classList.remove("hidden");
  } else {
    statusEl.textContent = "Local match · Add Gemini key for smart AI";
    clearBtn.classList.add("hidden");
  }
}

function setBatchAiFeedback(msg, tone = "") {
  const box = document.getElementById("batch-ai-feedback");
  if (!box) return;
  box.classList.remove("hidden", "is-error", "is-ok");
  if (!msg) {
    box.classList.add("hidden");
    box.textContent = "";
    return;
  }
  if (tone === "error") box.classList.add("is-error");
  if (tone === "ok") box.classList.add("is-ok");
  box.textContent = msg;
}

function openBatchSheet(mode = "ai") {
  state.batchSheetSource = mode;
  const aiBtn = document.getElementById("batch-mode-ai-btn");
  const selBtn = document.getElementById("batch-mode-select-btn");
  aiBtn.classList.toggle("active", mode === "ai");
  selBtn.classList.toggle("active", mode === "multi-select");
  document.getElementById("batch-ai-section").classList.toggle("hidden", mode !== "ai");
  document.getElementById("batch-sheet-subtitle").textContent =
    mode === "multi-select" ? "Confirm selected items" : "Describe purchases or changes in plain text";
  document.getElementById("ai-api-key").value = state.ai.apiKey || "";
  renderAiKeyStatus();
  renderBatchPreview();
  document.getElementById("batch-sheet").classList.remove("hidden");
  if (mode === "ai") {
    document.getElementById("ai-batch-input").focus();
  }
}

function closeBatchSheet() {
  document.getElementById("batch-sheet").classList.add("hidden");
}

function enterMultiSelectMode() {
  if (state.tab !== "to-buy" && state.tab !== "to-change") {
    state.tab = "to-buy";
  }
  state.multiSelectMode = true;
  closeBatchSheet();
  render();
}

function exitMultiSelectMode() {
  state.multiSelectMode = false;
  state.selectedBatchIds = [];
  render();
}

function openMultiSelectConfirmSheet() {
  if (!state.selectedBatchIds.length) return;
  state.batchDraft = {
    date: todayISO(),
    note: "",
    source: "multi-select",
    entries: state.selectedBatchIds.map((itemId) => ({
      itemId,
      checked: true,
      dateOverride: null,
      reason: ""
    })),
    unmatched: []
  };
  openBatchSheet("multi-select");
}

function renderBatchPreview() {
  const container = document.getElementById("batch-preview-area");
  if (!container) return;

  if (!state.batchDraft) {
    container.innerHTML = `<div class="hint-box">Type or paste what you bought/changed above, or switch to <strong>Pick on List</strong> to select rows directly.</div>`;
    return;
  }

  const draft = state.batchDraft;
  const checkedCount = draft.entries.filter((e) => e.checked).length;

  const rowsHtml = draft.entries.length
    ? draft.entries
        .map((entry) => {
          const item = state.items.find((i) => i.id === entry.itemId);
          if (!item) return "";
          const rgb = categoryRgbVar(item.kind, item.categoryId);
          const alerted = isItemAlerted(item);
          return `
            <button
              type="button"
              data-batch-draft-toggle="${escapeHTML(item.id)}"
              class="batch-preview-card ${entry.checked ? "" : "is-unchecked"}"
            >
              <div class="inline-row" style="gap:10px; min-width:0; flex:1;">
                <span class="select-check ${entry.checked ? "checked" : ""}" style="width:18px; height:18px;" aria-hidden="true">
                  ${entry.checked ? `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><path d="M5 13l4 4L19 7" stroke-linecap="round" stroke-linejoin="round"></path></svg>` : ""}
                </span>
                <div class="item-main">
                  <div class="item-line1">
                    <span class="cat-dot" style="--cat-rgb: ${rgb};"></span>
                    <span class="item-name">${escapeHTML(item.name)}</span>
                    <span class="kind-tag ${item.kind === "change" ? "is-change" : ""}">${item.kind === "change" ? "To Change" : "To Buy"}</span>
                    ${alerted ? `<span class="clears-alert-tag">Clears alert</span>` : ""}
                  </div>
                  <div class="item-line2">${escapeHTML(categoryName(item.kind, item.categoryId))}${item.note ? ` · ${escapeHTML(item.note)}` : ""}</div>
                </div>
              </div>
            </button>
          `;
        })
        .join("")
    : `<div class="hint-box">No matching items found. Try wording closer to your item names, add a Gemini API key for smarter matching, or switch to <strong>Pick on List</strong>.</div>`;

  const unmatchedHtml = draft.unmatched.length
    ? `<div class="hint-box">Unmatched: ${draft.unmatched.map((u) => `<span class="batch-chip">${escapeHTML(u)}</span>`).join(" ")}</div>`
    : "";

  container.innerHTML = `
    <div class="batch-date-grid">
      <div>
        <label for="batch-date" class="field-label">Log Date</label>
        <input id="batch-date" type="date" data-batch-field="date" value="${escapeHTML(draft.date || todayISO())}" class="field-input" style="padding:8px 10px;" />
      </div>
      <div>
        <label for="batch-note" class="field-label">Batch Note (optional)</label>
        <input id="batch-note" type="text" data-batch-field="note" value="${escapeHTML(draft.note || "")}" placeholder="Keeps existing if blank" class="field-input" style="padding:8px 10px;" />
      </div>
    </div>

    <div>
      <div class="field-label">Matched Items (${checkedCount} selected)</div>
      <div class="batch-preview-list">${rowsHtml}</div>
      ${unmatchedHtml ? `<div style="margin-top:8px;">${unmatchedHtml}</div>` : ""}
    </div>

    <div class="${state.batchSheetSource === "multi-select" ? "btn-row-2" : ""}">
      ${state.batchSheetSource === "multi-select" ? `<button type="button" id="batch-back-btn" class="btn-secondary">← Back</button>` : ""}
      <button type="button" id="batch-commit-btn" class="btn-primary" ${checkedCount === 0 ? "disabled" : ""}>
        Confirm &amp; Log ${checkedCount} ${checkedCount === 1 ? "Item" : "Items"}
      </button>
    </div>
  `;
}

function commitBatchLog() {
  if (!state.batchDraft) return;
  const checked = state.batchDraft.entries.filter((e) => e.checked);
  if (!checked.length) return;

  const fallbackDate = state.batchDraft.date || todayISO();
  const batchNote = (state.batchDraft.note || "").trim();
  const ts = nowISO();

  state.undoSnapshot = {
    categories: structuredClone(state.categories),
    changeCategories: structuredClone(state.changeCategories),
    items: structuredClone(state.items),
    deletedItemIds: structuredClone(state.deletedItemIds),
    deletedCategoryIds: structuredClone(state.deletedCategoryIds),
    deletedChangeCategoryIds: structuredClone(state.deletedChangeCategoryIds),
    deletedHistoryIds: structuredClone(state.deletedHistoryIds)
  };

  let count = 0;
  checked.forEach((entry) => {
    const item = state.items.find((x) => x.id === entry.itemId);
    if (!item) return;
    const entryDate = entry.dateOverride || fallbackDate;
    const entryNote = batchNote || item.note || "";
    item.history.push({ id: makeId("h"), date: entryDate, note: entryNote });
    item.history.sort((a, b) => b.date.localeCompare(a.date));
    if (batchNote) item.note = batchNote;
    item.manualAlert = false;
    item.needsAction = item.isRecurring ? true : false;
    item.updatedAt = ts;
    count++;
  });

  state.batchDraft = null;
  state.multiSelectMode = false;
  state.selectedBatchIds = [];
  saveData();
  closeBatchSheet();
  if (state.selectedItemId) renderDetailSheet();
  render();
  showUndoToast(`Logged ${count} ${count === 1 ? "item" : "items"} · ${formatDate(fallbackDate)}`);
}

function toggleSelectedBatchAlerts() {
  if (!state.selectedBatchIds.length) return;
  const selectedItems = state.selectedBatchIds
    .map((id) => state.items.find((i) => i.id === id))
    .filter(Boolean);
  if (!selectedItems.length) return;

  const targetVal = !selectedItems.every((i) => Boolean(i.manualAlert));
  const ts = nowISO();
  state.undoSnapshot = {
    categories: structuredClone(state.categories),
    changeCategories: structuredClone(state.changeCategories),
    items: structuredClone(state.items),
    deletedItemIds: structuredClone(state.deletedItemIds),
    deletedCategoryIds: structuredClone(state.deletedCategoryIds),
    deletedChangeCategoryIds: structuredClone(state.deletedChangeCategoryIds),
    deletedHistoryIds: structuredClone(state.deletedHistoryIds)
  };
  selectedItems.forEach((item) => {
    item.manualAlert = targetVal;
    item.updatedAt = ts;
  });
  state.multiSelectMode = false;
  state.selectedBatchIds = [];
  saveData();
  if (state.selectedItemId) renderDetailSheet();
  render();
  showUndoToast(
    targetVal
      ? `Flagged alert on ${selectedItems.length} ${selectedItems.length === 1 ? "item" : "items"}`
      : `Cleared alert on ${selectedItems.length} ${selectedItems.length === 1 ? "item" : "items"}`
  );
}

function openDetail(id) {
  state.selectedItemId = id;
  state.detailEditing = false;
  state.detailConfirmDelete = false;
  renderDetailSheet();
  document.getElementById("detail-sheet").classList.remove("hidden");
}

function closeDetail() {
  state.selectedItemId = null;
  state.detailEditing = false;
  state.detailConfirmDelete = false;
  document.getElementById("detail-sheet").classList.add("hidden");
}

function setAddType(isRecurring) {
  state.addRecurring = isRecurring;
  document.getElementById("type-onetime-btn").classList.toggle("active", !isRecurring);
  document.getElementById("type-recurring-btn").classList.toggle("active", isRecurring);
}

function openAddSheet() {
  const kind = currentListKind();
  state.addKind = kind;
  const isChange = kind === "change";

  document.getElementById("add-sheet-title").textContent = isChange ? "New To Change Item" : "New To Buy Item";
  document.getElementById("new-name").placeholder = isChange ? "e.g., Water Filter Cartridge" : "e.g., Paper Towels";
  document.getElementById("add-submit-btn").textContent = isChange ? "Add to To Change" : "Add to To Buy";

  const defaultCat = state.category !== "all" ? state.category : categoriesFor(kind)[0]?.id;
  populateCategorySelect("new-category", kind, defaultCat);
  document.getElementById("inline-cat-box").classList.add("hidden");
  document.getElementById("inline-cat-name").value = "";
  document.getElementById("inline-cat-swatches").innerHTML = renderSwatches(state.inlineCategoryColor, "inline-cat");
  setAddType(isChange);
  document.getElementById("add-sheet").classList.remove("hidden");
  document.getElementById("new-name").focus();
}

function closeAddSheet() {
  document.getElementById("add-sheet").classList.add("hidden");
  document.getElementById("inline-cat-box").classList.add("hidden");
  document.getElementById("add-form").reset();
}

function openCategoriesSheet() {
  const kind = currentListKind();
  state.manageKind = kind;
  state.editingCategoryId = null;
  state.deletingCategoryId = null;
  document.getElementById("categories-sheet-subtitle").textContent =
    kind === "change" ? "To Change categories" : "To Buy categories";
  renderCategoriesSheet();
  document.getElementById("categories-sheet").classList.remove("hidden");
}

function closeCategoriesSheet() {
  state.editingCategoryId = null;
  state.deletingCategoryId = null;
  document.getElementById("categories-sheet").classList.add("hidden");
}

function exportBackup() {
  const payload = JSON.stringify(
    {
      app: "Things to Buy",
      version: 2,
      exportedAt: new Date().toISOString(),
      categories: state.categories,
      changeCategories: state.changeCategories,
      items: state.items
    },
    null,
    2
  );
  const blob = new Blob([payload], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `things-to-buy-backup-${todayISO()}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  showUndoToast("Backup exported", false);
}

function handleImportFile(file) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = JSON.parse(String(reader.result || ""));
      if (!parsed || !Array.isArray(parsed.categories) || !Array.isArray(parsed.items) || !parsed.categories.length) {
        showUndoToast("Invalid backup file", false);
        return;
      }
      const ts = nowISO();
      state.undoSnapshot = {
        categories: structuredClone(state.categories),
        changeCategories: structuredClone(state.changeCategories),
        items: structuredClone(state.items),
        deletedItemIds: structuredClone(state.deletedItemIds),
        deletedCategoryIds: structuredClone(state.deletedCategoryIds),
        deletedChangeCategoryIds: structuredClone(state.deletedChangeCategoryIds),
        deletedHistoryIds: structuredClone(state.deletedHistoryIds)
      };
      const hasChangeCats = Array.isArray(parsed.changeCategories) && parsed.changeCategories.length > 0;
      const normalized = normalizePayload(
        {
          categories: parsed.categories,
          changeCategories: hasChangeCats ? parsed.changeCategories : undefined,
          items: parsed.items,
          updatedAt: ts,
          categoriesUpdatedAt: ts,
          changeCategoriesUpdatedAt: hasChangeCats ? ts : null
        },
        ts
      );
      if (!normalized.categories.length) {
        showUndoToast("No valid categories in backup", false);
        return;
      }

      state.categories = normalized.categories;
      state.changeCategories = normalized.changeCategories;
      state.items = normalized.items;
      state.deletedItemIds = {};
      state.deletedCategoryIds = {};
      state.deletedChangeCategoryIds = {};
      state.deletedHistoryIds = {};
      state.category = "all";
      saveData({ markBuyCategoriesChanged: true, markChangeCategoriesChanged: hasChangeCats });
      renderCategoriesSheet();
      render();
      showUndoToast(`Imported ${normalized.items.length} items`);
    } catch {
      showUndoToast("Could not read JSON file", false);
    }
  };
  reader.readAsText(file);
}

// ==========================================
// Private GitHub Gist Sync + Merge Engine
// ==========================================

function mergeTombstoneMaps(a, b) {
  const merged = {};
  [a, b].forEach((src) => {
    if (!src || typeof src !== "object") return;
    Object.keys(src).forEach((key) => {
      const ts = src[key];
      if (typeof ts !== "string") return;
      if (!merged[key] || ts > merged[key]) {
        merged[key] = ts;
      }
    });
  });
  return pruneTombstones(merged);
}

function mergeCategoryLists(localCats, remoteCats, localTime, remoteTime, deletedMap, fallbackList) {
  const lTime = localTime || "";
  const rTime = remoteTime || "";

  if (!lTime && rTime) {
    return remoteCats.filter((c) => {
      const delAt = deletedMap[c.id] || "";
      return !(delAt && delAt >= (c.updatedAt || ""));
    });
  }
  if (lTime && !rTime) {
    return localCats.filter((c) => {
      const delAt = deletedMap[c.id] || "";
      return !(delAt && delAt >= (c.updatedAt || ""));
    });
  }

  const remoteNewer = rTime > lTime;
  const primary = remoteNewer ? remoteCats : localCats;
  const secondary = remoteNewer ? localCats : remoteCats;

  const seen = new Set();
  const merged = [];
  [...primary, ...secondary].forEach((cat) => {
    if (!cat || seen.has(cat.id)) return;
    const delAt = deletedMap[cat.id] || "";
    const catTs = cat.updatedAt || "";
    if (delAt && delAt >= catTs) return;
    seen.add(cat.id);
    merged.push({ ...cat });
  });

  if (!merged.length) {
    merged.push({ ...fallbackList[0], updatedAt: nowISO() });
  }
  return merged;
}

function mergeAppData(localRaw, remoteRaw) {
  const local = normalizePayload(localRaw);
  const remote = normalizePayload(remoteRaw);

  const localUntouched =
    !local.updatedAt && !local.categoriesUpdatedAt && !local.changeCategoriesUpdatedAt && local.items.length === 0;
  const remoteHasData = Boolean(
    remote.updatedAt || remote.categoriesUpdatedAt || remote.changeCategoriesUpdatedAt || remote.items.length > 0
  );
  if (localUntouched && remoteHasData) {
    return remote;
  }

  const remoteUntouched =
    !remote.updatedAt && !remote.categoriesUpdatedAt && !remote.changeCategoriesUpdatedAt && remote.items.length === 0;
  if (remoteUntouched) {
    return local;
  }

  const deletedItemIds = mergeTombstoneMaps(local.deletedItemIds, remote.deletedItemIds);
  const deletedCategoryIds = mergeTombstoneMaps(local.deletedCategoryIds, remote.deletedCategoryIds);
  const deletedChangeCategoryIds = mergeTombstoneMaps(local.deletedChangeCategoryIds, remote.deletedChangeCategoryIds);
  const deletedHistoryIds = mergeTombstoneMaps(local.deletedHistoryIds, remote.deletedHistoryIds);

  const mergedCategories = mergeCategoryLists(
    local.categories,
    remote.categories,
    local.categoriesUpdatedAt,
    remote.categoriesUpdatedAt,
    deletedCategoryIds,
    DEFAULT_CATEGORIES
  );
  const mergedChangeCategories = mergeCategoryLists(
    local.changeCategories,
    remote.changeCategories,
    local.changeCategoriesUpdatedAt,
    remote.changeCategoriesUpdatedAt,
    deletedChangeCategoryIds,
    DEFAULT_CHANGE_CATEGORIES
  );

  const validBuyCatIds = new Set(mergedCategories.map((c) => c.id));
  const fallbackBuyCatId = mergedCategories[0].id;
  const validChangeCatIds = new Set(mergedChangeCategories.map((c) => c.id));
  const fallbackChangeCatId = mergedChangeCategories[0].id;

  const localItemMap = new Map(local.items.map((i) => [i.id, i]));
  const remoteItemMap = new Map(remote.items.map((i) => [i.id, i]));
  const allItemIds = new Set([...localItemMap.keys(), ...remoteItemMap.keys()]);
  const mergedItems = [];

  allItemIds.forEach((id) => {
    const lItem = localItemMap.get(id);
    const rItem = remoteItemMap.get(id);
    const lTime = lItem ? (lItem.updatedAt || local.updatedAt || "") : "";
    const rTime = rItem ? (rItem.updatedAt || remote.updatedAt || "") : "";
    const newestTime = lTime > rTime ? lTime : rTime;
    const delAt = deletedItemIds[id] || "";

    if (delAt && delAt >= newestTime) return;

    const winner =
      rTime > lTime || (rTime === lTime && rItem && lItem && rItem.kind === "change" && lItem.kind !== "change")
        ? rItem
        : lItem;
    const kind = winner.kind === "change" ? "change" : "buy";
    const validIds = kind === "change" ? validChangeCatIds : validBuyCatIds;
    const fallbackId = kind === "change" ? fallbackChangeCatId : fallbackBuyCatId;

    const historyMap = new Map();
    [lItem, rItem].forEach((side) => {
      if (!side || !Array.isArray(side.history)) return;
      side.history.forEach((entry) => {
        if (!entry || !entry.id || deletedHistoryIds[entry.id]) return;
        if (!historyMap.has(entry.id)) {
          historyMap.set(entry.id, { id: entry.id, date: entry.date, note: entry.note || "" });
        }
      });
    });

    const history = Array.from(historyMap.values()).sort(
      (a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id)
    );

    mergedItems.push({
      id: winner.id,
      kind,
      name: winner.name,
      categoryId: validIds.has(winner.categoryId) ? winner.categoryId : fallbackId,
      isRecurring: Boolean(winner.isRecurring),
      needsAction: Boolean(winner.needsAction),
      needsBuying: Boolean(winner.needsAction),
      alertDays: parseAlertDays(winner.alertDays),
      manualAlert: Boolean(winner.manualAlert),
      note: winner.note || "",
      updatedAt: newestTime || nowISO(),
      history
    });
  });

  const updatedAt = [local.updatedAt, remote.updatedAt].filter(Boolean).sort().pop() || nowISO();
  const categoriesUpdatedAt =
    [local.categoriesUpdatedAt, remote.categoriesUpdatedAt].filter(Boolean).sort().pop() || updatedAt;
  const changeCategoriesUpdatedAt =
    [local.changeCategoriesUpdatedAt, remote.changeCategoriesUpdatedAt].filter(Boolean).sort().pop() || null;

  return {
    version: 2,
    updatedAt,
    categoriesUpdatedAt,
    changeCategoriesUpdatedAt,
    categories: mergedCategories,
    changeCategories: mergedChangeCategories,
    items: mergedItems,
    deletedItemIds,
    deletedCategoryIds,
    deletedChangeCategoryIds,
    deletedHistoryIds
  };
}

function canonicalPayloadString(payload) {
  return JSON.stringify({
    categories: payload.categories,
    changeCategories: payload.changeCategories,
    items: [...payload.items].sort((a, b) => a.id.localeCompare(b.id)),
    deletedItemIds: payload.deletedItemIds,
    deletedCategoryIds: payload.deletedCategoryIds,
    deletedChangeCategoryIds: payload.deletedChangeCategoryIds,
    deletedHistoryIds: payload.deletedHistoryIds
  });
}

async function githubFetch(path, token, options = {}) {
  const res = await fetch(`https://api.github.com${path}`, {
    ...options,
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "X-GitHub-Api-Version": "2022-11-28",
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...(options.headers || {})
    }
  });

  if (!res.ok) {
    let detail = "";
    try {
      const errJson = await res.json();
      detail = errJson && errJson.message ? errJson.message : "";
    } catch {
      // Ignore parse errors
    }
    const err = new Error(detail || `GitHub API error (${res.status})`);
    err.status = res.status;
    throw err;
  }

  return res.json();
}

async function findExistingSyncGist(token) {
  const gists = await githubFetch("/gists?per_page=50", token);
  const match = gists.find((g) => g && g.files && g.files[SYNC_FILENAME]);
  return match ? match.id : null;
}

async function fetchGistData(token, gistId) {
  const gist = await githubFetch(`/gists/${encodeURIComponent(gistId)}`, token);
  const file = gist && gist.files ? gist.files[SYNC_FILENAME] : null;
  if (!file) return null;
  let rawContent = file.content;
  if (file.truncated && file.raw_url) {
    const rawRes = await fetch(file.raw_url);
    if (!rawRes.ok) {
      throw new Error(`Failed to fetch Gist content (${rawRes.status})`);
    }
    rawContent = await rawRes.text();
  }
  return JSON.parse(rawContent);
}

async function createSyncGist(token, payload) {
  const created = await githubFetch("/gists", token, {
    method: "POST",
    body: JSON.stringify({
      description: SYNC_DESCRIPTION,
      public: false,
      files: {
        [SYNC_FILENAME]: {
          content: JSON.stringify(payload, null, 2)
        }
      }
    })
  });
  return created.id;
}

async function updateSyncGist(token, gistId, payload) {
  await githubFetch(`/gists/${encodeURIComponent(gistId)}`, token, {
    method: "PATCH",
    body: JSON.stringify({
      files: {
        [SYNC_FILENAME]: {
          content: JSON.stringify(payload, null, 2)
        }
      }
    })
  });
}

function schedulePush() {
  clearTimeout(state.sync.pushTimer);
  state.sync.pushTimer = setTimeout(() => {
    syncNow({ silent: true });
  }, 1200);
}

function formatSyncError(err) {
  if (err && (err.status === 401 || err.status === 403)) {
    return "Invalid or expired GitHub token, or missing 'gist' permission.";
  }
  if (err && err.status === 404) {
    return "Gist not found (404). Clear Gist ID to auto-find or create a new one.";
  }
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return "You appear to be offline. Changes will sync when back online.";
  }
  return err && err.message ? err.message : "Sync failed. Please check your connection.";
}

async function syncNow({ silent = false, forcePush = false } = {}) {
  const s = state.sync;
  if (!s.token) return false;

  if (typeof navigator !== "undefined" && !navigator.onLine) {
    s.status = "offline";
    renderSyncUI();
    return false;
  }

  if (s.inFlight) {
    s.rerunRequested = true;
    return false;
  }

  s.inFlight = true;
  s.rerunRequested = false;
  s.status = "syncing";
  s.error = "";
  s.lastAttemptAt = Date.now();
  renderSyncUI();

  try {
    let gistId = s.gistId.trim();
    if (!gistId) {
      gistId = (await findExistingSyncGist(s.token)) || "";
    }

    if (!gistId) {
      const payload = buildDataPayload();
      gistId = await createSyncGist(s.token, payload);
      s.gistId = gistId;
      state.updatedAt = payload.updatedAt;
      state.categoriesUpdatedAt = payload.categoriesUpdatedAt;
      state.changeCategoriesUpdatedAt = payload.changeCategoriesUpdatedAt;
      writeLocalDataOnly();
    } else {
      s.gistId = gistId;
      const remoteRaw = await fetchGistData(s.token, gistId);
      if (!remoteRaw) {
        await updateSyncGist(s.token, gistId, buildDataPayload());
      } else {
        const localPayload = {
          version: 2,
          updatedAt: state.updatedAt,
          categoriesUpdatedAt: state.categoriesUpdatedAt,
          changeCategoriesUpdatedAt: state.changeCategoriesUpdatedAt,
          categories: state.categories,
          changeCategories: state.changeCategories,
          items: state.items,
          deletedItemIds: state.deletedItemIds,
          deletedCategoryIds: state.deletedCategoryIds,
          deletedChangeCategoryIds: state.deletedChangeCategoryIds,
          deletedHistoryIds: state.deletedHistoryIds
        };
        const merged = mergeAppData(localPayload, remoteRaw);
        const remoteNorm = normalizePayload(remoteRaw);

        state.categories = merged.categories;
        state.changeCategories = merged.changeCategories;
        state.items = merged.items;
        state.updatedAt = merged.updatedAt;
        state.categoriesUpdatedAt = merged.categoriesUpdatedAt;
        state.changeCategoriesUpdatedAt = merged.changeCategoriesUpdatedAt;
        state.deletedItemIds = merged.deletedItemIds;
        state.deletedCategoryIds = merged.deletedCategoryIds;
        state.deletedChangeCategoryIds = merged.deletedChangeCategoryIds;
        state.deletedHistoryIds = merged.deletedHistoryIds;

        const filterKind = activeFilterKind();
        if (filterKind !== "all" && state.category !== "all" && !categoriesFor(filterKind).some((c) => c.id === state.category)) {
          state.category = "all";
        }
        writeLocalDataOnly();

        if (forcePush || s.dirty || canonicalPayloadString(merged) !== canonicalPayloadString(remoteNorm)) {
          await updateSyncGist(s.token, gistId, merged);
        }
      }
    }

    s.dirty = false;
    s.status = "synced";
    s.error = "";
    s.lastSyncedAt = nowISO();
    saveSyncConfig();
    render();
    if (state.selectedItemId) renderDetailSheet();
    const catSheet = document.getElementById("categories-sheet");
    if (catSheet && !catSheet.classList.contains("hidden")) renderCategoriesSheet();
    if (!silent) showUndoToast("Synced with GitHub Gist", false);
    return true;
  } catch (err) {
    s.status = "error";
    s.error = formatSyncError(err);
    saveSyncConfig();
    renderSyncUI();
    if (!silent) showUndoToast(s.error, false);
    return false;
  } finally {
    s.inFlight = false;
    renderSyncUI();
    if (s.rerunRequested) {
      s.rerunRequested = false;
      syncNow({ silent: true });
    }
  }
}

function setSyncFeedback(msg, kind = "") {
  const box = document.getElementById("sync-feedback");
  if (!box) return;
  box.textContent = msg;
  box.className = `sync-feedback ${kind ? `is-${kind}` : ""}`;
  box.classList.toggle("hidden", !msg);
}

function renderSyncSheetDetails() {
  const s = state.sync;
  const statusBox = document.getElementById("sync-status-box");
  const connectBtn = document.getElementById("sync-connect-btn");
  const disconnectBtn = document.getElementById("sync-disconnect-btn");
  if (!statusBox || !connectBtn || !disconnectBtn) return;

  if (!s.token) {
    statusBox.textContent = "Not connected. Data is currently stored on this device only.";
    connectBtn.textContent = "Connect & Sync";
    disconnectBtn.classList.add("hidden");
  } else {
    const lastText = s.lastSyncedAt
      ? `Last synced: ${new Date(s.lastSyncedAt).toLocaleString()}`
      : "Connected · Not synced yet";
    const gistText = s.gistId ? ` · Gist: ${s.gistId.slice(0, 8)}…` : "";
    statusBox.textContent = `${lastText}${gistText}`;
    connectBtn.textContent = s.inFlight ? "Syncing…" : "Save & Sync Now";
    disconnectBtn.classList.remove("hidden");
  }

  connectBtn.disabled = s.inFlight;
  if (s.error) {
    setSyncFeedback(s.error, "error");
  }
}

function openSyncSheet() {
  const s = state.sync;
  const tokenInput = document.getElementById("sync-token");
  tokenInput.value = s.token || "";
  tokenInput.type = "password";
  document.getElementById("toggle-token-vis").textContent = "Show";
  document.getElementById("sync-gist-id").value = s.gistId || "";
  setSyncFeedback(s.error || "", s.error ? "error" : "");
  document.getElementById("sync-sheet").classList.remove("hidden");
  renderSyncSheetDetails();
}

function closeSyncSheet() {
  document.getElementById("sync-sheet").classList.add("hidden");
}

// ==========================================
// Event Delegation & Bindings
// ==========================================

document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    state.tab = btn.dataset.tab;
    state.category = "all";
    state.multiSelectMode = false;
    state.selectedBatchIds = [];
    render();
  });
});

document.getElementById("toggle-search-btn").addEventListener("click", () => {
  state.searchOpen = !state.searchOpen;
  const row = document.getElementById("search-row");
  const btn = document.getElementById("toggle-search-btn");
  row.classList.toggle("hidden", !state.searchOpen);
  btn.classList.toggle("active", state.searchOpen);
  if (state.searchOpen) {
    document.getElementById("search-input").focus();
  } else {
    state.searchQuery = "";
    document.getElementById("search-input").value = "";
    document.getElementById("search-clear-btn").classList.add("hidden");
    render();
  }
});

document.getElementById("search-input").addEventListener("input", (e) => {
  state.searchQuery = e.target.value;
  document.getElementById("search-clear-btn").classList.toggle("hidden", !state.searchQuery);
  render();
});

document.getElementById("search-clear-btn").addEventListener("click", () => {
  state.searchQuery = "";
  document.getElementById("search-input").value = "";
  document.getElementById("search-clear-btn").classList.add("hidden");
  document.getElementById("search-input").focus();
  render();
});

document.getElementById("category-bar").addEventListener("click", (e) => {
  const filterBtn = e.target.closest("[data-cat-filter]");
  if (filterBtn) {
    state.category = filterBtn.dataset.catFilter;
    render();
    return;
  }
  if (e.target.closest("[data-open-categories]")) {
    openCategoriesSheet();
  }
});

document.getElementById("app-body").addEventListener("click", (e) => {
  const allKindBtn = e.target.closest("[data-all-kind]");
  if (allKindBtn) {
    state.allItemsKind = allKindBtn.dataset.allKind;
    state.category = "all";
    render();
    return;
  }
  const histKindBtn = e.target.closest("[data-history-kind]");
  if (histKindBtn) {
    state.historyKind = histKindBtn.dataset.historyKind;
    state.category = "all";
    render();
    return;
  }
  const actionBtn = e.target.closest("[data-action-id]");
  if (actionBtn) {
    openActionSheet(actionBtn.dataset.actionId);
    return;
  }
  const batchToggleRow = e.target.closest("[data-batch-toggle]");
  if (batchToggleRow) {
    const id = batchToggleRow.dataset.batchToggle;
    const idx = state.selectedBatchIds.indexOf(id);
    if (idx >= 0) {
      state.selectedBatchIds.splice(idx, 1);
    } else {
      state.selectedBatchIds.push(id);
    }
    render();
    return;
  }
  if (e.target.closest("[data-batch-switch-ai]")) {
    openBatchSheet("ai");
    return;
  }
  if (e.target.closest("[data-batch-exit-select]")) {
    exitMultiSelectMode();
    return;
  }
  const toggleNeedBtn = e.target.closest("[data-toggle-need]");
  if (toggleNeedBtn) {
    const item = state.items.find((i) => i.id === toggleNeedBtn.dataset.toggleNeed);
    if (item) {
      item.needsAction = !item.needsAction;
      item.updatedAt = nowISO();
      saveData();
      render();
    }
    return;
  }
  const groupBtn = e.target.closest("[data-toggle-group]");
  if (groupBtn) {
    const key = groupBtn.dataset.groupKey;
    const catId = groupBtn.dataset.toggleGroup;
    if (!state.collapsed[key]) state.collapsed[key] = {};
    state.collapsed[key][catId] = !state.collapsed[key][catId];
    render();
    return;
  }
  if (e.target.closest("#empty-add-btn")) {
    openAddSheet();
    return;
  }
  const card = e.target.closest("[data-open-detail]");
  if (card) {
    openDetail(card.dataset.openDetail);
  }
});

document.getElementById("detail-content").addEventListener("click", (e) => {
  const item = state.items.find((i) => i.id === state.selectedItemId);
  if (!item) return;

  if (e.target.closest("#detail-done-btn")) {
    closeDetail();
    return;
  }
  if (e.target.closest("#detail-start-edit")) {
    state.detailEditing = true;
    state.detailEditRecurring = item.isRecurring;
    state.detailConfirmDelete = false;
    renderDetailSheet();
    return;
  }
  if (e.target.closest("#detail-cancel-edit")) {
    state.detailEditing = false;
    state.detailConfirmDelete = false;
    renderDetailSheet();
    return;
  }
  if (e.target.closest("#edit-type-onetime")) {
    state.detailEditRecurring = false;
    renderDetailSheet();
    return;
  }
  if (e.target.closest("#edit-type-recurring")) {
    state.detailEditRecurring = true;
    renderDetailSheet();
    return;
  }
  if (e.target.closest("#detail-delete-ask")) {
    state.detailConfirmDelete = true;
    renderDetailSheet();
    return;
  }
  if (e.target.closest("#detail-delete-cancel")) {
    state.detailConfirmDelete = false;
    renderDetailSheet();
    return;
  }
  if (e.target.closest("#detail-delete-confirm")) {
    const ts = nowISO();
    state.undoSnapshot = {
      categories: structuredClone(state.categories),
      changeCategories: structuredClone(state.changeCategories),
      items: structuredClone(state.items),
      deletedItemIds: structuredClone(state.deletedItemIds),
      deletedCategoryIds: structuredClone(state.deletedCategoryIds),
      deletedChangeCategoryIds: structuredClone(state.deletedChangeCategoryIds),
      deletedHistoryIds: structuredClone(state.deletedHistoryIds)
    };
    const deletedName = item.name;
    state.deletedItemIds[item.id] = ts;
    state.items = state.items.filter((i) => i.id !== item.id);
    saveData();
    closeDetail();
    render();
    showUndoToast(`Deleted "${deletedName}"`);
    return;
  }
  if (e.target.closest("#detail-toggle-alert")) {
    const ts = nowISO();
    state.undoSnapshot = {
      categories: structuredClone(state.categories),
      changeCategories: structuredClone(state.changeCategories),
      items: structuredClone(state.items),
      deletedItemIds: structuredClone(state.deletedItemIds),
      deletedCategoryIds: structuredClone(state.deletedCategoryIds),
      deletedChangeCategoryIds: structuredClone(state.deletedChangeCategoryIds),
      deletedHistoryIds: structuredClone(state.deletedHistoryIds)
    };
    item.manualAlert = !item.manualAlert;
    item.updatedAt = ts;
    saveData();
    renderDetailSheet();
    render();
    showUndoToast(item.manualAlert ? `Alert enabled for "${item.name}"` : `Alert cleared for "${item.name}"`);
    return;
  }
  if (e.target.closest("#detail-toggle-need")) {
    item.needsAction = !item.needsAction;
    item.updatedAt = nowISO();
    saveData();
    renderDetailSheet();
    render();
    return;
  }
  if (e.target.closest("#detail-record-action")) {
    openActionSheet(item.id);
    return;
  }
  const delHistBtn = e.target.closest("[data-delete-history]");
  if (delHistBtn) {
    const ts = nowISO();
    state.undoSnapshot = {
      categories: structuredClone(state.categories),
      changeCategories: structuredClone(state.changeCategories),
      items: structuredClone(state.items),
      deletedItemIds: structuredClone(state.deletedItemIds),
      deletedCategoryIds: structuredClone(state.deletedCategoryIds),
      deletedChangeCategoryIds: structuredClone(state.deletedChangeCategoryIds),
      deletedHistoryIds: structuredClone(state.deletedHistoryIds)
    };
    const entryId = delHistBtn.dataset.deleteHistory;
    state.deletedHistoryIds[entryId] = ts;
    item.history = item.history.filter((h) => h.id !== entryId);
    item.updatedAt = ts;
    saveData();
    renderDetailSheet();
    render();
    showUndoToast("Removed history entry");
  }
});

document.getElementById("detail-content").addEventListener("submit", (e) => {
  if (e.target.id !== "detail-edit-form") return;
  e.preventDefault();
  const item = state.items.find((i) => i.id === state.selectedItemId);
  if (!item) return;

  const newName = document.getElementById("edit-item-name").value.trim();
  if (!newName) return;
  item.name = newName;
  item.categoryId = document.getElementById("edit-item-category").value;
  item.isRecurring = state.detailEditRecurring;
  if (item.isRecurring) item.needsAction = true;
  item.alertDays = parseAlertDays(document.getElementById("edit-item-alert-days").value);
  item.note = document.getElementById("edit-item-note").value.trim();
  item.updatedAt = nowISO();

  state.detailEditing = false;
  saveData();
  renderDetailSheet();
  render();
});

document.getElementById("categories-sheet").addEventListener("click", (e) => {
  const kind = state.manageKind;
  const list = categoriesFor(kind);
  const saveFlag = kind === "change" ? { markChangeCategoriesChanged: true } : { markBuyCategoriesChanged: true };

  const swatch = e.target.closest("[data-swatch-action]");
  if (swatch) {
    const action = swatch.dataset.swatchAction;
    const color = swatch.dataset.color;
    if (action === "new-cat") {
      state.newCategoryColor = color;
      document.getElementById("cat-new-swatches").innerHTML = renderSwatches(color, "new-cat");
    } else if (action === "edit-cat") {
      state.editingCategoryColor = color;
      const box = document.getElementById("cat-edit-swatches");
      if (box) box.innerHTML = renderSwatches(color, "edit-cat");
    }
    return;
  }

  const moveBtn = e.target.closest("[data-cat-move]");
  if (moveBtn && !moveBtn.disabled) {
    const id = moveBtn.dataset.catMove;
    const delta = Number(moveBtn.dataset.delta);
    const idx = list.findIndex((c) => c.id === id);
    const nextIdx = idx + delta;
    if (idx >= 0 && nextIdx >= 0 && nextIdx < list.length) {
      const [moved] = list.splice(idx, 1);
      list.splice(nextIdx, 0, moved);
      saveData(saveFlag);
      renderCategoriesSheet();
      render();
    }
    return;
  }

  const editBtn = e.target.closest("[data-cat-edit]");
  if (editBtn) {
    const cat = getCategory(kind, editBtn.dataset.catEdit);
    if (cat) {
      state.deletingCategoryId = null;
      state.editingCategoryId = cat.id;
      state.editingCategoryColor = cat.color;
      renderCategoriesSheet();
      const input = document.getElementById(`cat-edit-input-${cat.id}`);
      if (input) input.focus();
    }
    return;
  }

  if (e.target.closest("[data-cat-edit-cancel]")) {
    state.editingCategoryId = null;
    renderCategoriesSheet();
    return;
  }

  const saveBtn = e.target.closest("[data-cat-edit-save]");
  if (saveBtn) {
    const catId = saveBtn.dataset.catEditSave;
    const input = document.getElementById(`cat-edit-input-${catId}`);
    const trimmed = input ? input.value.trim() : "";
    if (!trimmed) return;
    const cat = list.find((c) => c.id === catId);
    if (cat) {
      cat.name = trimmed;
      cat.color = state.editingCategoryColor;
      cat.updatedAt = nowISO();
      state.editingCategoryId = null;
      saveData(saveFlag);
      renderCategoriesSheet();
      render();
    }
    return;
  }

  const delBtn = e.target.closest("[data-cat-delete]");
  if (delBtn && !delBtn.disabled) {
    const catId = delBtn.dataset.catDelete;
    if (list.length <= 1) return;
    const count = state.items.filter((i) => i.kind === kind && i.categoryId === catId).length;
    if (count === 0) {
      deletedCategoryMapFor(kind)[catId] = nowISO();
      setCategoriesFor(kind, list.filter((c) => c.id !== catId));
      if (state.category === catId) state.category = "all";
      saveData(saveFlag);
      renderCategoriesSheet();
      render();
    } else {
      state.editingCategoryId = null;
      state.deletingCategoryId = catId;
      renderCategoriesSheet();
    }
    return;
  }

  if (e.target.closest("[data-cat-del-cancel]")) {
    state.deletingCategoryId = null;
    renderCategoriesSheet();
    return;
  }

  const confirmDelBtn = e.target.closest("[data-cat-del-confirm]");
  if (confirmDelBtn) {
    const catId = confirmDelBtn.dataset.catDelConfirm;
    if (list.length <= 1) return;
    const ts = nowISO();
    const select = document.getElementById(`cat-reassign-${catId}`);
    const targetId = select ? select.value : list.find((c) => c.id !== catId).id;
    state.items.forEach((item) => {
      if (item.kind === kind && item.categoryId === catId) {
        item.categoryId = targetId;
        item.updatedAt = ts;
      }
    });
    deletedCategoryMapFor(kind)[catId] = ts;
    setCategoriesFor(kind, list.filter((c) => c.id !== catId));
    if (state.category === catId) state.category = "all";
    state.deletingCategoryId = null;
    saveData(saveFlag);
    renderCategoriesSheet();
    render();
  }
});

document.getElementById("inline-cat-swatches").addEventListener("click", (e) => {
  const swatch = e.target.closest("[data-swatch-action='inline-cat']");
  if (!swatch) return;
  state.inlineCategoryColor = swatch.dataset.color;
  document.getElementById("inline-cat-swatches").innerHTML = renderSwatches(state.inlineCategoryColor, "inline-cat");
});

document.getElementById("undo-btn").addEventListener("click", undoLastAction);
document.getElementById("open-add-btn").addEventListener("click", openAddSheet);
document.getElementById("close-add-btn").addEventListener("click", closeAddSheet);
document.getElementById("open-categories-btn").addEventListener("click", openCategoriesSheet);
document.getElementById("close-categories-btn").addEventListener("click", closeCategoriesSheet);
document.getElementById("close-action-btn").addEventListener("click", closeActionSheet);
document.getElementById("cancel-action-btn").addEventListener("click", closeActionSheet);
document.getElementById("type-onetime-btn").addEventListener("click", () => setAddType(false));
document.getElementById("type-recurring-btn").addEventListener("click", () => setAddType(true));

document.getElementById("toggle-inline-cat-btn").addEventListener("click", () => {
  const box = document.getElementById("inline-cat-box");
  box.classList.toggle("hidden");
  if (!box.classList.contains("hidden")) {
    document.getElementById("inline-cat-swatches").innerHTML = renderSwatches(state.inlineCategoryColor, "inline-cat");
    document.getElementById("inline-cat-name").focus();
  }
});

document.getElementById("inline-cat-create-btn").addEventListener("click", () => {
  const input = document.getElementById("inline-cat-name");
  const name = input.value.trim();
  if (!name) return;
  const kind = state.addKind;
  const newCat = {
    id: makeId("cat"),
    name,
    color: state.inlineCategoryColor,
    updatedAt: nowISO()
  };
  categoriesFor(kind).push(newCat);
  saveData(kind === "change" ? { markChangeCategoriesChanged: true } : { markBuyCategoriesChanged: true });
  populateCategorySelect("new-category", kind, newCat.id);
  input.value = "";
  document.getElementById("inline-cat-box").classList.add("hidden");
  render();
});

document.getElementById("cat-add-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const input = document.getElementById("cat-new-name");
  const name = input.value.trim();
  if (!name) return;
  const kind = state.manageKind;
  categoriesFor(kind).push({
    id: makeId("cat"),
    name,
    color: state.newCategoryColor,
    updatedAt: nowISO()
  });
  input.value = "";
  saveData(kind === "change" ? { markChangeCategoriesChanged: true } : { markBuyCategoriesChanged: true });
  renderCategoriesSheet();
  render();
});

document.getElementById("action-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const item = state.items.find((x) => x.id === state.actionItemId);
  if (!item) return;

  const date = document.getElementById("action-date").value || todayISO();
  const note = document.getElementById("action-note").value.trim();
  const alertDays = parseAlertDays(document.getElementById("action-alert-days").value);

  state.undoSnapshot = {
    categories: structuredClone(state.categories),
    changeCategories: structuredClone(state.changeCategories),
    items: structuredClone(state.items),
    deletedItemIds: structuredClone(state.deletedItemIds),
    deletedCategoryIds: structuredClone(state.deletedCategoryIds),
    deletedChangeCategoryIds: structuredClone(state.deletedChangeCategoryIds),
    deletedHistoryIds: structuredClone(state.deletedHistoryIds)
  };
  item.history.push({ id: makeId("h"), date, note });
  item.history.sort((a, b) => b.date.localeCompare(a.date));
  item.note = note;
  item.alertDays = alertDays;
  item.manualAlert = false;
  item.needsAction = item.isRecurring ? true : false;
  item.updatedAt = nowISO();

  saveData();
  closeActionSheet();
  if (state.selectedItemId === item.id) renderDetailSheet();
  render();
  showUndoToast(`${actionVerb(item.kind)} "${item.name}" · ${formatDate(date)}`);
});

document.getElementById("add-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const name = document.getElementById("new-name").value.trim();
  if (!name) return;
  const kind = state.addKind;
  const categoryId = document.getElementById("new-category").value;
  const alertDays = parseAlertDays(document.getElementById("new-alert-days").value);
  const note = document.getElementById("new-note").value.trim();

  state.items.unshift({
    id: makeId("item"),
    kind,
    name,
    categoryId,
    isRecurring: state.addRecurring,
    needsAction: true,
    alertDays,
    manualAlert: false,
    note,
    updatedAt: nowISO(),
    history: []
  });

  state.tab = kind === "change" ? "to-change" : "to-buy";
  state.category = "all";
  saveData();
  closeAddSheet();
  render();
});

document.getElementById("export-btn").addEventListener("click", exportBackup);
document.getElementById("import-btn").addEventListener("click", () => {
  document.getElementById("import-file-input").click();
});
document.getElementById("import-file-input").addEventListener("change", (e) => {
  const file = e.target.files && e.target.files[0];
  handleImportFile(file);
  e.target.value = "";
});

document.getElementById("sync-status-btn").addEventListener("click", openSyncSheet);
document.getElementById("sort-btn").addEventListener("click", () => {
  const idx = SORT_MODES.indexOf(state.sortBy);
  state.sortBy = SORT_MODES[(idx + 1) % SORT_MODES.length];
  saveSortMode();
  render();
});
document.getElementById("open-sync-from-manage").addEventListener("click", openSyncSheet);
document.getElementById("close-sync-btn").addEventListener("click", closeSyncSheet);

document.getElementById("toggle-token-vis").addEventListener("click", () => {
  const input = document.getElementById("sync-token");
  const btn = document.getElementById("toggle-token-vis");
  const showing = input.type === "text";
  input.type = showing ? "password" : "text";
  btn.textContent = showing ? "Show" : "Hide";
});

document.getElementById("sync-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const token = document.getElementById("sync-token").value.trim();
  const gistId = document.getElementById("sync-gist-id").value.trim();
  if (!token) {
    setSyncFeedback("Please paste your GitHub Personal Access Token.", "error");
    return;
  }

  state.sync.token = token;
  state.sync.gistId = gistId;
  state.sync.error = "";
  saveSyncConfig();
  setSyncFeedback("Connecting & syncing…");
  renderSyncSheetDetails();

  const ok = await syncNow({ silent: true, forcePush: false });
  if (ok) {
    document.getElementById("sync-gist-id").value = state.sync.gistId;
    setSyncFeedback("Synced! Your data is backed up in your private GitHub Gist.", "ok");
    renderSyncSheetDetails();
  } else {
    renderSyncSheetDetails();
  }
});

document.getElementById("sync-disconnect-btn").addEventListener("click", () => {
  clearTimeout(state.sync.pushTimer);
  state.sync.token = "";
  state.sync.gistId = "";
  state.sync.lastSyncedAt = null;
  state.sync.dirty = false;
  state.sync.status = "unconfigured";
  state.sync.error = "";
  saveSyncConfig();
  document.getElementById("sync-token").value = "";
  document.getElementById("sync-gist-id").value = "";
  setSyncFeedback("Disconnected from this device. Your local items were kept.", "");
  renderSyncSheetDetails();
  renderSyncUI();
});

document.getElementById("open-batch-btn").addEventListener("click", () => {
  if (state.multiSelectMode) {
    exitMultiSelectMode();
  } else {
    openBatchSheet("ai");
  }
});
document.getElementById("close-batch-btn").addEventListener("click", closeBatchSheet);
document.getElementById("batch-mode-ai-btn").addEventListener("click", () => openBatchSheet("ai"));
document.getElementById("batch-mode-select-btn").addEventListener("click", enterMultiSelectMode);
document.getElementById("multi-select-clear-btn").addEventListener("click", () => {
  state.selectedBatchIds = [];
  render();
});
document.getElementById("multi-select-cancel-btn").addEventListener("click", exitMultiSelectMode);
document.getElementById("multi-select-alert-btn").addEventListener("click", toggleSelectedBatchAlerts);
document.getElementById("multi-select-confirm-btn").addEventListener("click", openMultiSelectConfirmSheet);

document.getElementById("toggle-ai-config-btn").addEventListener("click", () => {
  document.getElementById("ai-config-box").classList.toggle("hidden");
});
document.getElementById("toggle-ai-key-vis").addEventListener("click", () => {
  const input = document.getElementById("ai-api-key");
  const btn = document.getElementById("toggle-ai-key-vis");
  const showing = input.type === "text";
  input.type = showing ? "password" : "text";
  btn.textContent = showing ? "Show" : "Hide";
});
document.getElementById("ai-key-save-btn").addEventListener("click", () => {
  state.ai.apiKey = document.getElementById("ai-api-key").value.trim();
  saveAiConfig();
  renderAiKeyStatus();
  document.getElementById("ai-config-box").classList.add("hidden");
  setBatchAiFeedback(state.ai.apiKey ? "Gemini API key saved on this device." : "Cleared API key; using local match.", state.ai.apiKey ? "ok" : "");
});
document.getElementById("ai-key-clear-btn").addEventListener("click", () => {
  state.ai.apiKey = "";
  document.getElementById("ai-api-key").value = "";
  saveAiConfig();
  renderAiKeyStatus();
  setBatchAiFeedback("Removed Gemini API key; using local match.");
});
document.getElementById("ai-clear-input-btn").addEventListener("click", () => {
  document.getElementById("ai-batch-input").value = "";
  state.batchDraft = null;
  setBatchAiFeedback("");
  renderBatchPreview();
  document.getElementById("ai-batch-input").focus();
});
document.getElementById("ai-parse-btn").addEventListener("click", async () => {
  const rawText = document.getElementById("ai-batch-input").value.trim();
  if (!rawText) {
    setBatchAiFeedback("Type or paste what you bought or changed first.", "error");
    return;
  }
  const parseBtn = document.getElementById("ai-parse-btn");
  if (state.ai.apiKey) {
    state.ai.inFlight = true;
    parseBtn.disabled = true;
    parseBtn.textContent = "Parsing…";
    setBatchAiFeedback("Matching items with Gemini AI…");
    try {
      state.batchDraft = await parseBatchWithGemini(rawText);
      setBatchAiFeedback(`Matched ${state.batchDraft.entries.length} ${state.batchDraft.entries.length === 1 ? "item" : "items"} via Gemini AI.`, "ok");
    } catch (err) {
      state.batchDraft = parseBatchLocally(rawText);
      setBatchAiFeedback(`Gemini failed (${err.message}); used local match instead.`, "error");
    } finally {
      state.ai.inFlight = false;
      parseBtn.disabled = false;
      parseBtn.textContent = "Parse";
    }
  } else {
    state.batchDraft = parseBatchLocally(rawText);
    setBatchAiFeedback(
      state.batchDraft.entries.length
        ? `Matched ${state.batchDraft.entries.length} ${state.batchDraft.entries.length === 1 ? "item" : "items"} locally.`
        : "No close local matches found.",
      state.batchDraft.entries.length ? "ok" : ""
    );
  }
  renderBatchPreview();
});

document.getElementById("batch-preview-area").addEventListener("click", (e) => {
  const toggleBtn = e.target.closest("[data-batch-draft-toggle]");
  if (toggleBtn && state.batchDraft) {
    const id = toggleBtn.dataset.batchDraftToggle;
    const entry = state.batchDraft.entries.find((item) => item.itemId === id);
    if (entry) {
      entry.checked = !entry.checked;
      renderBatchPreview();
    }
    return;
  }
  if (e.target.closest("#batch-back-btn")) {
    if (state.batchDraft) {
      state.selectedBatchIds = state.batchDraft.entries.filter((item) => item.checked).map((item) => item.itemId);
    }
    closeBatchSheet();
    state.multiSelectMode = true;
    render();
    return;
  }
  if (e.target.closest("#batch-commit-btn")) {
    commitBatchLog();
  }
});

document.getElementById("batch-preview-area").addEventListener("input", (e) => {
  const field = e.target.dataset && e.target.dataset.batchField;
  if (field && state.batchDraft) {
    state.batchDraft[field] = e.target.value;
  }
});

document.getElementById("batch-preview-area").addEventListener("change", (e) => {
  const field = e.target.dataset && e.target.dataset.batchField;
  if (field && state.batchDraft) {
    state.batchDraft[field] = e.target.value;
  }
});

["detail-sheet", "categories-sheet", "action-sheet", "add-sheet", "sync-sheet", "batch-sheet"].forEach((sheetId) => {
  document.getElementById(sheetId).addEventListener("click", (e) => {
    if (e.target.id !== sheetId) return;
    if (sheetId === "detail-sheet") closeDetail();
    if (sheetId === "categories-sheet") closeCategoriesSheet();
    if (sheetId === "action-sheet") closeActionSheet();
    if (sheetId === "add-sheet") closeAddSheet();
    if (sheetId === "sync-sheet") closeSyncSheet();
    if (sheetId === "batch-sheet") closeBatchSheet();
  });
});

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && state.sync.token) {
    if (Date.now() - state.sync.lastAttemptAt > 10000) {
      syncNow({ silent: true });
    }
  }
});

window.addEventListener("online", () => {
  renderSyncUI();
  if (state.sync.token) syncNow({ silent: true });
});

window.addEventListener("offline", () => {
  renderSyncUI();
});

let swReg = null;
let lastSwUpdateCheck = 0;

if ("serviceWorker" in navigator) {
  let refreshing = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (refreshing) return;
    refreshing = true;
    window.location.reload();
  });

  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("./sw.js")
      .then((reg) => {
        swReg = reg;
        reg.update().catch(() => {});
      })
      .catch(() => {});
  });

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && swReg && Date.now() - lastSwUpdateCheck > 60000) {
      lastSwUpdateCheck = Date.now();
      swReg.update().catch(() => {});
    }
  });
}

render();
if (state.sync.token) {
  syncNow({ silent: true });
}
