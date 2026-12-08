const DAYS_OF_WEEK = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const SHORT_DAYS = {
  Sunday: 'Sun',
  Monday: 'Mon',
  Tuesday: 'Tue',
  Wednesday: 'Wed',
  Thursday: 'Thu',
  Friday: 'Fri',
  Saturday: 'Sat'
};

const STORAGE_KEY = 'summit_todo_records_v1';
const todayName = DAYS_OF_WEEK[new Date().getDay()];

const tasks = {
  records: [],
  filter: 'All',
  activeDay: todayName,
  expandedDays: new Set([todayName]),
  ready: false
};

const dayBoard = document.getElementById('day-board');
const statusEl = document.getElementById('status');
const repeatSelect = document.getElementById('repeat-input');
const customRepeatBox = document.getElementById('custom-repeat-box');
const customIntervalInput = document.getElementById('custom-interval');
const customUnitSelect = document.getElementById('custom-unit');
const customWeekdaysWrap = document.getElementById('custom-weekdays-wrap');

function loadLocalRecords() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (_) {
    return [];
  }
}

function saveLocalRecords(records) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
  } catch (_) {}
}

function message(text) {
  statusEl.textContent = text;
}

function icon(name) {
  const i = document.createElement('i');
  i.setAttribute('data-lucide', name);
  return i;
}

function taskRecords() {
  return tasks.records.filter(t => t.kind !== 'list');
}

function listNames() {
  return [...new Set(tasks.records.filter(t => t.kind === 'list').map(t => t.title))];
}

function selectedCustomWeekdays() {
  return [...document.querySelectorAll('#custom-weekdays .day-pill.active')].map(btn => btn.dataset.day);
}

function syncCustomRepeatUI() {
  const isCustom = repeatSelect.value === 'custom';
  customRepeatBox.hidden = !isCustom;
  customWeekdaysWrap.hidden = !isCustom || customUnitSelect.value !== 'week';
}

repeatSelect.addEventListener('change', syncCustomRepeatUI);
customUnitSelect.addEventListener('change', syncCustomRepeatUI);

document.querySelectorAll('#custom-weekdays .day-pill').forEach(btn => {
  btn.addEventListener('click', () => {
    const next = !btn.classList.contains('active');
    btn.classList.toggle('active', next);
    btn.setAttribute('aria-pressed', String(next));
  });
});

function formatRepeatLabel(task) {
  if (!task.repeat || task.repeat === 'none') return '';
  if (task.repeat === 'custom') {
    const interval = Math.max(1, Number(task.repeat_interval) || 1);
    const unit = task.repeat_unit || 'week';
    const unitLabel = interval === 1 ? unit : unit + 's';
    let label = `Every ${interval} ${unitLabel}`;
    if (unit === 'week' && Array.isArray(task.repeat_days) && task.repeat_days.length) {
      label += ' on ' + task.repeat_days.map(d => SHORT_DAYS[d] || d).join(', ');
    }
    return label;
  }
  return 'Repeats ' + task.repeat;
}

function selectList(name) {
  tasks.filter = name;
  document.querySelectorAll('#list-tabs [data-filter]').forEach(tab => {
    const active = tab.dataset.filter === name;
    tab.classList.toggle('active', active);
    tab.setAttribute('aria-pressed', String(active));
  });
  document.getElementById('category-input').value = name === 'All' ? '' : name;
  render();
}

function renderLists() {
  const names = listNames();
  const tabs = document.getElementById('list-tabs');
  tabs.querySelectorAll('.custom-list-tab').forEach(tab => tab.remove());
  const select = document.getElementById('category-input');
  const previous = select.value;
  select.replaceChildren(new Option('No list', ''));
  names.forEach(name => {
    const tab = document.createElement('button');
    tab.type = 'button';
    tab.className = 'tab custom-list-tab canva-button';
    tab.dataset.filter = name;
    tab.textContent = name;
    tab.setAttribute('aria-pressed', String(tasks.filter === name));
    tab.classList.toggle('active', tasks.filter === name);
    tab.addEventListener('click', () => selectList(name));
    tabs.insertBefore(tab, document.getElementById('new-list-tab'));
    select.add(new Option(name, name));
  });
  select.value = names.includes(previous) ? previous : names.includes(tasks.filter) ? tasks.filter : '';
  if (tasks.filter !== 'All' && !names.includes(tasks.filter)) tasks.filter = 'All';
}

