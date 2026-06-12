// LM Studio OpenAI-compatible API client.
// Isomorphic: used by the web UI (browser) and by Node scripts (generator, benchmark).

export const DEFAULT_BASE_URL = 'http://localhost:1234/v1';

export async function listModels(baseUrl = DEFAULT_BASE_URL) {
  const res = await fetch(`${baseUrl}/models`);
  if (!res.ok) throw new Error(`listModels failed: HTTP ${res.status}`);
  const body = await res.json();
  return body.data.map((m) => m.id);
}

export async function chatCompletion({
  baseUrl = DEFAULT_BASE_URL,
  model,
  messages,
  temperature = 0.2,
  maxTokens = -1,
  schema = null, // JSON schema; when set, forces structured output
  signal = null,
}) {
  const payload = { model, messages, temperature, max_tokens: maxTokens, stream: false };
  if (schema) {
    payload.response_format = {
      type: 'json_schema',
      json_schema: { name: 'response', strict: true, schema },
    };
  }
  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`chatCompletion failed: HTTP ${res.status} ${text.slice(0, 300)}`);
  }
  const body = await res.json();
  const content = body.choices?.[0]?.message?.content ?? '';
  return schema ? JSON.parse(content) : content;
}

// Returns one embedding vector per input string.
export async function embed({ baseUrl = DEFAULT_BASE_URL, model, input, signal = null }) {
  const res = await fetch(`${baseUrl}/embeddings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, input }),
    signal,
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`embed failed: HTTP ${res.status} ${text.slice(0, 300)}`);
  }
  const body = await res.json();
  return body.data
    .sort((a, b) => a.index - b.index)
    .map((d) => d.embedding);
}

export function cosineSimilarity(a, b) {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}
