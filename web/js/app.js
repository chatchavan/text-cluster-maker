import { listModels, DEFAULT_BASE_URL } from './lmstudio.js';
import { clusterAnswers, MISC_INDEX, DEFAULT_OPTIONS } from './engine.js';
import { parseAnswersCsv, parsePastedAnswers } from './csv.js';
import * as store from './storage.js';

const $ = (id) => document.getElementById(id);

let currentSet = null;
let abortController = null;
let saveTimer = null;

// ---------- persistence ----------

function scheduleSave() {
  clearTimeout(saveTimer);
  const set = currentSet;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    store.saveSet(set);
    renderSetList();
  }, 300);
}

// A pending debounced save must land before currentSet switches away.
function flushSave() {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
    store.saveSet(currentSet);
  }
}

function selectSet(id) {
  flushSave();
  const set = store.loadSet(id);
  if (!set) return;
  currentSet = set;
  store.setSelectedSetId(id);
  $('set-name').textContent = set.name;
  $('themes').value = set.themes;
  $('misc').checked = !!set.includeMisc;
  $('results').innerHTML = '';
  renderAnswers();
  renderSetList();
}

function createSet() {
  const set = store.emptySet(`Set ${store.listSets().length + 1}`);
  store.saveSet(set);
  selectSet(set.id);
}

// ---------- sidebar ----------

function renderSetList() {
  const ul = $('set-list');
  ul.innerHTML = '';
  for (const { id, name } of store.listSets()) {
    const li = document.createElement('li');
    li.classList.toggle('selected', id === currentSet?.id);
    const span = document.createElement('span');
    span.textContent = name;
    li.appendChild(span);
    const del = document.createElement('button');
    del.className = 'delete';
    del.textContent = '✕';
    del.title = 'Delete this set';
    del.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!confirm(`Delete set "${name}"?`)) return;
      store.deleteSet(id);
      if (id === currentSet?.id) {
        const rest = store.listSets();
        rest.length > 0 ? selectSet(rest[0].id) : createSet();
      } else {
        renderSetList();
      }
    });
    li.appendChild(del);
    li.addEventListener('click', () => selectSet(id));
    ul.appendChild(li);
  }
}

// ---------- answers table ----------

function renderAnswers() {
  const tbody = $('answers-body');
  tbody.innerHTML = '';
  currentSet.answers.forEach((answer, i) => {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    const cell = document.createElement('div');
    cell.className = 'answer-cell';
    cell.contentEditable = 'plaintext-only';
    cell.spellcheck = false;
    cell.textContent = answer;
    cell.addEventListener('blur', () => {
      const text = cell.innerText.trim();
      if (text === '') {
        currentSet.answers.splice(i, 1);
        renderAnswers();
      } else if (text !== currentSet.answers[i]) {
        currentSet.answers[i] = text;
      }
      scheduleSave();
    });
    td.appendChild(cell);
    tr.appendChild(td);
    const tdDel = document.createElement('td');
    const del = document.createElement('button');
    del.className = 'row-delete';
    del.textContent = '✕';
    del.title = 'Remove this answer';
    del.addEventListener('click', () => {
      currentSet.answers.splice(i, 1);
      renderAnswers();
      scheduleSave();
    });
    tdDel.appendChild(del);
    tr.appendChild(tdDel);
    tbody.appendChild(tr);
  });
  $('answer-count').textContent =
    `${currentSet.answers.length} answer${currentSet.answers.length === 1 ? '' : 's'}`;
}

function addAnswers(answers) {
  currentSet.answers.push(...answers);
  renderAnswers();
  scheduleSave();
}

function setupPasteTarget() {
  const target = $('paste-target');
  target.addEventListener('paste', (e) => {
    e.preventDefault();
    const text = e.clipboardData.getData('text/plain');
    const answers = parsePastedAnswers(text);
    if (answers.length > 0) addAnswers(answers);
    target.textContent = '';
  });
  target.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      const text = target.innerText.trim();
      if (text) addAnswers([text]);
      target.textContent = '';
    }
  });
}

// ---------- models / status ----------

async function loadModelLists() {
  const status = $('lm-status');
  try {
    const models = await listModels();
    const chatModels = models.filter((m) => !m.toLowerCase().includes('embed'));
    const embedModels = models.filter((m) => m.toLowerCase().includes('embed'));
    fillSelect($('model'), chatModels, DEFAULT_OPTIONS.model);
    fillSelect($('embedding-model'), embedModels, DEFAULT_OPTIONS.embeddingModel);
    status.textContent = `LM Studio connected · ${models.length} models`;
    status.className = 'status ok';
    if (embedModels.length === 0) {
      status.textContent += ' · no embedding model: load one for embeddings/hybrid';
      status.className = 'status err';
    }
  } catch {
    status.textContent =
      `Cannot reach LM Studio at ${DEFAULT_BASE_URL} — start it with CORS enabled (lms server start --cors)`;
    status.className = 'status err';
  }
}

function fillSelect(select, options, preferred) {
  select.innerHTML = '';
  for (const value of options) {
    const opt = document.createElement('option');
    opt.value = value;
    opt.textContent = value;
    select.appendChild(opt);
  }
  if (options.includes(preferred)) select.value = preferred;
}

// ---------- clustering ----------

function themeList() {
  return $('themes').value
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
}

function themeTitle(theme) {
  return theme.length > 90 ? `${theme.slice(0, 90)}…` : theme;
}

