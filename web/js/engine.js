// Clustering engine: three interchangeable architectures.
//  - 'llm'       one structured-output chat completion per answer
//  - 'embedding' cosine similarity between theme and answer embeddings
//  - 'hybrid'    embeddings first; low-confidence answers verified by the LLM
// Isomorphic (browser + Node).

import { chatCompletion, embed, cosineSimilarity, DEFAULT_BASE_URL } from './lmstudio.js';

export const MISC_INDEX = -1;

// Defaults follow the 2026-06-12 benchmark (CLAUDE.local.workspace/benchmark-results.md):
// llm + gpt-oss-20b scored 94%/98% on the two test cases in ~100 s for 50 answers;
// hybrid + gpt-oss is the fast option (86-90% in ~1 min); misc threshold 0.6 won the sweep.
export const DEFAULT_OPTIONS = {
  architecture: 'llm',
  model: 'openai/gpt-oss-20b',
  embeddingModel: 'text-embedding-nomic-embed-text-v1.5',
  baseUrl: DEFAULT_BASE_URL,
  includeMisc: false,
  concurrency: 4,
  // Embedding answers whose best similarity falls below this go to Misc (when enabled).
  miscSimilarityThreshold: 0.6,
  // Hybrid: send to LLM when top-2 similarity margin or absolute top similarity is low.
  hybridMargin: 0.04,
  hybridMinSimilarity: 0.55,
};

// Nomic embedding models need a task prefix for good results.
const EMBED_PREFIX = 'classification: ';

async function runPool(tasks, concurrency, signal) {
  const results = new Array(tasks.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(concurrency, tasks.length) }, async () => {
      while (next < tasks.length) {
        if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
        const i = next++;
        results[i] = await tasks[i]();
      }
    }),
  );
  return results;
}

function buildThemePrompt(themes, includeMisc) {
  const ids = themes.map((_, i) => `T${i + 1}`);
  const lines = themes.map((t, i) => `T${i + 1}: ${t}`);
  if (includeMisc) lines.push('MISC: none of the above themes fits this answer');
  return { ids: includeMisc ? [...ids, 'MISC'] : ids, text: lines.join('\n') };
}

// NOTE: deliberately no response_format/json_schema — constrained generation
// stalls reasoning models (gemma) in LM Studio. The model answers in plain
// text and we extract the theme id.
// Transient 500s happen while LM Studio JIT-loads a model under concurrent
// requests; retry with backoff instead of failing the whole run.
async function withRetry(fn, attempts = 3) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (err.name === 'AbortError' || attempt >= attempts) throw err;
      await new Promise((r) => setTimeout(r, 2000 * attempt));
    }
  }
}

async function classifyWithLLM(answer, themes, opts, signal) {
  const { ids, text } = buildThemePrompt(themes, opts.includeMisc);
  const content = await withRetry(() => chatCompletion({
    baseUrl: opts.baseUrl,
    model: opts.model,
    temperature: 0,
    maxTokens: 4000, // bounds runaway reasoning; plenty for "T2"
    signal,
    messages: [
      {
        role: 'system',
        content:
          'You classify a student\'s free-text answer into exactly one of the given themes. ' +
          'Pick the theme whose description best matches the meaning of the answer, even if the wording differs. ' +
          `Reply with ONLY the theme id (one of: ${ids.join(', ')}). No explanation.`,
      },
      {
        role: 'user',
        content: `Themes:\n${text}\n\nStudent answer:\n"""\n${answer}\n"""\n\nWhich single theme matches best? Reply with the id only.`,
      },
    ],
  }));
  // Take the LAST id mentioned: if the model ignores instructions and explains
  // itself, its conclusion comes last.
  const mentions = content.match(/\b(T\d+|MISC)\b/g) ?? [];
  const pick = mentions[mentions.length - 1];
  if (!pick) throw new Error(`could not parse theme from model output: ${content.slice(0, 200)}`);
  if (pick === 'MISC') return { themeIndex: MISC_INDEX, via: 'llm' };
  const index = ids.indexOf(pick);
  return { themeIndex: index >= 0 && index < themes.length ? index : MISC_INDEX, via: 'llm' };
}

async function embedAll(texts, opts, signal) {
  const call = () =>
    embed({
      baseUrl: opts.baseUrl,
      model: opts.embeddingModel,
      input: texts.map((t) => EMBED_PREFIX + t),
      signal,
    });
  try {
    return await call();
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    // Concurrent first calls can 500 while LM Studio JIT-loads the model.
    await new Promise((r) => setTimeout(r, 2000));
    return call();
  }
}

function rankThemes(answerVec, themeVecs) {
  const sims = themeVecs.map((v) => cosineSimilarity(answerVec, v));
  const order = sims.map((s, i) => i).sort((a, b) => sims[b] - sims[a]);
  return { sims, best: order[0], second: order[1] };
}

// Classifies all answers. Calls onResult(answerIndex, {themeIndex, via, similarity?})
// as each answer is decided (themeIndex === MISC_INDEX means Misc).
// Returns { durationMs, results } where results[i] mirrors the onResult payloads.
export async function clusterAnswers({ themes, answers, options = {}, onResult = () => {}, signal = null }) {
  const opts = { ...DEFAULT_OPTIONS, ...options };
  const started = Date.now();
  const results = new Array(answers.length);
  const record = (i, r) => {
    results[i] = r;
    onResult(i, r);
  };

  if (opts.architecture === 'llm') {
    await runPool(
      answers.map((answer, i) => async () => {
        record(i, await classifyWithLLM(answer, themes, opts, signal));
      }),
      opts.concurrency,
      signal,
    );
    return { durationMs: Date.now() - started, results };
  }

  // 'embedding' and 'hybrid' share the embedding pass.
  // Sequential on purpose: parallel first calls race LM Studio's JIT model load.
  const themeVecs = await embedAll(themes, opts, signal);
  const answerVecs = await embedAll(answers, opts, signal);

  const needsLLM = [];
  answers.forEach((_, i) => {
    const { sims, best, second } = rankThemes(answerVecs[i], themeVecs);
    const top = sims[best];
    const margin = second === undefined ? Infinity : top - sims[second];
    if (opts.architecture === 'hybrid' && (margin < opts.hybridMargin || top < opts.hybridMinSimilarity)) {
      needsLLM.push(i);
      return;
    }
    const themeIndex = opts.includeMisc && top < opts.miscSimilarityThreshold ? MISC_INDEX : best;
    record(i, { themeIndex, via: 'embedding', similarity: top });
  });

  if (needsLLM.length > 0) {
    await runPool(
      needsLLM.map((i) => async () => {
        record(i, await classifyWithLLM(answers[i], themes, opts, signal));
      }),
      opts.concurrency,
      signal,
    );
  }

  return { durationMs: Date.now() - started, results };
}