function isCompleted(task) {
  if (!task.repeat || task.repeat === 'none') return !!task.completed;
  if (!task.completed_at) return false;
  const done = new Date(task.completed_at);
  const now = new Date();
  if (isNaN(done.getTime())) return false;

  if (task.repeat === 'daily') return done.toDateString() === now.toDateString();
  if (task.repeat === 'monthly') return done.getFullYear() === now.getFullYear() && done.getMonth() === now.getMonth();
  if (task.repeat === 'weekly') {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
    return done >= start && done <= now;
  }
  if (task.repeat === 'custom') {
    const interval = Math.max(1, Number(task.repeat_interval) || 1);
    const unit = task.repeat_unit || 'week';
    const msPerDay = 86400000;
    const doneDay = new Date(done.getFullYear(), done.getMonth(), done.getDate());
    const nowDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const diffDays = Math.floor((nowDay - doneDay) / msPerDay);

    if (unit === 'day') return diffDays >= 0 && diffDays < interval;
    if (unit === 'week') {
      if (Array.isArray(task.repeat_days) && task.repeat_days.length) {
        return doneDay.getTime() === nowDay.getTime();
      }
      return diffDays >= 0 && diffDays < interval * 7;
    }
    if (unit === 'month') {
      const monthsApart = (now.getFullYear() - done.getFullYear()) * 12 + (now.getMonth() - done.getMonth());
      return monthsApart >= 0 && monthsApart < interval;
    }
  }
  return !!task.completed;
}

function createTaskRow(task) {
  const row = document.createElement('li');
  row.className = 'task-row canva-list' + (isCompleted(task) ? ' done' : '');

  const check = document.createElement('button');
  check.type = 'button';
  check.className = 'check canva-button';
  check.setAttribute('aria-label', (isCompleted(task) ? 'Mark incomplete: ' : 'Complete: ') + task.title);
  check.appendChild(icon('check'));
  check.addEventListener('click', () => toggleTask(task, check));

  const middle = document.createElement('div');
  middle.className = 'task-main';

  const title = document.createElement('span');
  title.className = 'task-title canva-text';
  title.textContent = task.title;

  const metaParts = [
    task.category || 'No list',
    task.day ? task.day : '',
    formatRepeatLabel(task)
  ].filter(Boolean);

  const category = document.createElement('span');
  category.className = 'category-label canva-tag';
  category.textContent = metaParts.join(' · ');

  middle.append(title, category);

  const del = document.createElement('button');
  del.type = 'button';
  del.className = 'delete-btn canva-button';
  del.setAttribute('aria-label', 'Delete: ' + task.title);
  del.appendChild(icon('trash-2'));
  del.addEventListener('click', () => deleteTask(task, del));

  row.append(check, middle, del);
  return row;
}

function toggleDayBanner(dayName) {
  tasks.activeDay = dayName;
  document.getElementById('day-input').value = dayName;
  if (tasks.expandedDays.has(dayName)) {
    tasks.expandedDays.delete(dayName);
  } else {
    tasks.expandedDays.add(dayName);
  }
  render();
}

