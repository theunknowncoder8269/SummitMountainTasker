const SUPABASE_URL = "https://YOUR-PROJECT-REF.supabase.co";
const SUPABASE_ANON_KEY = "YOUR-PUBLISHABLE-OR-ANON-KEY";

const STORAGE_KEY = "summit_todo_records_v1";
const DAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday"
];
const BOARD_DAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
  ""
];

const supabaseClient =
  window.supabase && SUPABASE_URL.startsWith("https://")
    ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
    : null;

let currentUser = null;
let records = [];
let activeFilter = "All";
let expandedDays = new Set();

function getTodayName() {
  return DAY_NAMES[new Date().getDay()];
}

let selectedProgressDay = getTodayName();

function setStatus(msg) {
  const el = document.getElementById("status");
  if (el) el.textContent = msg || "";
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function readLocalCache() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (_) {
    return [];
  }
}

function writeLocalCache(list) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch (_) {}
}

async function pullCloudRecords() {
  if (!supabaseClient || !currentUser) return null;
  const { data, error } = await supabaseClient
    .from("tasks")
    .select("id, payload, updated_at")
    .eq("user_id", currentUser.id)
    .order("updated_at", { ascending: true });

  if (error) {
    console.error("Failed to load tasks from Supabase:", error.message);
    return null;
  }

  return (data || []).map((row) => ({
    ...row.payload,
    id: row.payload?.id || row.id
  }));
}

async function syncRecordToCloud(record) {
  if (!supabaseClient || !currentUser || !record || !record.id) return;
  const { error } = await supabaseClient.from("tasks").upsert(
    {
      id: String(record.id),
      user_id: currentUser.id,
      payload: record,
      updated_at: new Date().toISOString()
    },
    { onConflict: "user_id,id" }
  );
  if (error) {
    console.error("Failed to sync task to Supabase:", error.message);
  }
}

async function deleteRecordFromCloud(recordId) {
  if (!supabaseClient || !currentUser || !recordId) return;
  const { error } = await supabaseClient
    .from("tasks")
    .delete()
    .eq("user_id", currentUser.id)
    .eq("id", String(recordId));
  if (error) {
    console.error("Failed to delete task from Supabase:", error.message);
  }
}

function saveAndSyncRecord(record) {
  writeLocalCache(records);
  if (record) syncRecordToCloud(record);
}

function removeAndSyncRecord(recordId) {
  writeLocalCache(records);
  deleteRecordFromCloud(recordId);
}

function getCustomCategories() {
  const set = new Set();
  for (const r of records) {
    if (r && r.type === "list" && typeof r.name === "string" && r.name.trim()) {
      set.add(r.name.trim());
    }
    if (r && r.type !== "list" && typeof r.category === "string" && r.category.trim()) {
      set.add(r.category.trim());
    }
  }
  return Array.from(set);
}

function getTasks() {
  return records.filter((r) => r && r.type !== "list");
}

function getRepeatRule(task) {
  if (!task || !task.repeat) return { mode: "none", interval: 1, unit: "day", days: [] };
  if (typeof task.repeat === "string") {
    return { mode: task.repeat, interval: 1, unit: "day", days: [] };
  }
  return {
    mode: task.repeat.mode || "none",
    interval: Math.max(1, Number(task.repeat.interval) || 1),
    unit: task.repeat.unit || "day",
    days: Array.isArray(task.repeat.days) ? task.repeat.days : []
  };
}

function formatRepeatLabel(task) {
  const rule = getRepeatRule(task);
  if (rule.mode === "none") return "";
  if (rule.mode === "daily") return "Daily";
  if (rule.mode === "weekly") return "Weekly";
  if (rule.mode === "monthly") return "Monthly";
  if (rule.mode === "custom") {
    const unitLabel =
      rule.interval === 1 ? rule.unit : `${rule.unit}s`;
    const daysText = rule.days.length ? ` on ${rule.days.join(", ")}` : "";
    return `Every ${rule.interval} ${unitLabel}${daysText}`;
  }
  return "";
}

