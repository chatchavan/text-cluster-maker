// Cluster-set persistence in localStorage.
// Each set lives under its own key so multiple windows can edit different
// sets without clobbering each other; an index key lists the ids.

const INDEX_KEY = 'tcm.setIds';
const SET_PREFIX = 'tcm.set.';
const SELECTED_KEY = 'tcm.selectedSet'; // sessionStorage: per-window selection

function readIndex() {
  try {
    return JSON.parse(localStorage.getItem(INDEX_KEY)) ?? [];
  } catch {
    return [];
  }
}

function writeIndex(ids) {
  localStorage.setItem(INDEX_KEY, JSON.stringify(ids));
}

export function newSetId() {
  return `set-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function emptySet(name = 'Untitled set') {
  return { id: newSetId(), name, themes: '', answers: [], includeMisc: false };
}

export function listSets() {
  return readIndex()
    .map((id) => {
      const set = loadSet(id);
      return set ? { id, name: set.name } : null;
    })
    .filter(Boolean);
}

export function loadSet(id) {
  try {
    return JSON.parse(localStorage.getItem(SET_PREFIX + id));
  } catch {
    return null;
  }
}

export function saveSet(set) {
  localStorage.setItem(SET_PREFIX + set.id, JSON.stringify(set));
  const ids = readIndex();
  if (!ids.includes(set.id)) {
    ids.push(set.id);
    writeIndex(ids);
  }
}

export function deleteSet(id) {
  localStorage.removeItem(SET_PREFIX + id);
  writeIndex(readIndex().filter((x) => x !== id));
}

export function getSelectedSetId() {
  return sessionStorage.getItem(SELECTED_KEY);
}

export function setSelectedSetId(id) {
  sessionStorage.setItem(SELECTED_KEY, id);
}

// Fires callback when another window changes any set data.
export function onExternalChange(callback) {
  window.addEventListener('storage', (e) => {
    if (e.key === INDEX_KEY || e.key?.startsWith(SET_PREFIX)) callback(e);
  });
}
