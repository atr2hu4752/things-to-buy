const STORAGE_KEY = "things_to_buy_v1";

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

function makeId(prefix) {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

function loadPersistedData() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.categories) || !Array.isArray(parsed.items)) {
      return null;
    }
    const categories = parsed.categories
      .filter((c) => c && typeof c.id === "string" && typeof c.name === "string")
      .map((c) => ({
        id: c.id,
        name: c.name,
        color: CATEGORY_COLORS[c.color] ? c.color : "blue"
      }));

    if (!categories.length) return null;
    const validCatIds = new Set(categories.map((c) => c.id));
    const fallbackCatId = categories[0].id;

    const items = parsed.items
      .filter((i) => i && typeof i.id === "string" && typeof i.name === "string" && !i.id.startsWith("sample-"))
      .map((i) => ({
        id: i.id,
        name: i.name,
        categoryId: validCatIds.has(i.categoryId) ? i.categoryId : fallbackCatId,
        isRecurring: Boolean(i.isRecurring),
        needsBuying: Boolean(i.needsBuying),
        note: typeof i.note === "string" ? i.note : "",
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
      }));

    return { categories, items };
  } catch {
    return null;
  }
}

const persisted = loadPersistedData();

const state = {
  tab: "to-buy",
  category: "all",
  searchOpen: false,
  searchQuery: "",
  categories: persisted ? persisted.categories : structuredClone(DEFAULT_CATEGORIES),
  items: persisted ? persisted.items : [],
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
  undoTimer: null
};

function saveData() {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        version: 1,
        categories: state.categories,
        items: state.items
      })
    );
  } catch {
    // Ignore storage quota errors silently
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
  const lastText = last ? `Last: ${formatDate(last)}` : "Never bought";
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
  state.undoSnapshot = null;
  document.getElementById("undo-toast").classList.add("hidden");
  saveData();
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
      state.undoSnapshot = {
        categories: structuredClone(state.categories),
        items: structuredClone(state.items)
      };
      const categories = parsed.categories
        .filter((c) => c && typeof c.id === "string" && typeof c.name === "string")
        .map((c) => ({
          id: c.id,
          name: c.name,
          color: CATEGORY_COLORS[c.color] ? c.color : "blue"
        }));
      if (!categories.length) {
        showUndoToast("No valid categories in backup", false);
        return;
      }
      const validIds = new Set(categories.map((c) => c.id));
      const fallback = categories[0].id;
      const items = parsed.items
        .filter((i) => i && typeof i.id === "string" && typeof i.name === "string")
        .map((i) => ({
          id: i.id,
          name: i.name,
          categoryId: validIds.has(i.categoryId) ? i.categoryId : fallback,
          isRecurring: Boolean(i.isRecurring),
          needsBuying: Boolean(i.needsBuying),
          note: typeof i.note === "string" ? i.note : "",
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
        }));

      state.categories = categories;
      state.items = items;
      state.category = "all";
      saveData();
      renderCategoriesSheet();
      render();
      showUndoToast(`Imported ${items.length} items`);
    } catch {
      showUndoToast("Could not read JSON file", false);
    }
  };
  reader.readAsText(file);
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
    state.undoSnapshot = {
      categories: structuredClone(state.categories),
      items: structuredClone(state.items)
    };
    const deletedName = item.name;
    state.items = state.items.filter((i) => i.id !== item.id);
    saveData();
    closeDetail();
    render();
    showUndoToast(`Deleted "${deletedName}"`);
    return;
  }
  if (e.target.closest("#detail-toggle-need")) {
    item.needsBuying = !item.needsBuying;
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
    state.undoSnapshot = {
      categories: structuredClone(state.categories),
      items: structuredClone(state.items)
    };
    const entryId = delHistBtn.dataset.deleteHistory;
    item.history = item.history.filter((h) => h.id !== entryId);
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
      saveData();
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
      state.editingCategoryId = null;
      saveData();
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
      state.categories = state.categories.filter((c) => c.id !== catId);
      if (state.category === catId) state.category = "all";
      saveData();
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
    const select = document.getElementById(`cat-reassign-${catId}`);
    const targetId = select ? select.value : state.categories.find((c) => c.id !== catId).id;
    state.items.forEach((item) => {
      if (item.categoryId === catId) item.categoryId = targetId;
    });
    state.categories = state.categories.filter((c) => c.id !== catId);
    if (state.category === catId) state.category = "all";
    state.deletingCategoryId = null;
    saveData();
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
    color: state.inlineCategoryColor
  };
  state.categories.push(newCat);
  saveData();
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
    color: state.newCategoryColor
  });
  input.value = "";
  saveData();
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
    items: structuredClone(state.items)
  };
  item.history.push({ id: makeId("h"), date, note });
  item.history.sort((a, b) => b.date.localeCompare(a.date));
  item.note = note;
  item.needsBuying = item.isRecurring ? true : false;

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

["detail-sheet", "categories-sheet", "bought-sheet", "add-sheet"].forEach((sheetId) => {
  document.getElementById(sheetId).addEventListener("click", (e) => {
    if (e.target.id !== sheetId) return;
    if (sheetId === "detail-sheet") closeDetail();
    if (sheetId === "categories-sheet") closeCategoriesSheet();
    if (sheetId === "bought-sheet") closeBoughtSheet();
    if (sheetId === "add-sheet") closeAddSheet();
  });
});

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}

render();