function taskAppliesToDay(task, dayName) {
  const rule = getRepeatRule(task);
  if (rule.mode === "daily") return true;
  if (rule.mode === "custom" && rule.unit === "day" && rule.interval === 1) return true;
  if (rule.mode === "custom" && Array.isArray(rule.days) && rule.days.length > 0) {
    return rule.days.includes(dayName);
  }
  const assignedDay = task.day || "";
  if (!assignedDay) return dayName === "";
  return assignedDay === dayName;
}

function isCompletedForDay(task, dayName) {
  const key = dayName || "any";
  if (task && task.completed_by_day && typeof task.completed_by_day[key] === "boolean") {
    return task.completed_by_day[key];
  }
  return Boolean(task && task.completed);
}

function toggleTaskOnDay(taskId, dayName) {
  const idx = records.findIndex((r) => r && r.id === taskId && r.type !== "list");
  if (idx === -1) return;
  const task = { ...records[idx] };
  const key = dayName || "any";
  const nextCompleted = !isCompletedForDay(task, dayName);
  task.completed_by_day = {
    ...(task.completed_by_day || {}),
    [key]: nextCompleted
  };
  task.completed = nextCompleted;
  task.completed_at = nextCompleted ? new Date().toISOString() : null;
  records[idx] = task;
  render();
  saveAndSyncRecord(task);
}

function deleteTask(taskId) {
  const idx = records.findIndex((r) => r && r.id === taskId && r.type !== "list");
  if (idx === -1) return;
  const removed = records[idx];
  records.splice(idx, 1);
  render();
  removeAndSyncRecord(removed.id);
}

function renderCategoriesAndTabs() {
  const categories = getCustomCategories();
  const select = document.getElementById("category-input");
  const tabsNav = document.getElementById("list-tabs");
  const newListTab = document.getElementById("new-list-tab");

  if (select) {
    const prevVal = select.value;
    select.innerHTML = `<option value="">No list</option>`;
    for (const cat of categories) {
      const opt = document.createElement("option");
      opt.value = cat;
      opt.textContent = cat;
      select.appendChild(opt);
    }
    if (categories.includes(prevVal)) {
      select.value = prevVal;
    }
  }

  if (tabsNav && newListTab) {
    tabsNav.querySelectorAll('button[data-filter]:not([data-filter="All"])').forEach((btn) => btn.remove());
    for (const cat of categories) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `tab canva-button${activeFilter === cat ? " active" : ""}`;
      btn.dataset.filter = cat;
      btn.setAttribute("aria-pressed", String(activeFilter === cat));
      btn.textContent = cat;
      btn.addEventListener("click", () => {
        activeFilter = cat;
        render();
      });
      tabsNav.insertBefore(btn, newListTab);
    }

    const allBtn = tabsNav.querySelector('button[data-filter="All"]');
    if (allBtn) {
      allBtn.classList.toggle("active", activeFilter === "All");
      allBtn.setAttribute("aria-pressed", String(activeFilter === "All"));
    }
  }
}