function render() {
  renderLists();
  const allTaskRecords = taskRecords();
  const filtered = allTaskRecords
    .filter(t => tasks.filter === 'All' || t.category === tasks.filter)
    .sort((a, b) => Number(isCompleted(a)) - Number(isCompleted(b)) || String(a.created_at).localeCompare(String(b.created_at)));

  dayBoard.replaceChildren();

  const groups = [
    ...DAYS_OF_WEEK.map(day => ({
      key: day,
      label: day,
      items: filtered.filter(t => t.day === day)
    })),
    {
      key: 'Unassigned',
      label: 'Any day',
      items: filtered.filter(t => !t.day)
    }
  ];

  groups.forEach(group => {
    if (group.key === 'Unassigned' && group.items.length === 0) return;

    const isDay = DAYS_OF_WEEK.includes(group.key);
    const section = document.createElement('div');
    const isSelected = isDay && tasks.activeDay === group.key;
    const isExpanded = tasks.expandedDays.has(group.key) || (group.items.length > 0 && tasks.expandedDays.size === 0);

    section.className = 'day-section' + (isSelected ? ' selected' : '') + (!isExpanded ? ' collapsed' : '');

    const banner = document.createElement('button');
    banner.type = 'button';
    banner.className = 'day-banner canva-button';
    banner.setAttribute('aria-expanded', String(isExpanded));

    const left = document.createElement('span');
    left.className = 'day-banner-left';
    const chev = icon('chevron-down');
    chev.classList.add('day-chevron');
    const label = document.createElement('span');
    label.textContent = group.label;
    left.append(chev, label);

    const right = document.createElement('span');
    right.className = 'day-banner-right';

    const doneCount = group.items.filter(isCompleted).length;
    const meta = document.createElement('span');
    meta.className = 'day-meta';
    meta.textContent = `${doneCount}/${group.items.length}`;
    right.appendChild(meta);

    const allDone = group.items.length > 0 && doneCount === group.items.length;
    if (allDone) {
      const tick = document.createElement('span');
      tick.className = 'day-tick';
      tick.setAttribute('aria-label', `${group.label} complete`);
      tick.appendChild(icon('check'));
      right.appendChild(tick);
    }

    banner.append(left, right);
    banner.addEventListener('click', () => {
      if (isDay) {
        toggleDayBanner(group.key);
      } else {
        if (tasks.expandedDays.has(group.key)) tasks.expandedDays.delete(group.key);
        else tasks.expandedDays.add(group.key);
        render();
      }
    });

    const ul = document.createElement('ul');
    ul.className = 'task-list canva-list';
    ul.hidden = !isExpanded;

    if (group.items.length === 0) {
      const emptyRow = document.createElement('li');
      emptyRow.className = 'task-row';
      const emptyText = document.createElement('span');
      emptyText.className = 'subtle';
      emptyText.textContent = `No tasks for ${group.label}.`;
      emptyRow.appendChild(emptyText);
      ul.appendChild(emptyRow);
    } else {
      group.items.forEach(task => ul.appendChild(createTaskRow(task)));
    }

    section.append(banner, ul);
    dayBoard.appendChild(section);
  });

  const empty = document.getElementById('empty-state');
  empty.hidden = allTaskRecords.length !== 0;
  empty.querySelector('strong').textContent = tasks.filter === 'All' ? "It's a fresh start" : 'Nothing here yet';
  empty.querySelector('p').textContent = tasks.filter === 'All' ? 'Add a task above to begin the climb.' : 'Add a task to this list or explore another list.';

  const dayTasks = allTaskRecords.filter(t => t.day === tasks.activeDay);
  const dayTotal = dayTasks.length;
  const dayCompleted = dayTasks.filter(isCompleted).length;
  const percent = dayTotal ? Math.round((dayCompleted / dayTotal) * 100) : 0;

  document.getElementById('task-count').textContent = allTaskRecords.length + (allTaskRecords.length === 1 ? ' task' : ' tasks');
  document.getElementById('active-day-label').textContent = tasks.activeDay;
  document.getElementById('progress-percent').textContent = percent + '%';
  document.getElementById('progress-fill').style.width = percent + '%';
  document.getElementById('progress-track').setAttribute('aria-valuenow', String(percent));
  document.getElementById('progress-caption').textContent = dayTotal
    ? `${dayCompleted} of ${dayTotal} ${tasks.activeDay} tasks completed`
    : `No tasks assigned to ${tasks.activeDay} yet.`;

  const totalCompleted = allTaskRecords.filter(isCompleted).length;
  [['first', 1], ['trail', 3], ['summit', 5]].forEach(([name, threshold]) => {
    const badge = document.getElementById('badge-' + name);
    const unlocked = totalCompleted >= threshold;
    badge.classList.toggle('unlocked', unlocked);
    badge.querySelector('.badge-state').replaceChildren(...(unlocked ? [icon('check-circle-2')] : []));
  });

  lucide.createIcons();
}

async function toggleTask(task, button) {
  if (!tasks.ready) return message('Tasks are still loading. Please try again.');
  button.disabled = true;
  message('');
  const completed = !isCompleted(task);
  const updated = {
    ...task,
    completed,
    completed_at: completed ? new Date().toISOString() : ''
  };
  try {
    if (window.dataSdk && typeof window.dataSdk.update === 'function') {
      const result = await window.dataSdk.update(updated);
      if (!result || !result.isOk) {
        message('Could not update that task. Please try again.');
      }
    } else {
      tasks.records = tasks.records.map(r => (r === task || (r.id && r.id === task.id) ? updated : r));
      saveLocalRecords(tasks.records);
      render();
    }
  } catch (e) {
    message('Could not update that task. Please try again.');
  }
  button.disabled = false;
}

async function deleteTask(task, button) {
  if (!tasks.ready) return message('Tasks are still loading. Please try again.');
  button.disabled = true;
  message('');
  try {
    if (window.dataSdk && typeof window.dataSdk.delete === 'function') {
      const result = await window.dataSdk.delete(task);
      if (!result || !result.isOk) {
        message('Could not delete that task. Please try again.');
        button.disabled = false;
      }
    } else {
      tasks.records = tasks.records.filter(r => r !== task && (!r.id || r.id !== task.id));
      saveLocalRecords(tasks.records);
      render();
    }
  } catch (e) {
    message('Could not delete that task. Please try again.');
    button.disabled = false;
  }
}

