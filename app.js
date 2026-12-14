const STORAGE_KEY = "things_to_buy_v1";
const SYNC_STORAGE_KEY = "things_to_buy_sync_v1";
const SYNC_FILENAME = "things-to-buy-data.json";
const SYNC_DESCRIPTION = "Things to Buy App — Private Sync Data";
const TOMBSTONE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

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
  { id: "alice", name: "Alice", color: "blue" },
  { id: "ellyn", name: "Ellyn", color: "pink" },
  { id: "clothing", name: "Clothing", color: "purple" },
  { id: "pharmacy", name: "Pharmacy / Mannings", color: "teal" },
  { id: "hktvmall", name: "HKTVmall", color: "orange" },
  { id: "supermarket", name: "Supermarket", color: "green" },
  { id: "ikea", name: "Ikea", color: "indigo" },
  { id: "homegoods", name: "家品", color: "blue" },
  { id: "electronics", name: "電器", color: "red" },
  { id: "stationery", name: "文房", color: "purple" }
];

function todayISO() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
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

function normalizePayload(raw, fallbackTime) {
  const defaultTs = fallbackTime || nowISO();
  const categoriesUpdatedAt = typeof raw?.categoriesUpdatedAt === "string" ? raw.categoriesUpdatedAt : (raw?.updatedAt || null);
  const updatedAt = typeof raw?.updatedAt === "string" ? raw.updatedAt : null;

  const categories = Array.isArray(raw?.categories)
    ? raw.categories
        .filter((c) => c && typeof c.id === "string" && typeof c.name === "string")
        .map((c) => ({
          id: c.id,
          name: c.name,
          color: CATEGORY_COLORS[c.color] ? c.color : "blue",
          updatedAt: typeof c.updatedAt === "string" ? c.updatedAt : (categoriesUpdatedAt || defaultTs)
        }))
    : [];

  const validCatIds = new Set(categories.map((c) => c.id));
  const fallbackCatId = categories[0]?.id || DEFAULT_CATEGORIES[0].id;

  const items = Array.isArray(raw?.items)
    ? raw.items
        .filter((i) => i && typeof i.id === "string" && typeof i.name === "string" && !i.id.startsWith("sample-"))
        .map((i) => ({
          id: i.id,
          name: i.name,
          categoryId: validCatIds.has(i.categoryId) ? i.categoryId : fallbackCatId,
          isRecurring: Boolean(i.isRecurring),
          needsBuying: Boolean(i.needsBuying),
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
        }))
    : [];

  return {
    version: 1,
    updatedAt,
    categoriesUpdatedAt,
    categories,
    items,
    deletedItemIds: pruneTombstones(raw?.deletedItemIds),
    deletedCategoryIds: pruneTombstones(raw?.deletedCategoryIds),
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

const persisted = loadPersistedData();
const persistedSync = loadSyncConfig();

const state = {
  tab: "to-buy",
  category: "all",
  searchOpen: false,
  searchQuery: "",
  categories: persisted ? persisted.categories : structuredClone(DEFAULT_CATEGORIES),
  items: persisted ? persisted.items : [],
  updatedAt: persisted ? persisted.updatedAt : null,
  categoriesUpdatedAt: persisted ? persisted.categoriesUpdatedAt : null,
  deletedItemIds: persisted ? persisted.deletedItemIds : {},
  deletedCategoryIds: persisted ? persisted.deletedCategoryIds : {},
  deletedHistoryIds: persisted ? persisted.deletedHistoryIds : {},
  collapsed: { "to-buy": {}, "all-items": {} },
  selectedItemId: null,
  detailEditing: false,
  detailEditRecurring: false,
  detailConfirmDelete: false,
  boughtItemId: null,
  addRecurring: false,
  editingCategoryId: null,
  editingCategoryColor: "blue",
  deletingCategoryId: null,
  newCategoryColor: "blue",
  inlineCategoryColor: "blue",
  undoSnapshot: null,
  undoTimer: null,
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
    version: 1,
    updatedAt: state.updatedAt || nowISO(),
    categoriesUpdatedAt: state.categoriesUpdatedAt || state.updatedAt || nowISO(),
    categories: state.categories,
    items: state.items,
    deletedItemIds: pruneTombstones(state.deletedItemIds),
    deletedCategoryIds: pruneTombstones(state.deletedCategoryIds),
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

function saveData({ markCategoriesChanged = false, skipSync = false } = {}) {
  const ts = nowISO();
  state.updatedAt = ts;
  if (markCategoriesChanged || !state.categoriesUpdatedAt) {
    state.categoriesUpdatedAt = ts;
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

const PURCHASED_SVG = `
  <svg class="purchased-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-label="Purchased">
    <title>Purchased</title>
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

function getCategory(id) {
  return state.categories.find((c) => c.id === id) || state.categories[0];
}

function categoryName(id) {
  const cat = getCategory(id);
  return cat ? cat.name : "Uncategorized";
}

function categoryRgbVar(id) {
  const cat = getCategory(id);
  const key = cat && CATEGORY_COLORS[cat.color] ? cat.color : "blue";
  return `var(${CATEGORY_COLORS[key]})`;
}

function parseISO(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function diffDays(fromISO, toISO) {
  return Math.round((parseISO(toISO) - parseISO(fromISO)) / 86400000);
}

function formatDate(iso) {
  if (!iso) return "Never bought";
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
  if (!iso) return "Never bought";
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

function lastPurchaseDate(item) {
  return item.history.length ? item.history[0].date : null;
}

function compareByOldestLastBought(a, b) {
  const aLast = lastPurchaseDate(a);
  const bLast = lastPurchaseDate(b);
  if (!aLast && bLast) return -1;
  if (aLast && !bLast) return 1;
  if (aLast && bLast && aLast !== bLast) return aLast.localeCompare(bLast);
  return a.name.localeCompare(b.name);
}

function matchesSearch(item, extraNote) {
  const q = state.searchQuery.trim().toLowerCase();
  if (!q) return true;
  const hay = `${item.name} ${categoryName(item.categoryId)} ${item.note || ""} ${extraNote || ""}`.toLowerCase();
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

function populateCategorySelect(selectId, selectedId) {
  const select = document.getElementById(selectId);
  if (!select) return;
  const current = selectedId || select.value;
  select.innerHTML = state.categories
    .map((cat) => `<option value="${escapeHTML(cat.id)}">${escapeHTML(cat.name)}</option>`)
    .join("");
  if (state.categories.some((c) => c.id === current)) {
    select.value = current;
  } else if (state.categories.length) {
    select.value = state.categories[0].id;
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
  const toBuyCount = state.items.filter((i) => i.needsBuying).length;
  const badge = document.getElementById("to-buy-badge");
  badge.textContent = toBuyCount;
  badge.classList.toggle("hidden", toBuyCount === 0);

  const titleEl = document.getElementById("screen-title");
  const subEl = document.getElementById("screen-subtitle");

  if (state.tab === "to-buy") {
    titleEl.textContent = "To Buy";
    subEl.textContent = `${formatHeaderToday()} · ${toBuyCount} ${toBuyCount === 1 ? "item" : "items"}`;
  } else if (state.tab === "all-items") {
    titleEl.textContent = "All Items";
    subEl.textContent = `${state.items.length} ${state.items.length === 1 ? "item" : "items"} · ${state.categories.length} categories`;
  } else {
    const totalBuys = state.items.reduce((sum, i) => sum + i.history.length, 0);
    titleEl.textContent = "Purchase History";
    subEl.textContent = `${totalBuys} logged ${totalBuys === 1 ? "purchase" : "purchases"}`;
  }

  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.tab === state.tab);
  });

  renderSyncUI();
}

function renderCategoryBar() {
  const bar = document.getElementById("category-bar");
  const allCount = state.items.filter((i) => (state.tab === "to-buy" ? i.needsBuying : true)).length;
  const pills = [
    `<button type="button" data-cat-filter="all" class="cat-pill ${state.category === "all" ? "active" : ""}">
      All <span class="count">${allCount}</span>
    </button>`
  ];

  state.categories.forEach((cat) => {
    const count = state.items.filter(
      (i) => i.categoryId === cat.id && (state.tab === "to-buy" ? i.needsBuying : true)
    ).length;
    pills.push(`
      <button type="button" data-cat-filter="${escapeHTML(cat.id)}" class="cat-pill ${state.category === cat.id ? "active" : ""}">
        ${escapeHTML(cat.name)} <span class="count">${count}</span>
      </button>
    `);
  });

  pills.push(`
    <button type="button" data-open-categories="true" class="cat-pill edit-pill">Edit</button>
  `);

  bar.innerHTML = pills.join("");
}

function renderCompactLine2(item) {
  const last = lastPurchaseDate(item);
  const lastText = last ? `Bought ${formatElapsedSince(last)}` : "Never bought";
  const noteText = item.note ? ` · ${escapeHTML(item.note)}` : "";
  return `${lastText}${noteText}`;
}

function renderToBuyRow(item) {
  const rgb = categoryRgbVar(item.categoryId);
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
        ${item.isRecurring ? RECURRING_SVG : ""}
        <button type="button" class="bought-btn" data-bought-id="${escapeHTML(item.id)}">Bought</button>
      </div>
    </div>
  `;
}

function renderAllItemsRow(item) {
  const rgb = categoryRgbVar(item.categoryId);
  const controls = item.isRecurring
    ? `${RECURRING_SVG}
       <button type="button" class="bought-btn" data-bought-id="${escapeHTML(item.id)}">Bought</button>`
    : `${!item.needsBuying ? PURCHASED_SVG : ""}
       <button type="button" class="outline-btn ${item.needsBuying ? "on-list" : ""}" data-toggle-need="${escapeHTML(item.id)}">
         ${item.needsBuying ? "On List" : "+ Re-add"}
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

function renderGroupedSections(tab, items, rowRenderer) {
  const groups = state.categories
    .map((cat) => {
      const groupItems = items
        .filter((i) => i.categoryId === cat.id)
        .sort(compareByOldestLastBought);
      if (!groupItems.length) return "";

      const collapsed = Boolean(state.collapsed[tab] && state.collapsed[tab][cat.id]);
      const rgb = categoryRgbVar(cat.id);

      return `
        <section class="category-group">
          <button
            type="button"
            class="category-header"
            data-toggle-group="${escapeHTML(cat.id)}"
            data-group-tab="${tab}"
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

function renderEmptyFirstLaunch() {
  return `
    <div class="empty-card">
      <div class="empty-icon">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true">
          <path d="M6 6h15l-1.5 9h-12z" stroke-linejoin="round"></path>
          <path d="M6 6L5 3H2" stroke-linecap="round"></path>
        </svg>
      </div>
      <p class="empty-title">Your list is empty</p>
      <p class="empty-desc">Tap below to add your first item to buy.</p>
      <div class="empty-actions">
        <button type="button" id="empty-add-btn" class="primary-pill-btn">+ Add First Item</button>
      </div>
    </div>
  `;
}

function renderToBuyView() {
  if (state.items.length === 0) {
    return renderEmptyFirstLaunch();
  }

  const filtered = state.items
    .filter((i) => i.needsBuying)
    .filter((i) => state.category === "all" || i.categoryId === state.category)
    .filter((i) => matchesSearch(i))
    .sort(compareByOldestLastBought);

  if (!filtered.length) {
    const desc = state.searchQuery.trim()
      ? `No items match "${escapeHTML(state.searchQuery.trim())}".`
      : `Nothing left to buy${state.category !== "all" ? ` in ${escapeHTML(categoryName(state.category))}` : ""}.`;
    return `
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
    return renderGroupedSections("to-buy", filtered, renderToBuyRow);
  }

  return `<div class="list-stack">${filtered.map(renderToBuyRow).join("")}</div>`;
}

function renderAllItemsView() {
  if (state.items.length === 0) {
    return renderEmptyFirstLaunch();
  }

  const filtered = state.items
    .filter((i) => state.category === "all" || i.categoryId === state.category)
    .filter((i) => matchesSearch(i))
    .sort(compareByOldestLastBought);

  if (!filtered.length) {
    return `
      <div class="empty-card">
        <p class="empty-title">No items found</p>
        <p class="empty-desc">${state.searchQuery.trim() ? `No items match "${escapeHTML(state.searchQuery.trim())}".` : `No items in ${escapeHTML(categoryName(state.category))} yet.`}</p>
      </div>
    `;
  }

  if (state.category === "all" && !state.searchQuery.trim()) {
    return renderGroupedSections("all-items", filtered, renderAllItemsRow);
  }

  return `<div class="list-stack">${filtered.map(renderAllItemsRow).join("")}</div>`;
}

function renderHistoryView() {
  const events = [];
  state.items.forEach((item) => {
    if (state.category !== "all" && item.categoryId !== state.category) return;
    item.history.forEach((entry) => {
      if (matchesSearch(item, entry.note)) {
        events.push({ item, entry });
      }
    });
  });

  events.sort((a, b) => b.entry.date.localeCompare(a.entry.date) || a.item.name.localeCompare(b.item.name));

  if (!events.length) {
    return `
      <div class="empty-card">
        <p class="empty-title">No purchase history yet</p>
        <p class="empty-desc">Tap Bought on any item to record its purchase date and remarks.</p>
      </div>
    `;
  }

  return `<div class="list-stack">${events
    .map(({ item, entry }) => {
      const rgb = categoryRgbVar(item.categoryId);
      const meta = `${escapeHTML(categoryName(item.categoryId))}${entry.note ? ` · ${escapeHTML(entry.note)}` : ""}`;
      return `
        <div class="history-card" data-open-detail="${escapeHTML(item.id)}">
          <div class="history-top">
            <div class="item-line1">
              <span class="cat-dot" style="--cat-rgb: ${rgb};"></span>
              <span class="item-name">${escapeHTML(item.name)}</span>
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
    .join("")}</div>`;
}

function renderDetailSheet() {
  const item = state.items.find((i) => i.id === state.selectedItemId);
  if (!item) return;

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
          <span class="field-label">Purchase Type</span>
          <div class="segmented">
            <button type="button" id="edit-type-onetime" class="seg-btn ${!state.detailEditRecurring ? "active" : ""}">One-time</button>
            <button type="button" id="edit-type-recurring" class="seg-btn ${state.detailEditRecurring ? "active" : ""}">Recurring</button>
          </div>
        </div>
        <div>
          <label for="edit-item-note" class="field-label">Note / Remarks</label>
          <input id="edit-item-note" type="text" value="${escapeHTML(item.note)}" placeholder="Brand, size, or store" class="field-input" />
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
    populateCategorySelect("edit-item-category", item.categoryId);
    return;
  }

  const last = lastPurchaseDate(item);
  const rgb = categoryRgbVar(item.categoryId);

  content.innerHTML = `
    <div class="sheet-header">
      <div style="min-width:0;">
        <div class="item-line1" style="font-size:12px; color:var(--text-muted);">
          <span class="cat-dot" style="--cat-rgb: ${rgb};"></span>
          <span>${escapeHTML(categoryName(item.categoryId))}</span>
          <span>·</span>
          <span>${item.isRecurring ? "Recurring" : "One-time"}</span>
        </div>
        <h2 class="sheet-title" style="margin-top:2px;">${escapeHTML(item.name)}</h2>
        ${item.note ? `<p class="sheet-subtitle">Remarks: ${escapeHTML(item.note)}</p>` : ""}
      </div>
      <div style="display:flex; align-items:center; gap:6px; flex-shrink:0;">
        <button type="button" id="detail-start-edit" class="sheet-link-btn">Edit</button>
        <button type="button" id="detail-done-btn" class="sheet-muted-btn">Done</button>
      </div>
    </div>

    <div class="detail-stats">
      <div class="stat-card">
        <div class="stat-label">Last Purchase Date</div>
        <div class="stat-value">${formatDate(last)}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Times Bought</div>
        <div class="stat-value">${item.history.length}</div>
      </div>
    </div>

    <div style="margin-bottom:14px;">
      <div class="field-label">Purchase History (${item.history.length})</div>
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
                      <button type="button" class="mini-icon-btn danger" data-delete-history="${escapeHTML(entry.id)}" title="Delete entry" aria-label="Delete purchase entry">
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                          <path d="M18 6L6 18M6 6l12 12" stroke-linecap="round"></path>
                        </svg>
                      </button>
                    </div>
                  </div>
                `)
                .join("")
            : `<div class="hint-box">Not purchased yet.</div>`
        }
      </div>
    </div>

    <div class="${item.isRecurring ? "" : "btn-row-2"}">
      ${
        !item.isRecurring
          ? `<button type="button" id="detail-toggle-need" class="btn-secondary">
               ${item.needsBuying ? "Remove from To Buy" : "Add to To Buy"}
             </button>`
          : ""
      }
      <button type="button" id="detail-record-bought" class="btn-primary">Record Purchase</button>
    </div>
  `;
}

function renderCategoriesSheet() {
  document.getElementById("cat-new-swatches").innerHTML = renderSwatches(state.newCategoryColor, "new-cat");
  const listEl = document.getElementById("categories-list");
  const canDelete = state.categories.length > 1;

  listEl.innerHTML = state.categories
    .map((cat, idx) => {
      const itemCount = state.items.filter((i) => i.categoryId === cat.id).length;
      const rgb = categoryRgbVar(cat.id);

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
        const others = state.categories.filter((c) => c.id !== cat.id);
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
            <button type="button" class="mini-icon-btn" data-cat-move="${escapeHTML(cat.id)}" data-delta="1" ${idx === state.categories.length - 1 ? "disabled" : ""} aria-label="Move ${escapeHTML(cat.name)} down">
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
    body.innerHTML = renderToBuyView();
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
  state.items = state.undoSnapshot.items;
  state.deletedItemIds = state.undoSnapshot.deletedItemIds || {};
  state.deletedCategoryIds = state.undoSnapshot.deletedCategoryIds || {};
  state.deletedHistoryIds = state.undoSnapshot.deletedHistoryIds || {};
  state.undoSnapshot = null;
  document.getElementById("undo-toast").classList.add("hidden");
  saveData({ markCategoriesChanged: true });
  if (state.selectedItemId) renderDetailSheet();
  render();
}

function openBoughtSheet(id) {
  const item = state.items.find((x) => x.id === id);
  if (!item) return;
  state.boughtItemId = id;
  document.getElementById("bought-item-subtitle").textContent = `${item.name} · ${categoryName(item.categoryId)}`;
  document.getElementById("bought-date").value = todayISO();
  document.getElementById("bought-note").value = item.note || "";
  document.getElementById("bought-behavior-hint").textContent = item.isRecurring
    ? "Recurring — stays on To Buy with updated date & remarks."
    : "One-time — moves off To Buy into History.";
  document.getElementById("bought-sheet").classList.remove("hidden");
  document.getElementById("bought-note").focus();
}

function closeBoughtSheet() {
  state.boughtItemId = null;
  document.getElementById("bought-sheet").classList.add("hidden");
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
  const defaultCat = state.category !== "all" ? state.category : state.categories[0]?.id;
  populateCategorySelect("new-category", defaultCat);
  document.getElementById("inline-cat-box").classList.add("hidden");
  document.getElementById("inline-cat-name").value = "";
  document.getElementById("inline-cat-swatches").innerHTML = renderSwatches(state.inlineCategoryColor, "inline-cat");
  setAddType(false);
  document.getElementById("add-sheet").classList.remove("hidden");
  document.getElementById("new-name").focus();
}

function closeAddSheet() {
  document.getElementById("add-sheet").classList.add("hidden");
  document.getElementById("inline-cat-box").classList.add("hidden");
  document.getElementById("add-form").reset();
}

function openCategoriesSheet() {
  state.editingCategoryId = null;
  state.deletingCategoryId = null;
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
      version: 1,
      exportedAt: new Date().toISOString(),
      categories: state.categories,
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
        items: structuredClone(state.items),
        deletedItemIds: structuredClone(state.deletedItemIds),
        deletedCategoryIds: structuredClone(state.deletedCategoryIds),
        deletedHistoryIds: structuredClone(state.deletedHistoryIds)
      };
      const normalized = normalizePayload(
        {
          categories: parsed.categories,
          items: parsed.items,
          updatedAt: ts,
          categoriesUpdatedAt: ts
        },
        ts
      );
      if (!normalized.categories.length) {
        showUndoToast("No valid categories in backup", false);
        return;
      }

      state.categories = normalized.categories;
      state.items = normalized.items;
      state.deletedItemIds = {};
      state.deletedCategoryIds = {};
      state.deletedHistoryIds = {};
      state.category = "all";
      saveData({ markCategoriesChanged: true });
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

function mergeAppData(localRaw, remoteRaw) {
  const local = normalizePayload(localRaw);
  const remote = normalizePayload(remoteRaw);

  const localUntouched = !local.updatedAt && !local.categoriesUpdatedAt && local.items.length === 0;
  const remoteHasData = Boolean(remote.updatedAt || remote.categoriesUpdatedAt || remote.items.length > 0);
  if (localUntouched && remoteHasData) {
    return remote;
  }

  const remoteUntouched = !remote.updatedAt && !remote.categoriesUpdatedAt && remote.items.length === 0;
  if (remoteUntouched) {
    return local;
  }

  const deletedItemIds = mergeTombstoneMaps(local.deletedItemIds, remote.deletedItemIds);
  const deletedCategoryIds = mergeTombstoneMaps(local.deletedCategoryIds, remote.deletedCategoryIds);
  const deletedHistoryIds = mergeTombstoneMaps(local.deletedHistoryIds, remote.deletedHistoryIds);

  const localCatsTime = local.categoriesUpdatedAt || "";
  const remoteCatsTime = remote.categoriesUpdatedAt || "";
  const remoteCatsNewer = remoteCatsTime > localCatsTime;
  const primaryCats = remoteCatsNewer ? remote.categories : local.categories;
  const secondaryCats = remoteCatsNewer ? local.categories : remote.categories;

  const seenCatIds = new Set();
  const mergedCategories = [];

  [...primaryCats, ...secondaryCats].forEach((cat) => {
    if (!cat || seenCatIds.has(cat.id)) return;
    const delAt = deletedCategoryIds[cat.id] || "";
    const catTs = cat.updatedAt || "";
    if (delAt && delAt >= catTs) return;
    seenCatIds.add(cat.id);
    mergedCategories.push({ ...cat });
  });

  if (!mergedCategories.length) {
    mergedCategories.push({ ...DEFAULT_CATEGORIES[0], updatedAt: nowISO() });
  }

  const validCatIds = new Set(mergedCategories.map((c) => c.id));
  const fallbackCatId = mergedCategories[0].id;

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

    const winner = rTime > lTime ? rItem : lItem;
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
      name: winner.name,
      categoryId: validCatIds.has(winner.categoryId) ? winner.categoryId : fallbackCatId,
      isRecurring: Boolean(winner.isRecurring),
      needsBuying: Boolean(winner.needsBuying),
      note: winner.note || "",
      updatedAt: newestTime || nowISO(),
      history
    });
  });

  const updatedAt = [local.updatedAt, remote.updatedAt].filter(Boolean).sort().pop() || nowISO();
  const categoriesUpdatedAt =
    [local.categoriesUpdatedAt, remote.categoriesUpdatedAt].filter(Boolean).sort().pop() || updatedAt;

  return {
    version: 1,
    updatedAt,
    categoriesUpdatedAt,
    categories: mergedCategories,
    items: mergedItems,
    deletedItemIds,
    deletedCategoryIds,
    deletedHistoryIds
  };
}

function canonicalPayloadString(payload) {
  return JSON.stringify({
    categories: payload.categories,
    items: [...payload.items].sort((a, b) => a.id.localeCompare(b.id)),
    deletedItemIds: payload.deletedItemIds,
    deletedCategoryIds: payload.deletedCategoryIds,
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
  if (!file) {
    return null;
  }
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
      writeLocalDataOnly();
    } else {
      s.gistId = gistId;
      const remoteRaw = await fetchGistData(s.token, gistId);
      if (!remoteRaw) {
        await updateSyncGist(s.token, gistId, buildDataPayload());
      } else {
        const localPayload = {
          version: 1,
          updatedAt: state.updatedAt,
          categoriesUpdatedAt: state.categoriesUpdatedAt,
          categories: state.categories,
          items: state.items,
          deletedItemIds: state.deletedItemIds,
          deletedCategoryIds: state.deletedCategoryIds,
          deletedHistoryIds: state.deletedHistoryIds
        };
        const merged = mergeAppData(localPayload, remoteRaw);
        const remoteNorm = normalizePayload(remoteRaw);

        state.categories = merged.categories;
        state.items = merged.items;
        state.updatedAt = merged.updatedAt;
        state.categoriesUpdatedAt = merged.categoriesUpdatedAt;
        state.deletedItemIds = merged.deletedItemIds;
        state.deletedCategoryIds = merged.deletedCategoryIds;
        state.deletedHistoryIds = merged.deletedHistoryIds;
        if (state.category !== "all" && !state.categories.some((c) => c.id === state.category)) {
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

// Event Delegation & Bindings
document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    state.tab = btn.dataset.tab;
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
  const boughtBtn = e.target.closest("[data-bought-id]");
  if (boughtBtn) {
    openBoughtSheet(boughtBtn.dataset.boughtId);
    return;
  }
  const toggleNeedBtn = e.target.closest("[data-toggle-need]");
  if (toggleNeedBtn) {
    const item = state.items.find((i) => i.id === toggleNeedBtn.dataset.toggleNeed);
    if (item) {
      item.needsBuying = !item.needsBuying;
      item.updatedAt = nowISO();
      saveData();
      render();
    }
    return;
  }
  const groupBtn = e.target.closest("[data-toggle-group]");
  if (groupBtn) {
    const tab = groupBtn.dataset.groupTab;
    const catId = groupBtn.dataset.toggleGroup;
    if (!state.collapsed[tab]) state.collapsed[tab] = {};
    state.collapsed[tab][catId] = !state.collapsed[tab][catId];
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
      items: structuredClone(state.items),
      deletedItemIds: structuredClone(state.deletedItemIds),
      deletedCategoryIds: structuredClone(state.deletedCategoryIds),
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
  if (e.target.closest("#detail-toggle-need")) {
    item.needsBuying = !item.needsBuying;
    item.updatedAt = nowISO();
    saveData();
    renderDetailSheet();
    render();
    return;
  }
  if (e.target.closest("#detail-record-bought")) {
    openBoughtSheet(item.id);
    return;
  }
  const delHistBtn = e.target.closest("[data-delete-history]");
  if (delHistBtn) {
    const ts = nowISO();
    state.undoSnapshot = {
      categories: structuredClone(state.categories),
      items: structuredClone(state.items),
      deletedItemIds: structuredClone(state.deletedItemIds),
      deletedCategoryIds: structuredClone(state.deletedCategoryIds),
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
  if (item.isRecurring) item.needsBuying = true;
  item.note = document.getElementById("edit-item-note").value.trim();
  item.updatedAt = nowISO();

  state.detailEditing = false;
  saveData();
  renderDetailSheet();
  render();
});

document.getElementById("categories-sheet").addEventListener("click", (e) => {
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
    const idx = state.categories.findIndex((c) => c.id === id);
    const nextIdx = idx + delta;
    if (idx >= 0 && nextIdx >= 0 && nextIdx < state.categories.length) {
      const [moved] = state.categories.splice(idx, 1);
      state.categories.splice(nextIdx, 0, moved);
      saveData({ markCategoriesChanged: true });
      renderCategoriesSheet();
      render();
    }
    return;
  }

  const editBtn = e.target.closest("[data-cat-edit]");
  if (editBtn) {
    const cat = getCategory(editBtn.dataset.catEdit);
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
    const cat = state.categories.find((c) => c.id === catId);
    if (cat) {
      cat.name = trimmed;
      cat.color = state.editingCategoryColor;
      cat.updatedAt = nowISO();
      state.editingCategoryId = null;
      saveData({ markCategoriesChanged: true });
      renderCategoriesSheet();
      render();
    }
    return;
  }

  const delBtn = e.target.closest("[data-cat-delete]");
  if (delBtn && !delBtn.disabled) {
    const catId = delBtn.dataset.catDelete;
    if (state.categories.length <= 1) return;
    const count = state.items.filter((i) => i.categoryId === catId).length;
    if (count === 0) {
      state.deletedCategoryIds[catId] = nowISO();
      state.categories = state.categories.filter((c) => c.id !== catId);
      if (state.category === catId) state.category = "all";
      saveData({ markCategoriesChanged: true });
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
    if (state.categories.length <= 1) return;
    const ts = nowISO();
    const select = document.getElementById(`cat-reassign-${catId}`);
    const targetId = select ? select.value : state.categories.find((c) => c.id !== catId).id;
    state.items.forEach((item) => {
      if (item.categoryId === catId) {
        item.categoryId = targetId;
        item.updatedAt = ts;
      }
    });
    state.deletedCategoryIds[catId] = ts;
    state.categories = state.categories.filter((c) => c.id !== catId);
    if (state.category === catId) state.category = "all";
    state.deletingCategoryId = null;
    saveData({ markCategoriesChanged: true });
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
document.getElementById("close-bought-btn").addEventListener("click", closeBoughtSheet);
document.getElementById("cancel-bought-btn").addEventListener("click", closeBoughtSheet);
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
  const newCat = {
    id: makeId("cat"),
    name,
    color: state.inlineCategoryColor,
    updatedAt: nowISO()
  };
  state.categories.push(newCat);
  saveData({ markCategoriesChanged: true });
  populateCategorySelect("new-category", newCat.id);
  input.value = "";
  document.getElementById("inline-cat-box").classList.add("hidden");
  render();
});

document.getElementById("cat-add-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const input = document.getElementById("cat-new-name");
  const name = input.value.trim();
  if (!name) return;
  state.categories.push({
    id: makeId("cat"),
    name,
    color: state.newCategoryColor,
    updatedAt: nowISO()
  });
  input.value = "";
  saveData({ markCategoriesChanged: true });
  renderCategoriesSheet();
  render();
});

document.getElementById("bought-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const item = state.items.find((x) => x.id === state.boughtItemId);
  if (!item) return;

  const date = document.getElementById("bought-date").value || todayISO();
  const note = document.getElementById("bought-note").value.trim();

  state.undoSnapshot = {
    categories: structuredClone(state.categories),
    items: structuredClone(state.items),
    deletedItemIds: structuredClone(state.deletedItemIds),
    deletedCategoryIds: structuredClone(state.deletedCategoryIds),
    deletedHistoryIds: structuredClone(state.deletedHistoryIds)
  };
  item.history.push({ id: makeId("h"), date, note });
  item.history.sort((a, b) => b.date.localeCompare(a.date));
  item.note = note;
  item.needsBuying = item.isRecurring ? true : false;
  item.updatedAt = nowISO();

  saveData();
  closeBoughtSheet();
  if (state.selectedItemId === item.id) renderDetailSheet();
  render();
  showUndoToast(`Saved "${item.name}" · ${formatDate(date)}`);
});

document.getElementById("add-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const name = document.getElementById("new-name").value.trim();
  if (!name) return;
  const categoryId = document.getElementById("new-category").value;
  const note = document.getElementById("new-note").value.trim();

  state.items.unshift({
    id: makeId("item"),
    name,
    categoryId,
    isRecurring: state.addRecurring,
    needsBuying: true,
    note,
    updatedAt: nowISO(),
    history: []
  });

  state.tab = "to-buy";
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

["detail-sheet", "categories-sheet", "bought-sheet", "add-sheet", "sync-sheet"].forEach((sheetId) => {
  document.getElementById(sheetId).addEventListener("click", (e) => {
    if (e.target.id !== sheetId) return;
    if (sheetId === "detail-sheet") closeDetail();
    if (sheetId === "categories-sheet") closeCategoriesSheet();
    if (sheetId === "bought-sheet") closeBoughtSheet();
    if (sheetId === "add-sheet") closeAddSheet();
    if (sheetId === "sync-sheet") closeSyncSheet();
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

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}

render();
if (state.sync.token) {
  syncNow({ silent: true });
}
