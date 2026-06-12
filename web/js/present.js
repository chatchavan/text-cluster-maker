// Audience-facing presentation view. Renders the set's clustering result from
// localStorage and re-renders on storage events, so it live-updates while the
// main window clusters or the instructor drags answers around.

import { loadSet } from './storage.js';

const setId = new URLSearchParams(location.search).get('set');

function render() {
  const set = setId ? loadSet(setId) : null;
  const result = set?.result;
  document.getElementById('title').textContent = set?.name ?? 'Unknown set';
  document.title = `${set?.name ?? 'Presentation'} — Text Cluster Maker`;
  const questionEl = document.getElementById('question');
  questionEl.textContent = set?.question ?? '';
  questionEl.hidden = !set?.question;
  const grid = document.getElementById('grid');
  grid.innerHTML = '';
  document.getElementById('empty-note').hidden = !!result;
  if (!result) return;

  const total = result.clusters.reduce((n, c) => n + c.length, 0) + result.misc.length;
  document.getElementById('meta').textContent = `${total} answers`;

  const sections = result.themes.map((theme, i) => ({ title: theme, items: result.clusters[i], misc: false }));
  if (result.misc.length > 0) sections.push({ title: 'Misc', items: result.misc, misc: true });

  for (const section of sections) {
    const card = document.createElement('section');
    card.className = section.misc ? 'cluster misc' : 'cluster';
    const h2 = document.createElement('h2');
    h2.textContent = section.title;
    const count = document.createElement('span');
    count.className = 'count';
    count.textContent = String(section.items.length);
    h2.appendChild(count);
    card.appendChild(h2);
    for (const item of section.items) {
      const p = document.createElement('p');
      p.textContent = item.text;
      card.appendChild(p);
    }
    grid.appendChild(card);
  }
}

window.addEventListener('storage', (e) => {
  if (e.key === `tcm.set.${setId}`) render();
});
render();