function buildResultCards(themes, includeMisc) {
  const results = $('results');
  results.innerHTML = '';
  const cards = themes.map((theme, i) => makeCard(`Theme ${i + 1} — ${themeTitle(theme)}`, false));
  let miscCard = null;
  if (includeMisc) miscCard = makeCard('Misc — fits no theme', true);
  return { cards, miscCard };

  function makeCard(title, isMisc) {
    const card = document.createElement('div');
    card.className = isMisc ? 'theme-card misc' : 'theme-card';
    const h3 = document.createElement('h3');
    const titleSpan = document.createElement('span');
    titleSpan.textContent = title;
    const count = document.createElement('span');
    count.className = 'count';
    count.textContent = ' (0)';
    h3.append(titleSpan, count);
    card.appendChild(h3);
    const empty = document.createElement('div');
    empty.className = 'empty';
    empty.textContent = 'no answers yet';
    card.appendChild(empty);
    results.appendChild(card);
    return { card, count, n: 0 };
  }
}

function appendToCard(holder, answer, via) {
  holder.card.querySelector('.empty')?.remove();
  const div = document.createElement('div');
  div.className = 'clustered-answer';
  div.textContent = answer;
  const badge = document.createElement('span');
  badge.className = 'via';
  badge.textContent = via;
  badge.title = via === 'embedding' ? 'assigned by embedding similarity' : 'assigned by the LLM';
  div.appendChild(badge);
  holder.card.appendChild(div);
  holder.n += 1;
  holder.count.textContent = ` (${holder.n})`;
}

async function runClustering() {
  const themes = themeList();
  const answers = [...currentSet.answers];
  const progress = $('progress');
  if (themes.length < 2) {
    progress.textContent = 'Define at least two themes first.';
    progress.className = 'status err';
    return;
  }
  if (answers.length === 0) {
    progress.textContent = 'Add some answers first.';
    progress.className = 'status err';
    return;
  }

  const includeMisc = $('misc').checked;
  const architecture = $('architecture').value;
  const { cards, miscCard } = buildResultCards(themes, includeMisc || architecture !== 'embedding');

  abortController = new AbortController();
  $('cluster').disabled = true;
  $('cancel').hidden = false;
  progress.className = 'status';
  const started = Date.now();
  let done = 0;

  try {
    const { durationMs } = await clusterAnswers({
      themes,
      answers,
      signal: abortController.signal,
      options: {
        architecture,
        model: $('model').value,
        embeddingModel: $('embedding-model').value,
        includeMisc,
      },
      onResult: (i, { themeIndex, via }) => {
        const holder = themeIndex === MISC_INDEX ? miscCard : cards[themeIndex];
        if (holder) appendToCard(holder, answers[i], via);
        done += 1;
        progress.textContent =
          `${done}/${answers.length} classified · ${((Date.now() - started) / 1000).toFixed(0)}s`;
      },
    });
    progress.textContent = `Done: ${answers.length} answers in ${(durationMs / 1000).toFixed(1)}s`;
    progress.className = 'status ok';
  } catch (err) {
    if (err.name === 'AbortError') {
      progress.textContent = `Cancelled after ${done}/${answers.length}`;
    } else {
      progress.textContent = `Error: ${err.message}`;
      progress.className = 'status err';
    }
  } finally {
    $('cluster').disabled = false;
    $('cancel').hidden = true;
    abortController = null;
  }
}

// ---------- import / export ----------

function exportSetJson() {
  const blob = new Blob([JSON.stringify(currentSet, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${currentSet.name.replace(/[^\w-]+/g, '_')}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
}

async function importSetJson(file) {
  try {
    const set = JSON.parse(await file.text());
    if (typeof set.themes !== 'string' || !Array.isArray(set.answers)) {
      throw new Error('not a cluster-set file');
    }
    set.id = store.newSetId(); // never overwrite an existing set
    set.name = set.name || file.name.replace(/\.json$/, '');
    store.saveSet(set);
    selectSet(set.id);
  } catch (err) {
    alert(`Could not import: ${err.message}`);
  }
}

// ---------- wiring ----------

function init() {
  $('themes').addEventListener('input', () => {
    currentSet.themes = $('themes').value;
    scheduleSave();
  });
  $('misc').addEventListener('change', () => {
    currentSet.includeMisc = $('misc').checked;
    scheduleSave();
  });
  $('set-name').addEventListener('blur', () => {
    const name = $('set-name').textContent.trim() || 'Untitled set';
    $('set-name').textContent = name;
    currentSet.name = name;
    scheduleSave();
  });
  $('set-name').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      $('set-name').blur();
    }
  });
  $('new-set').addEventListener('click', createSet);
  $('export-set').addEventListener('click', exportSetJson);
  $('import-set').addEventListener('change', (e) => {
    if (e.target.files[0]) importSetJson(e.target.files[0]);
    e.target.value = '';
  });
  $('csv-file').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (file) addAnswers(parseAnswersCsv(await file.text()));
    e.target.value = '';
  });
  $('clear-answers').addEventListener('click', () => {
    if (currentSet.answers.length === 0 || confirm('Remove all answers?')) {
      currentSet.answers = [];
      renderAnswers();
      scheduleSave();
    }
  });
  $('cluster').addEventListener('click', runClustering);
  $('cancel').addEventListener('click', () => abortController?.abort());
  setupPasteTarget();

  store.onExternalChange(() => renderSetList());
  window.addEventListener('beforeunload', flushSave);

  const sets = store.listSets();
  const remembered = store.getSelectedSetId();
  if (remembered && sets.some((s) => s.id === remembered)) {
    selectSet(remembered);
  } else if (sets.length > 0) {
    selectSet(sets[0].id);
  } else {
    createSet();
  }
  loadModelLists();
}

init();