function renderProgressAndMilestones() {
  const todayName = getTodayName();
  if (!expandedDays.size && todayName) {
    expandedDays.add(todayName);
  }

  const allTasks = getTasks();
  const filteredTasks =
    activeFilter === "All"
      ? allTasks
      : allTasks.filter((t) => (t.category || "") === activeFilter);

  const dayLabelEl = document.getElementById("active-day-label");
  const pctEl = document.getElementById("progress-percent");
  const fillEl = document.getElementById("progress-fill");
  const trackEl = document.getElementById("progress-track");
  const captionEl = document.getElementById("progress-caption");

  const targetDay = selectedProgressDay || todayName;
  const dayTasks = filteredTasks.filter((t) => taskAppliesToDay(t, targetDay));
  const completedCount = dayTasks.filter((t) => isCompletedForDay(t, targetDay)).length;
  const totalCount = dayTasks.length;
  const pct = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

  if (dayLabelEl) dayLabelEl.textContent = targetDay || "Any day";
  if (pctEl) pctEl.textContent = `${pct}%`;
  if (fillEl) fillEl.style.width = `${pct}%`;
  if (trackEl) trackEl.setAttribute("aria-valuenow", String(pct));
  if (captionEl) {
    captionEl.textContent =
      totalCount === 0
        ? "No tasks assigned to this day yet."
        : `${completedCount} of ${totalCount} completed.`;
  }

  const totalCompletedAcrossAll = allTasks.reduce((sum, task) => {
    const doneDays = Object.values(task.completed_by_day || {}).filter(Boolean).length;
    return sum + (doneDays > 0 ? doneDays : task.completed ? 1 : 0);
  }, 0);

  const milestones = [
    { id: "badge-first", threshold: 1 },
    { id: "badge-trail", threshold: 3 },
    { id: "badge-summit", threshold: 5 }
  ];

  for (const m of milestones) {
    const badge = document.getElementById(m.id);
    if (!badge) continue;
    const unlocked = totalCompletedAcrossAll >= m.threshold;
    badge.classList.toggle("unlocked", unlocked);
    const stateEl = badge.querySelector(".badge-state");
    if (stateEl) stateEl.textContent = unlocked ? "Unlocked" : "";
  }
}

function renderDayBoard() {
  const boardEl = document.getElementById("day-board");
  const emptyEl = document.getElementById("empty-state");
  const countEl = document.getElementById("task-count");
  if (!boardEl) return;

  const todayName = getTodayName();
  const allTasks = getTasks();
  const filteredTasks =
    activeFilter === "All"
      ? allTasks
      : allTasks.filter((t) => (t.category || "") === activeFilter);

  if (countEl) {
    countEl.textContent = `${filteredTasks.length} ${filteredTasks.length === 1 ? "task" : "tasks"}`;
  }

  if (emptyEl) {
    emptyEl.hidden = allTasks.length > 0;
  }

  boardEl.innerHTML = "";

  for (const dayName of BOARD_DAYS) {
    const displayTitle = dayName || "Any day";
    const isToday = dayName === todayName;
    const isExpanded = expandedDays.has(dayName);
    const dayItems = filteredTasks.filter((t) => taskAppliesToDay(t, dayName));
    const doneItems = dayItems.filter((t) => isCompletedForDay(t, dayName)).length;

    const section = document.createElement("section");
    section.className = `day-section${isExpanded ? " expanded" : ""}`;

    const headerBtn = document.createElement("button");
    headerBtn.type = "button";
    headerBtn.className = "day-header";
    headerBtn.setAttribute("aria-expanded", String(isExpanded));
    headerBtn.innerHTML = `
      <span class="day-title">${escapeHtml(displayTitle)}${isToday ? ' <span class="today-pill">Today</span>' : ""}</span>
      <span class="day-meta">${doneItems}/${dayItems.length}</span>
    `;
    headerBtn.addEventListener("click", () => {
      if (expandedDays.has(dayName)) {
        expandedDays.delete(dayName);
      } else {
        expandedDays.add(dayName);
      }
      selectedProgressDay = dayName || todayName;
      render();
    });

    const listEl = document.createElement("ul");
    listEl.className = "task-list canva-list";
    listEl.hidden = !isExpanded;

    if (dayItems.length === 0) {
      const emptyLi = document.createElement("li");
      emptyLi.className = "day-empty subtle";
      emptyLi.textContent = "Nothing scheduled for this day.";
      listEl.appendChild(emptyLi);
    } else {
      for (const task of dayItems) {
        const checked = isCompletedForDay(task, dayName);
        const repeatText = formatRepeatLabel(task);
        const li = document.createElement("li");
        li.className = `task-item${checked ? " completed" : ""}`;
        li.innerHTML = `
          <button type="button" class="task-check" aria-pressed="${String(checked)}" aria-label="Toggle ${escapeHtml(task.title)}">
            ${checked ? "✓" : ""}
          </button>
          <span class="task-title">${escapeHtml(task.title)}</span>
          ${task.category ? `<span class="task-tag">${escapeHtml(task.category)}</span>` : ""}
          ${repeatText ? `<span class="task-repeat">${escapeHtml(repeatText)}</span>` : ""}
          <button type="button" class="task-delete" aria-label="Delete ${escapeHtml(task.title)}">×</button>
        `;

        li.querySelector(".task-check")?.addEventListener("click", () => {
          selectedProgressDay = dayName || todayName;
          toggleTaskOnDay(task.id, dayName);
        });

        li.querySelector(".task-delete")?.addEventListener("click", () => {
          deleteTask(task.id);
        });

        listEl.appendChild(li);
      }
    }

    section.appendChild(headerBtn);
    section.appendChild(listEl);
    boardEl.appendChild(section);
  }
}

