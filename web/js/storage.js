// Cluster-set persistence in localStorage.
// Each set lives under its own key; the list is derived by scanning keys.
// No shared index key on purpose: read-modify-write of an index races when
// several windows save sets at the same time and silently loses sets.

const SET_PREFIX = 'tcm.set.';
const SELECTED_KEY = 'tcm.selectedSet'; // sessionStorage: per-window selection

export function newSetId() {
  return `set-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function emptySet(name = 'Untitled set') {
  return { id: newSetId(), name, question: '', themes: '', answers: [], includeMisc: false, createdAt: Date.now() };
}

export function listSets() {
  const sets = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key?.startsWith(SET_PREFIX)) continue;
    const set = loadSet(key.slice(SET_PREFIX.length));
    if (set) sets.push({ id: set.id, name: set.name, createdAt: set.createdAt ?? 0 });
  }
  return sets.sort((a, b) => a.createdAt - b.createdAt);
}

export function loadSet(id) {
  try {
    return JSON.parse(localStorage.getItem(SET_PREFIX + id));
  } catch {
    return null;
  }
}

export function saveSet(set) {
  if (!set.createdAt) set.createdAt = Date.now();
  localStorage.setItem(SET_PREFIX + set.id, JSON.stringify(set));
}

export function deleteSet(id) {
  localStorage.removeItem(SET_PREFIX + id);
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
    if (e.key?.startsWith(SET_PREFIX)) callback(e);
  });
}
