# Text Cluster Maker

A classroom tool for instructors: paste students' free-text answers from a
Classroom Assessment Technique, define the themes you expect (including common
misconceptions), and let a **local LLM** sort the answers into those themes —
no data leaves your machine. Results stream in live, can be corrected by
drag-and-drop, presented in a separate window for the projector, and exported
as JSON or Markdown.

Everything runs locally: a static web app in your browser plus
[LM Studio](https://lmstudio.ai) serving the models.

## Requirements

- macOS on Apple Silicon (M-series), ~15 GB free disk for the default models
- Python 3 (ships with macOS developer tools) — only used as a static file server
- [Homebrew](https://brew.sh) (optional, lets the setup script install LM Studio for you)

## Setup

### Automated (recommended)

```sh
./scripts/setup-lmstudio.sh
```

This installs LM Studio (via Homebrew if missing), bootstraps its `lms` CLI,
downloads the two required models, and starts the API server with CORS enabled.
Add `--all` to also fetch the optional comparison models:

| Model | Role | Size |
|---|---|---|
| `openai/gpt-oss-20b` | default chat model | ~12 GB |
| `text-embedding-nomic-embed-text-v1.5` | embedding model | ~85 MB |
| `google/gemma-4-26b-a4b-qat` | optional alternative chat model | ~16 GB |
| `qwen2.5-vl-3b-instruct` | optional small/fast chat model | ~5 GB |

The script is idempotent — re-run it any time; it skips whatever is already in place.

### Manual

1. Download LM Studio from <https://lmstudio.ai> and launch it once.
2. In the app, download the models from the table above (search by name), or run
   `~/.lmstudio/bin/lms get openai/gpt-oss-20b -y` etc.
3. Start the API server **with CORS** (the web app calls it from the browser):
   `~/.lmstudio/bin/lms server start --cors`, or toggle CORS on in the app's
   Developer tab. If you later restart the server from the GUI, make sure CORS
   stays enabled.

## Run

```sh
python3 scripts/serve.py        # serves the app on http://127.0.0.1:8741
```

then open <http://127.0.0.1:8741>. (Double-clicking `Ω start_server.command`
in Finder does both.)

## Use

1. **Question** — enter what the students were asked (shown in the presentation window).
2. **Themes** — one line per theme. Describing misconceptions explicitly
   ("Misconception: the student thinks feedback means user surveys…") works
   markedly better than one-word labels.
3. **Students' answers** — paste rows from Excel/Sheets (multi-line cells
   supported) or import a CSV with an `answer` column. `testdata/*-for-copy-paste.txt`
   contain ready-made themes + answers for trying it out.
4. Tick **Misc** to collect answers that fit no theme, then press **Cluster**.
   Answers appear under their themes as they are classified.
5. Fix any misassignment by dragging the ⠿ handle; corrections are saved.
6. **Present in new window** opens a clean audience view that live-updates;
   **Export Markdown** / the sidebar's **Export JSON** save the results.
   Cluster sets (sidebar) let you prepare several questions before class;
   each browser window can work on a different set.

### Architectures

Three clustering architectures are selectable; defaults follow a benchmark on
labeled test data (`node scripts/benchmark.mjs`, results in the workspace folder):

| Architecture | Accuracy on test cases | 50 answers take |
|---|---|---|
| **LLM per answer** (default, gpt-oss-20b) | 94–98% | ~2 min |
| Hybrid — embeddings + LLM for uncertain answers | 86–90% | ~1 min |
| Embeddings only | 66–76% | ~1 s |

## Development

```
web/                  static app (no build step): index.html, present.html, js/, css/
scripts/serve.py      no-cache static server
scripts/setup-lmstudio.sh  LM Studio + models installer
scripts/generate-testdata.mjs  regenerates the LLM-generated test CSVs
scripts/benchmark.mjs all architectures × models against testdata/*.csv
testdata/             labeled test sets (answer,expected_theme)
```

The engine (`web/js/engine.js`, `web/js/lmstudio.js`) is isomorphic — the same
modules run in the browser and in the Node scripts. Note for contributors: do
not use LM Studio's `json_schema` structured output with reasoning models
(e.g. gemma-4) — constrained generation stalls them; prompt for plain text and
parse instead.

## License

MIT, see [LICENSE](LICENSE).