function render() {
  renderCategoriesAndTabs();
  renderDayBoard();
  renderProgressAndMilestones();
  if (window.lucide && typeof window.lucide.createIcons === "function") {
    window.lucide.createIcons();
  }
}

function updateAuthUI() {
  const statusEl = document.getElementById("auth-status");
  const emailEl = document.getElementById("auth-email");
  const passEl = document.getElementById("auth-password");
  const signInBtn = document.getElementById("auth-signin-btn");
  const signUpBtn = document.getElementById("auth-signup-btn");
  const signOutBtn = document.getElementById("auth-signout-btn");

  if (!statusEl) return;

  if (currentUser) {
    statusEl.textContent = `Signed in: ${currentUser.email || "Account"}`;
    if (emailEl) emailEl.hidden = true;
    if (passEl) passEl.hidden = true;
    if (signInBtn) signInBtn.hidden = true;
    if (signUpBtn) signUpBtn.hidden = true;
    if (signOutBtn) signOutBtn.hidden = false;
  } else {
    statusEl.textContent = "Guest mode (local)";
    if (emailEl) emailEl.hidden = false;
    if (passEl) passEl.hidden = false;
    if (signInBtn) signInBtn.hidden = false;
    if (signUpBtn) signUpBtn.hidden = false;
    if (signOutBtn) signOutBtn.hidden = true;
  }
}

async function initAuthAndSync() {
  records = readLocalCache();
  render();
  updateAuthUI();

  if (!supabaseClient) return;

  const { data } = await supabaseClient.auth.getSession();
  currentUser = data?.session?.user || null;
  updateAuthUI();

  if (currentUser) {
    const cloudRecords = await pullCloudRecords();
    if (cloudRecords) {
      records = cloudRecords;
      writeLocalCache(records);
      render();
    }
  }

  supabaseClient.auth.onAuthStateChange(async (_event, session) => {
    currentUser = session?.user || null;
    updateAuthUI();
    if (currentUser) {
      const cloudRecords = await pullCloudRecords();
      if (cloudRecords) {
        records = cloudRecords;
        writeLocalCache(records);
        render();
      }
    } else {
      records = readLocalCache();
      render();
    }
  });

  document.getElementById("auth-signin-btn")?.addEventListener("click", async () => {
    const email = document.getElementById("auth-email")?.value.trim() || "";
    const password = document.getElementById("auth-password")?.value || "";
    const { error } = await supabaseClient.auth.signInWithPassword({ email, password });
    if (error) setStatus(`Sign-in error: ${error.message}`);
  });

  document.getElementById("auth-signup-btn")?.addEventListener("click", async () => {
    const email = document.getElementById("auth-email")?.value.trim() || "";
    const password = document.getElementById("auth-password")?.value || "";
    const { error } = await supabaseClient.auth.signUp({ email, password });
    if (error) {
      setStatus(`Sign-up error: ${error.message}`);
    } else {
      setStatus("Account created. Check your email if confirmation is enabled.");
    }
  });

  document.getElementById("auth-signout-btn")?.addEventListener("click", async () => {
    await supabaseClient.auth.signOut();
  });
}