document.getElementById('add-form').addEventListener('submit', async event => {
  event.preventDefault();
  const input = document.getElementById('task-input');
  const title = input.value.trim();
  if (!title) {
    message('Enter a task to get started.');
    input.focus();
    return;
  }
  if (!tasks.ready) return message('Tasks are still loading. Please try again.');

  const chosenList = document.getElementById('category-input').value;
  if (chosenList && !listNames().includes(chosenList)) {
    message('Choose an existing list or No list.');
    return;
  }
  if (tasks.records.length >= 999) {
    return message('The 999-item limit has been reached. Delete a task to add another.');
  }

  const chosenDay = document.getElementById('day-input').value;
  const chosenRepeat = repeatSelect.value;
  const repeatInterval = Math.max(1, Number(customIntervalInput.value) || 1);
  const repeatUnit = customUnitSelect.value;
  const repeatDays = repeatUnit === 'week' ? selectedCustomWeekdays() : [];

  if (chosenDay && DAYS_OF_WEEK.includes(chosenDay)) {
    tasks.activeDay = chosenDay;
    tasks.expandedDays.add(chosenDay);
  }

  const button = document.getElementById('add-button');
  button.disabled = true;
  button.textContent = 'Adding…';
  message('');

  const newTask = {
    id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
    title,
    category: chosenList,
    day: chosenDay,
    completed: false,
    created_at: new Date().toISOString(),
    kind: 'task',
    repeat: chosenRepeat,
    repeat_interval: repeatInterval,
    repeat_unit: repeatUnit,
    repeat_days: repeatDays,
    completed_at: ''
  };

  try {
    if (window.dataSdk && typeof window.dataSdk.create === 'function') {
      const result = await window.dataSdk.create(newTask);
      if (result && result.isOk) {
        input.value = '';
        input.focus();
      } else {
        message('Could not add your task. Please try again.');
      }
    } else {
      tasks.records = [...tasks.records, newTask];
      saveLocalRecords(tasks.records);
      render();
      input.value = '';
      input.focus();
    }
  } catch (e) {
    message('Could not add your task. Please try again.');
  }
  button.disabled = false;
  button.innerHTML = '<i data-lucide="plus"></i> Add task';
  lucide.createIcons();
});

document.querySelector('#list-tabs [data-filter="All"]').addEventListener('click', () => selectList('All'));

const newListForm = document.getElementById('new-list-form');
const newListTab = document.getElementById('new-list-tab');

function closeListForm() {
  newListForm.hidden = true;
  newListTab.setAttribute('aria-expanded', 'false');
}

newListTab.addEventListener('click', () => {
  newListForm.hidden = !newListForm.hidden;
  newListTab.setAttribute('aria-expanded', String(!newListForm.hidden));
  if (!newListForm.hidden) document.getElementById('new-list-input').focus();
});

document.getElementById('cancel-list-button').addEventListener('click', () => {
  closeListForm();
  newListTab.focus();
});

newListForm.addEventListener('submit', async event => {
  event.preventDefault();
  const input = document.getElementById('new-list-input');
  const name = input.value.trim();
  if (!name) {
    message('Enter a name for your list.');
    input.focus();
    return;
  }
  if (name.toLowerCase() === 'all' || listNames().some(n => n.toLowerCase() === name.toLowerCase())) {
    message('That list name is already in use.');
    input.focus();
    return;
  }
  if (!tasks.ready) return message('Lists are still loading. Please try again.');
  if (tasks.records.length >= 999) return message('The 999-item limit has been reached.');

  const button = document.getElementById('create-list-button');
  button.disabled = true;
  button.textContent = 'Creating…';
  message('');

  const newList = {
    id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
    title: name,
    category: name,
    completed: false,
    created_at: new Date().toISOString(),
    kind: 'list'
  };

  try {
    if (window.dataSdk && typeof window.dataSdk.create === 'function') {
      const result = await window.dataSdk.create(newList);
      if (result && result.isOk) {
        input.value = '';
        closeListForm();
        selectList(name);
      } else {
        message('Could not create your list. Please try again.');
      }
    } else {
      tasks.records = [...tasks.records, newList];
      saveLocalRecords(tasks.records);
      input.value = '';
      closeListForm();
      selectList(name);
    }
  } catch (e) {
    message('Could not create your list. Please try again.');
  }
  button.disabled = false;
  button.textContent = 'Create list';
});

tasks.records = loadLocalRecords();
syncCustomRepeatUI();
render();
setInterval(render, 60000);

(async () => {
  if (!window.dataSdk || typeof window.dataSdk.init !== 'function') {
    tasks.ready = true;
    return;
  }
  try {
    const result = await window.dataSdk.init({
      onDataChanged(data) {
        tasks.records = Array.isArray(data) ? data : [];
        saveLocalRecords(tasks.records);
        render();
      }
    });
    tasks.ready = true;
    if (!result || !result.isOk) {
      message('Using local browser storage for your tasks and lists.');
    }
  } catch (e) {
    tasks.ready = true;
    message('Using local browser storage for your tasks and lists.');
  }
})();