// Generates the two Norman-principles test datasets via LM Studio.
// Usage: node scripts/generate-testdata.mjs
// Output: testdata/case1-affordance.csv, testdata/case2-feedback.csv
//         (columns: answer,expected_theme)

import { writeFileSync, mkdirSync } from 'node:fs';
import { Agent, setGlobalDispatcher } from 'undici';
import { chatCompletion } from '../web/js/lmstudio.js';
import { CASES, NONE_DESCRIPTION } from './cases.mjs';

// The model reasons before answering; long generations can exceed undici's
// default 5-minute headers timeout, so lift it.
setGlobalDispatcher(new Agent({ headersTimeout: 0, bodyTimeout: 0 }));

const MODEL = 'google/gemma-4-26b-a4b-qat';
const PER_THEME = 11;
const NONE_COUNT = 6; // answers that fit no theme
const BATCH_SIZE = 7; // answers per LLM call; small enough to keep latency sane
const CONCURRENCY = 4; // matches LM Studio's parallel slots

// NOTE: do not use response_format/json_schema here — constrained generation
// stalls reasoning models (gemma) in LM Studio. Ask for JSON in plain text
// and extract the array from the content instead.
function extractJsonArray(text) {
  const start = text.indexOf('[');
  const end = text.lastIndexOf(']');
  if (start < 0 || end <= start) throw new Error(`no JSON array in model output: ${text.slice(0, 200)}`);
  return JSON.parse(text.slice(start, end + 1));
}

async function generateBatch(question, description, count) {
  const content = await chatCompletion({
    model: MODEL,
    temperature: 0.9,
    maxTokens: 6000,
    messages: [
      {
        role: 'system',
        content:
          'You simulate real undergraduate students answering an in-class free-text question in a design course. ' +
          'Write realistic, distinct answers: vary length (a few words up to 4 sentences), vocabulary and tone; ' +
          'include some informal phrasing, hedging ("I think...", "maybe"), and occasional small typos or grammar slips. ' +
          'Never number the answers and never mention the theme description. ' +
          'Output ONLY a JSON array of strings — no prose, no code fences, no keys.',
      },
      {
        role: 'user',
        content:
          `The question asked to students was:\n"${question}"\n\n` +
          `Generate exactly ${count} distinct student answers that ALL match this profile:\n${description}\n\n` +
          'Respond with only the JSON array of answer strings.',
      },
    ],
  });
  return extractJsonArray(content)
    .filter((a) => typeof a === 'string')
    .map((a) => a.trim())
    .filter(Boolean);
}

function csvField(s) {
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

// Deterministic shuffle (mulberry32) so reruns produce comparable files.
function shuffled(arr, seed = 42) {
  let t = seed;
  const rand = () => {
    t |= 0;
    t = (t + 0x6d2b79f5) | 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

async function runPool(tasks, concurrency) {
  const results = new Array(tasks.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(concurrency, tasks.length) }, async () => {
      while (next < tasks.length) {
        const i = next++;
        results[i] = await tasks[i]();
      }
    }),
  );
  return results;
}

mkdirSync('testdata', { recursive: true });

for (const testCase of CASES) {
  console.log(`\n=== ${testCase.file} ===`);
  console.log(`Q: ${testCase.question}`);
  const rows = [];
  const seen = new Set();
  const jobs = [
    ...testCase.themes.map((t) => ({ label: t.label, description: t.description, count: PER_THEME })),
    { label: 'none', description: NONE_DESCRIPTION, count: NONE_COUNT },
  ];
  // Split each job into small batches (ask for a few extra to survive dedup),
  // run them through a worker pool.
  const batches = jobs.flatMap((job) => {
    const want = job.count + 3;
    const chunks = [];
    for (let done = 0; done < want; done += BATCH_SIZE) {
      chunks.push({ job, count: Math.min(BATCH_SIZE, want - done) });
    }
    return chunks;
  });
  const started = Date.now();
  const batchResults = await runPool(
    batches.map(({ job, count }) => async () => {
      // The model occasionally spends its whole token budget reasoning and
      // returns empty content — retry rather than sinking the run.
      let answers = [];
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          answers = await generateBatch(testCase.question, job.description, count);
          break;
        } catch (err) {
          console.warn(`  ${job.label}: attempt ${attempt} failed (${err.message.slice(0, 80)})`);
        }
      }
      console.log(`  ${job.label}: batch of ${count} → ${answers.length} (${((Date.now() - started) / 1000).toFixed(1)}s elapsed)`);
      return { label: job.label, answers };
    }),
    CONCURRENCY,
  );
  for (const job of jobs) {
    const answers = batchResults
      .filter((b) => b.label === job.label)
      .flatMap((b) => b.answers)
      .filter((a) => {
        const key = a.toLowerCase();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    if (answers.length < job.count) {
      console.warn(`  ${job.label}: only ${answers.length}/${job.count} unique answers, keeping all`);
    }
    for (const answer of answers.slice(0, job.count)) {
      rows.push({ answer, label: job.label });
    }
  }
  const csv =
    'answer,expected_theme\n' +
    shuffled(rows)
      .map((r) => `${csvField(r.answer)},${csvField(r.label)}`)
      .join('\n') +
    '\n';
  writeFileSync(testCase.file, csv);
  console.log(`  wrote ${rows.length} answers to ${testCase.file}`);
}
console.log('\nAll done.');
