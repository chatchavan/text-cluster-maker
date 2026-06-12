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
  $('question').value = set.question ?? '';
  $('themes').value = set.themes;
  $('misc').checked = !!set.includeMisc;
  renderResults();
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

// The clustering result lives in currentSet.result and is saved with the set:
//   { themes: [string], includeMisc, clusteredAt,
//     clusters: [[{text, via}, ...] per theme], misc: [{text, via}, ...] }
// Manual drag corrections mutate it, so exports and the presentation window
// always reflect what is on screen.

let resultCards = null; // { clusters: [holder...], misc: holder|null } for streaming appends
let dragSrc = null; // { cluster: number|'misc', index: number }

function bucketOf(result, key) {
  return key === 'misc' ? result.misc : result.clusters[key];
}

function moveResultItem(src, dstCluster, dstIndex) {
  const r = currentSet.result;
  const srcArr = bucketOf(r, src.cluster);
  const dstArr = bucketOf(r, dstCluster);
  const [item] = srcArr.splice(src.index, 1);
  if (srcArr === dstArr && dstIndex > src.index) dstIndex -= 1;
  dstArr.splice(dstIndex, 0, item);
  scheduleSave();
  renderResults();
}

function clearDropMarkers() {
  document.querySelectorAll('.drop-before, .drop-after, .drop-into').forEach((el) => {
    el.classList.remove('drop-before', 'drop-after', 'drop-into');
  });
}

function renderResultItem(item, clusterKey, index) {
  const div = document.createElement('div');
  div.className = 'clustered-answer';
  div.draggable = true;
  const handle = document.createElement('span');
  handle.className = 'drag-handle';
  handle.textContent = '⠿';
  handle.title = 'Drag to reorder or move to another theme';
  const text = document.createElement('span');
  text.className = 'answer-text';
  text.textContent = item.text;
  const badge = document.createElement('span');
  badge.className = 'via';
  badge.textContent = item.via;
  badge.title = item.via === 'embedding' ? 'assigned by embedding similarity' : 'assigned by the LLM';
  div.append(handle, text, badge);

  div.addEventListener('dragstart', (e) => {
    dragSrc = { cluster: clusterKey, index };
    e.dataTransfer.effectAllowed = 'move';
    div.classList.add('dragging');
  });
  div.addEventListener('dragend', () => {
    dragSrc = null;
    div.classList.remove('dragging');
    clearDropMarkers();
  });
  div.addEventListener('dragover', (e) => {
    if (!dragSrc) return;
    e.preventDefault();
    e.stopPropagation();
    clearDropMarkers();
    const before = e.offsetY < div.offsetHeight / 2;
    div.classList.add(before ? 'drop-before' : 'drop-after');
  });
  div.addEventListener('drop', (e) => {
    if (!dragSrc) return;
    e.preventDefault();
    e.stopPropagation();
    const before = e.offsetY < div.offsetHeight / 2;
    moveResultItem(dragSrc, clusterKey, index + (before ? 0 : 1));
  });
  return div;
}

function makeResultCard(title, isMisc, clusterKey) {
  const card = document.createElement('div');
  card.className = isMisc ? 'theme-card misc' : 'theme-card';
  const h3 = document.createElement('h3');
  const titleSpan = document.createElement('span');
  titleSpan.textContent = title;
  const count = document.createElement('span');
  count.className = 'count';
  h3.append(titleSpan, count);
  const items = document.createElement('div');
  items.className = 'card-items';
  card.append(h3, items);

  // Dropping on the card (not on a specific answer) appends to its end.
  items.addEventListener('dragover', (e) => {
    if (!dragSrc) return;
    e.preventDefault();
    clearDropMarkers();
    items.classList.add('drop-into');
  });
  items.addEventListener('drop', (e) => {
    if (!dragSrc) return;
    e.preventDefault();
    moveResultItem(dragSrc, clusterKey, bucketOf(currentSet.result, clusterKey).length);
  });
  return { card, items, count, n: 0 };
}

function setCardCount(holder, n) {
  holder.n = n;
  holder.count.textContent = ` (${n})`;
  let empty = holder.items.querySelector('.empty');
  if (n === 0 && !empty) {
    empty = document.createElement('div');
    empty.className = 'empty';
    empty.textContent = 'no answers';
    holder.items.appendChild(empty);
  } else if (n > 0 && empty) {
    empty.remove();
  }
}