function bindEvents() {
  const todayName = getTodayName();
  const daySelect = document.getElementById("day-input");
  if (daySelect && todayName) {
    daySelect.value = todayName;
  }

  const repeatSelect = document.getElementById("repeat-input");
  const customBox = document.getElementById("custom-repeat-box");
  const customUnitSelect = document.getElementById("custom-unit");
  const weekdaysWrap = document.getElementById("custom-weekdays-wrap");

  function syncCustomRepeatVisibility() {
    const isCustom = repeatSelect?.value === "custom";
    if (customBox) customBox.hidden = !isCustom;
    if (weekdaysWrap) {
      weekdaysWrap.hidden = customUnitSelect?.value === "day";
    }
  }

  repeatSelect?.addEventListener("change", syncCustomRepeatVisibility);
  customUnitSelect?.addEventListener("change", syncCustomRepeatVisibility);
  syncCustomRepeatVisibility();

  document.querySelectorAll("#custom-weekdays .day-pill").forEach((pill) => {
    pill.addEventListener("click", () => {
      const next = !pill.classList.contains("active");
      pill.classList.toggle("active", next);
      pill.setAttribute("aria-pressed", String(next));
    });
  });

  const newListTab = document.getElementById("new-list-tab");
  const newListForm = document.getElementById("new-list-form");
  const newListInput = document.getElementById("new-list-input");
  const cancelListBtn = document.getElementById("cancel-list-button");

  newListTab?.addEventListener("click", () => {
    if (!newListForm) return;
    const opening = newListForm.hidden;
    newListForm.hidden = !opening;
    newListTab.setAttribute("aria-expanded", String(opening));
    if (opening) newListInput?.focus();
  });

  cancelListBtn?.addEventListener("click", () => {
    if (!newListForm) return;
    newListForm.hidden = true;
    newListTab?.setAttribute("aria-expanded", "false");
    if (newListInput) newListInput.value = "";
  });

  newListForm?.addEventListener("submit", (e) => {
    e.preventDefault();
    const name = (newListInput?.value || "").trim();
    if (!name) return;

    const existing = getCustomCategories();
    if (!existing.includes(name)) {
      const listRecord = {
        id: `list_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        type: "list",
        name,
        created_at: new Date().toISOString()
      };
      records.push(listRecord);
      activeFilter = name;
      render();
      saveAndSyncRecord(listRecord);
    }

    if (newListInput) newListInput.value = "";
    newListForm.hidden = true;
    newListTab?.setAttribute("aria-expanded", "false");
  });

  const addForm = document.getElementById("add-form");
  const taskInput = document.getElementById("task-input");
  const categoryInput = document.getElementById("category-input");

  addForm?.addEventListener("submit", (e) => {
    e.preventDefault();
    const title = (taskInput?.value || "").trim();
    if (!title) return;

    const chosenDay = daySelect ? daySelect.value : todayName;
    const mode = repeatSelect ? repeatSelect.value : "none";
    let repeatConfig = { mode: "none", interval: 1, unit: "day", days: [] };

    if (mode === "daily" || mode === "weekly" || mode === "monthly") {
      repeatConfig = { mode, interval: 1, unit: "day", days: [] };
    } else if (mode === "custom") {
      const interval = Math.max(1, Number(document.getElementById("custom-interval")?.value) || 1);
      const unit = document.getElementById("custom-unit")?.value || "week";
      const days = Array.from(document.querySelectorAll("#custom-weekdays .day-pill.active"))
        .map((btn) => btn.dataset.day)
        .filter(Boolean);
      repeatConfig = { mode: "custom", interval, unit, days };
    }

    const newTask = {
      id: `task_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      type: "task",
      title,
      category: categoryInput?.value || "",
      day: chosenDay,
      repeat: repeatConfig,
      completed: false,
      completed_by_day: {},
      created_at: new Date().toISOString()
    };

    records.push(newTask);
    if (chosenDay !== undefined) {
      expandedDays.add(chosenDay);
    }
    if (taskInput) taskInput.value = "";
    render();
    saveAndSyncRecord(newTask);
  });

  setInterval(() => {
    renderProgressAndMilestones();
  }, 60000);
}

document.addEventListener("DOMContentLoaded", () => {
  bindEvents();
  initAuthAndSync();
});