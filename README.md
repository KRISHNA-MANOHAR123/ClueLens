# ClueLens

ClueLens is an exam reasoning coach that compares **Base** and **Fine-tuned Qwen3-1.7B** side by side, step by step.
Learners commit to their own guess before uncovering `FACTS → GOAL → MODEL → STEPS → CHECK → ANSWER`, eliminating hindsight bias.
Interactive clue ablation lets you switch off or edit individual sentences to observe how each model's reasoning responds.
Flagged or fixed answers power a local spaced-repetition quiz (1 / 3 / 7 days), study stats, and sanitised chat-format JSONL exports for LoRA fine-tuning.
All user history stays strictly in your browser's `localStorage`, while live inference runs through a hardened Express proxy with strict CSP and no exposed secrets.

---

## Screenshots

### Landing Page (`/`)
![ClueLens Landing Page](docs/landing-screenshot.png)

### Side-by-Side Reasoning Chat (`/chat`)
![ClueLens Chat View](docs/chat-screenshot.png)

---

## Architecture

```mermaid
flowchart LR
  subgraph Browser["Browser (React 19 + Vite + Tailwind v4)"]
    UI["Routes: /, /demo, /chat, /progress, /practice, /results, /about"]
    LS["localStorage: History (20), Flagged (100), SRS (1/3/7d), Theme"]
    UI <--> LS
  end

  subgraph Node["Express Server (server.ts, Node 22)"]
    CSP["Helmet Strict CSP (no unsafe-inline in prod)"]
    SEC["Zod Validation · 10 KB Body Limit · 10 req/min Rate Limit · Queue (max 2)"]
    API["/api/solve · /api/health · /api/results"]
    CSP --> SEC --> API
  end

  subgraph Python["Gradio Model Server (app.py)"]
    BASE["Base: Qwen/Qwen3-1.7B (Apache 2.0)"]
    FT["Fine-tuned Checkpoint + optional USER_ADAPTER (LoRA)"]
  end

  subgraph LoRA["Offline Adapter Training (scripts/finetune_lora.py)"]
    JSONL["Sanitised Chat JSONL Export"]
    PEFT["PEFT LoRA Trainer → adapters/<name>/"]
    JSONL --> PEFT -.-> FT
  end

  UI -- "Same-origin HTTPS /api/*" --> Node
  API -- "Server-side MODEL_URL + auth" --> Python
```

---

## Exact Run Steps

### 1. Web App (Frontend + Express Proxy)

You need Node.js 22. Clone the repository and open its folder first. No GPU or settings are needed for Sample Mode.

Prerequisites: **Node.js 22+** and **npm**.

```bash
npm install
```

Development server (Vite middleware + Express on port `3000`):

```bash
npm run dev
```

Production build & start:

```bash
npm run build
NODE_ENV=production npm start
```

### 2. Quality Gates (Lint, Security Tests, Playwright E2E)

```bash
npm run lint        # TypeScript strict check (tsc --noEmit)
npm test            # API, validation, rate limit, CSP, XSS & sanitisation tests
npm run build       # Production Vite bundle (dist/)
npm run e2e         # Playwright smoke tests (landing, chat, Sample Mode, clue test, CSV export, 360px/1280px overflow)
```

### 3. Live Model Server (`app.py` — GPU Host / Colab / HF Spaces)

The model server needs a GPU (tested training setup: Colab T4). Set these on the model server and never commit secrets:

| Variable | Value |
| --- | --- |
| `FINETUNED_MODEL` | `Qwen/Qwen3-1.7B` |
| `USER_ADAPTER` | `adapters/reasoning_v2` |
| `GRADIO_USER`, `GRADIO_PASS` | Login you choose |
| `GRADIO_SHARE` | `true` for a temporary public link (Colab) |

The v2 adapter weights are not in this repository. Create them with `docs/retrain_and_evaluate.ipynb`, then copy the `reasoning_v2` folder to `adapters/reasoning_v2`. To run without an adapter, leave `USER_ADAPTER` unset.

```bash
pip install -r requirements.txt
python app.py
```

Then set `GRADIO_URL` (the link printed by `app.py`), `GRADIO_USER` and `GRADIO_PASS` in the environment of the Node server, and start it. See `DEPLOY.md` for hosting. Without `GRADIO_URL`, ClueLens runs in **Sample Mode**, marked with a `SAMPLE DATA` banner.

---

## "Teach the Model" Loop (LoRA Fine-Tuning)

1. Reveal `ANSWER` in `/chat` and click **Mark correct** or **Fix the answer**.
2. Open `/progress` or the **Flagged** drawer and click **Export training data** to download a sanitised chat-format `.jsonl` file (`{"messages":[system,user,assistant]}`).
3. Train a compact LoRA adapter locally or on a GPU host:

```bash
python scripts/finetune_lora.py \
  --data cluelens-training.jsonl \
  --output adapters/my-adapter \
  --epochs 3
```

4. Serve the adapter in `app.py` by setting `USER_ADAPTER=adapters/my-adapter`.

> **Important note on LoRA:** This trains a small low-rank adapter (`adapters/<name>/`) on top of the frozen `Qwen/Qwen3-1.7B` weights. It adapts model behaviour without growing the model's parameter count.

---

## Honest Benchmarks & Privacy

- On 400 new generated puzzles (200 per type). Series: base 64.5%, old adapter 72.5%, v2 100%. Seating: base 60%, old adapter 52.5%, v2 100%. Test puzzles share the training formats, so this does not show general reasoning. Other puzzle types were not tested.
- User history, guesses, flagged outputs, study streaks, and spaced-repetition intervals stay strictly in browser `localStorage`.
- Base model licence: **Qwen3-1.7B** (Apache License 2.0).

## Reproducing the evaluation

- `docs/retrain_and_evaluate.ipynb`: Colab notebook with the data generation, v2 training, evaluation and its output.
- `scripts/evaluate_unseen.py`: tests base, old adapter and v2 on wording and puzzle variations not used in v2 training.