function renderResults() {
  const r = currentSet.result;
  const section = $('results-section');
  const results = $('results');
  results.innerHTML = '';
  resultCards = null;
  if (!r) {
    section.hidden = true;
    return;
  }
  section.hidden = false;
  $('result-meta').textContent = r.clusteredAt
    ? `clustered ${new Date(r.clusteredAt).toLocaleString()}`
    : '';
  const cards = r.themes.map((theme, i) => {
    const holder = makeResultCard(`Theme ${i + 1} — ${themeTitle(theme)}`, false, i);
    r.clusters[i].forEach((item, j) => holder.items.appendChild(renderResultItem(item, i, j)));
    setCardCount(holder, r.clusters[i].length);
    results.appendChild(holder.card);
    return holder;
  });
  let miscCard = null;
  if (r.includeMisc || r.misc.length > 0) {
    miscCard = makeResultCard('Misc — fits no theme', true, 'misc');
    r.misc.forEach((item, j) => miscCard.items.appendChild(renderResultItem(item, 'misc', j)));
    setCardCount(miscCard, r.misc.length);
    results.appendChild(miscCard.card);
  }
  resultCards = { clusters: cards, misc: miscCard };
}

// Streaming path: append one freshly classified answer without re-rendering
// (a full re-render would replay the appear animation on every card).
function appendStreamedItem(clusterKey, item) {
  const holder = clusterKey === 'misc' ? resultCards?.misc : resultCards?.clusters[clusterKey];
  if (!holder) return;
  const index = bucketOf(currentSet.result, clusterKey).length - 1;
  setCardCount(holder, index + 1);
  holder.items.appendChild(renderResultItem(item, clusterKey, index));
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
  // LLM-backed architectures may return Misc even when the checkbox is off
  // (e.g. an unparseable answer), so always keep the bucket available.
  currentSet.result = {
    themes,
    includeMisc: includeMisc || architecture !== 'embedding',
    clusteredAt: Date.now(),
    clusters: themes.map(() => []),
    misc: [],
  };
  renderResults();
  scheduleSave();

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
        const clusterKey = themeIndex === MISC_INDEX ? 'misc' : themeIndex;
        const item = { text: answers[i], via };
        bucketOf(currentSet.result, clusterKey).push(item);
        appendStreamedItem(clusterKey, item);
        done += 1;
        progress.textContent =
          `${done}/${answers.length} classified · ${((Date.now() - started) / 1000).toFixed(0)}s`;
        scheduleSave(); // streams live updates to presentation windows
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

function downloadFile(content, filename, type) {
  const blob = new Blob([content], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

function safeFilename() {
  return currentSet.name.replace(/[^\w-]+/g, '_');
}

function exportSetJson() {
  flushSave();
  downloadFile(JSON.stringify(currentSet, null, 2), `${safeFilename()}.json`, 'application/json');
}

function exportMarkdown() {
  const r = currentSet.result;
  if (!r) return;
  const lines = [`# ${currentSet.name}`, new Date().toISOString().slice(0, 10), ''];
  r.themes.forEach((theme, i) => {
    lines.push(`## ${theme}`, '');
    for (const item of r.clusters[i]) lines.push(item.text, '');
  });
  if (r.misc.length > 0) {
    lines.push('## Misc', '');
    for (const item of r.misc) lines.push(item.text, '');
  }
  downloadFile(lines.join('\n'), `${safeFilename()}.md`, 'text/markdown');
}

// ---------- presentation window ----------

function openPresentation() {
  flushSave(); // the presentation window reads the set from localStorage
  window.open(
    `present.html?set=${encodeURIComponent(currentSet.id)}`,
    `tcm-present-${currentSet.id}`,
    'popup=yes,width=1280,height=800',
  );
}

// ---------- settings ----------

const HIDE_VIA_KEY = 'tcm.hideVia';

function applyHideVia(hide) {
  $('results').classList.toggle('hide-via', hide);
  $('hide-via').checked = hide;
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
  $('question').addEventListener('input', () => {
    currentSet.question = $('question').value;
    scheduleSave();
  });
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
  $('present').addEventListener('click', openPresentation);
  $('export-md').addEventListener('click', exportMarkdown);
  $('hide-via').addEventListener('change', () => {
    localStorage.setItem(HIDE_VIA_KEY, $('hide-via').checked ? '1' : '');
    applyHideVia($('hide-via').checked);
  });
  applyHideVia(localStorage.getItem(HIDE_VIA_KEY) === '1');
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
