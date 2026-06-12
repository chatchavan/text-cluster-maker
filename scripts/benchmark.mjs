// Benchmarks the clustering architectures against the generated test data.
// Usage: node scripts/benchmark.mjs [--quick]
//   --quick: skip the slow LLM-per-answer runs, keep embedding sweep + hybrid
// Output: CLAUDE.local.workspace/benchmark-results.md (and stdout)

import { readFileSync, writeFileSync } from 'node:fs';
import { Agent, setGlobalDispatcher } from 'undici';
import { clusterAnswers, MISC_INDEX } from '../web/js/engine.js';
import { parseDelimited } from '../web/js/csv.js';
import { CASES } from './cases.mjs';

setGlobalDispatcher(new Agent({ headersTimeout: 0, bodyTimeout: 0 }));

const QUICK = process.argv.includes('--quick');
const CHAT_MODELS = ['google/gemma-4-26b-a4b-qat', 'qwen2.5-vl-3b-instruct', 'openai/gpt-oss-20b'];
const EMBED_THRESHOLDS = [0.45, 0.5, 0.55, 0.6, 0.65, 0.7];

function loadCase(testCase) {
  const rows = parseDelimited(readFileSync(testCase.file, 'utf8'), ',').filter((r) => r.length >= 2);
  const header = rows[0].map((h) => h.trim());
  if (header[0] !== 'answer') throw new Error(`${testCase.file}: unexpected header ${header}`);
  const labels = testCase.themes.map((t) => t.label);
  return rows.slice(1).map(([answer, label]) => ({
    answer,
    expected: label === 'none' ? MISC_INDEX : labels.indexOf(label),
  }));
}

async function run(testCase, data, options) {
  const themes = testCase.themes.map((t) => t.description);
  const { results, durationMs } = await clusterAnswers({
    themes,
    answers: data.map((d) => d.answer),
    options: { ...options, includeMisc: true },
  });
  const correct = results.filter((r, i) => r.themeIndex === data[i].expected).length;
  const llmCalls = results.filter((r) => r.via === 'llm').length;
  return {
    accuracy: correct / data.length,
    seconds: durationMs / 1000,
    llmCalls,
    n: data.length,
  };
}

const report = [];
const say = (line) => {
  console.log(line);
  report.push(line);
};

say(`# Benchmark results (${new Date().toISOString().slice(0, 16)})`);
say('');

for (const testCase of CASES) {
  const data = loadCase(testCase);
  say(`## ${testCase.file} — ${data.length} answers`);
  say('');
  say('| architecture | model / params | accuracy | time (s) | LLM calls |');
  say('|---|---|---|---|---|');

  // Embedding threshold sweep (cheap).
  for (const threshold of EMBED_THRESHOLDS) {
    const r = await run(testCase, data, { architecture: 'embedding', miscSimilarityThreshold: threshold });
    say(`| embedding | misc-threshold ${threshold} | ${(r.accuracy * 100).toFixed(0)}% | ${r.seconds.toFixed(1)} | 0 |`);
  }

  const tryRun = async (label, options) => {
    try {
      const r = await run(testCase, data, options);
      say(`| ${options.architecture} | ${label} | ${(r.accuracy * 100).toFixed(0)}% | ${r.seconds.toFixed(1)} | ${r.llmCalls} |`);
    } catch (err) {
      say(`| ${options.architecture} | ${label} | ERROR | — | ${err.message.slice(0, 80)} |`);
    }
  };

  // Hybrid with each chat model, plus a stricter-confidence variant that
  // escalates fewer answers to the LLM.
  for (const model of QUICK ? CHAT_MODELS.slice(0, 1) : CHAT_MODELS) {
    await tryRun(model, { architecture: 'hybrid', model });
  }
  await tryRun(`${CHAT_MODELS[0]} margin .02 minSim .5`, {
    architecture: 'hybrid',
    model: CHAT_MODELS[0],
    hybridMargin: 0.02,
    hybridMinSimilarity: 0.5,
  });

  // LLM per answer (slow).
  if (!QUICK) {
    for (const model of CHAT_MODELS) {
      await tryRun(model, { architecture: 'llm', model });
    }
  }
  say('');
}

writeFileSync('CLAUDE.local.workspace/benchmark-results.md', report.join('\n') + '\n');
console.log('\nWritten to CLAUDE.local.workspace/benchmark-results.md');
