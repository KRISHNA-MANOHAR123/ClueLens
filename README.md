# ClueLens

> **Competition submission (Small Brain, Big Reasoning — Innov-AI-tion 2027, IIT Hyderabad):** See **[`competition/README.md`](competition/README.md)** for the official `solve.py`, `merge.py`, `requirements.txt`, logs, and [`competition/REPORT.md`](competition/REPORT.md).

ClueLens is an exam reasoning coach that compares **Base** and **Fine-tuned Qwen3-1.7B** side by side, step by step.
Learners commit to their own guess before uncovering `FACTS → GOAL → MODEL → STEPS → CHECK → ANSWER`, eliminating hindsight bias.
Interactive clue ablation lets you switch off or edit individual sentences to observe how each model's reasoning responds.
Flagged or fixed answers power a local spaced-repetition quiz (1 / 3 / 7 days), study stats, and sanitised chat-format JSONL exports for LoRA fine-tuning.
All user history stays strictly in your browser's `localStorage`, while live inference runs through a hardened Express proxy with strict CSP and no exposed secrets.

- **Demo video:** [Watch ClueLens on YouTube](https://youtu.be/zlnYBClnK3g) (`https://youtu.be/zlnYBClnK3g`)
- **v3 LoRA adapter (recommended, Hugging Face):** [krishnamanohar01/cluelens-qwen3-1.7b-reasoning-v3](https://huggingface.co/krishnamanohar01/cluelens-qwen3-1.7b-reasoning-v3)
- **v2 LoRA adapter (legacy baseline, Hugging Face):** [krishnamanohar01/cluelens-qwen3-1.7b-reasoning-v2](https://huggingface.co/krishnamanohar01/cluelens-qwen3-1.7b-reasoning-v2)
- **Live web demo:** Not currently hosted with a GPU backend; run locally in Sample Mode (`npm run dev`), open the guided `/demo` tour, or connect your own Gradio GPU server via `GRADIO_URL` (see `DEPLOY.md` and `Dockerfile`).

---

## Why Use an LLM Alongside Rule-Based Checks?

ClueLens includes deterministic solvers in `shared/verifier.ts` for supported series and seating puzzles. That raises a fair question: **why use an LLM at all?**

- **Explanations, not just answers:** A rule solver can output a number or a name, but learners need structured step-by-step reasoning (`FACTS → GOAL → MODEL → STEPS → CHECK → ANSWER`) written in plain language and responsive to natural-language wording changes.
- **Independent verification instead of self-checking:** Small LLMs frequently produce plausible-looking steps that break a clue or arithmetic step. ClueLens pairs the two: the LLM generates the reasoning trace and handles open-ended phrasing/clue ablation, while the deterministic rules independently check the answer and pinpoint the first broken step for verifiable types (series and seating).
- **Honest scope:** When a puzzle falls outside the rule solver's supported formats, ClueLens marks it `Could not check` rather than guessing.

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
| `USER_ADAPTER` | `krishnamanohar01/cluelens-qwen3-1.7b-reasoning-v3` *(recommended; legacy v2: `krishnamanohar01/cluelens-qwen3-1.7b-reasoning-v2`)* |
| `GRADIO_USER`, `GRADIO_PASS` | Login you choose |
| `GRADIO_SHARE` | `true` for a temporary public link (Colab) |

The published **v3 LoRA adapter** is on Hugging Face at **[krishnamanohar01/cluelens-qwen3-1.7b-reasoning-v3](https://huggingface.co/krishnamanohar01/cluelens-qwen3-1.7b-reasoning-v3)** — set `USER_ADAPTER=krishnamanohar01/cluelens-qwen3-1.7b-reasoning-v3` in `app.py` to load it directly without retraining. The earlier v2 baseline remains at [krishnamanohar01/cluelens-qwen3-1.7b-reasoning-v2](https://huggingface.co/krishnamanohar01/cluelens-qwen3-1.7b-reasoning-v2). To run without an adapter, leave `USER_ADAPTER` unset.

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

All numbers below come directly from the real saved output files (`eval_results/val_summary.json`, `eval_results/test_final_summary.json`, `eval_results/routing.json`, and `results.json`). All inference used greedy decoding (`do_sample=False`, `max_new_tokens=600`) on an RTX 5060 Laptop GPU (`torch 2.11.0+cu128`, `transformers 4.51.3`, `peft 0.15.2`).

### 1. Held-out final test (`data/test_final.jsonl`, n=200 — unseen templates, names & words)

Wording templates, person names, and cipher words in `test_final` never appear in `train` or `val`. `scripts/generate_data.py` exits non-zero if any puzzle key or test template overlaps across splits.

| Puzzle Type | Base Qwen3-1.7B | Adapter v2 | Adapter v3 | Routed (val-selected) |
| --- | ---: | ---: | ---: | ---: |
| Coding (Caesar shift, n=40) | 3/40 (7.5%) | 0/40 (0.0%) | 19/40 (47.5%) | 19/40 (47.5%) |
| Direction (grid walk, n=40) | 26/40 (65.0%) | 27/40 (67.5%) | 40/40 (100.0%) | 40/40 (100.0%) |
| Scheduling (weekday offset, n=40) | 32/40 (80.0%) | 17/40 (42.5%) | 39/40 (97.5%) | 39/40 (97.5%) |
| Seating (5 & 6 people, n=40) | 12/40 (30.0%) | 23/40 (57.5%) | 37/40 (92.5%) | 37/40 (92.5%) |
| Series (incl. alternating, n=40) | 27/40 (67.5%) | 29/40 (72.5%) | 37/40 (92.5%) | 37/40 (92.5%) |
| **Overall (n=200)** | **100/200 (50.0%)** | **96/200 (48.0%)** | **172/200 (86.0%)** | **172/200 (86.0%)** |

### 2. Validation set used for routing (`data/val.jsonl`, n=200)

Routing decisions in `shared/router.ts` (`eval_results/routing.json`) are chosen **strictly from `val`**, never from `test_final`. Unknown (`other`) puzzle types always fall back to **Base Qwen3-1.7B**.

| Puzzle Type | Base Qwen3-1.7B | Adapter v2 | Adapter v3 | Selected Route |
| --- | ---: | ---: | ---: | --- |
| Coding (n=40) | 9/40 (22.5%) | 1/40 (2.5%) | 28/40 (70.0%) | `v3` |
| Direction (n=40) | 27/40 (67.5%) | 14/40 (35.0%) | 40/40 (100.0%) | `v3` |
| Scheduling (n=40) | 36/40 (90.0%) | 15/40 (37.5%) | 40/40 (100.0%) | `v3` |
| Seating (n=40) | 12/40 (30.0%) | 19/40 (47.5%) | 40/40 (100.0%) | `v3` |
| Series (n=40) | 26/40 (65.0%) | 33/40 (82.5%) | 39/40 (97.5%) | `v3` |
| Unknown (`other`) | — | — | — | `base` |
| **Overall (n=200)** | **110/200 (55.0%)** | **82/200 (41.0%)** | **187/200 (93.5%)** | — |

> **Honest note on Coding:** Even after balanced v3 training, Caesar letter-shift accuracy drops from **70.0% (`val`)** to **47.5% (`test_final`)** on unseen wording templates and words. The UI displays which model answered (`Answered by: Fine-tuned v3` vs `Answered by: Base Qwen3-1.7B`) and runs deterministic rule verification across all 5 supported types (keeping `Could not check` for anything unsupported).

### 3. Legacy v2 baseline (before v3 retraining)

| Suite | Base Qwen3-1.7B | Old Adapter | Adapter v2 |
| --- | ---: | ---: | ---: |
| In-format `test_v2.json` (n=400, shares training templates) | 64.5% Series / 60.0% Seating | 72.5% Series / 52.5% Seating | 100.0% Series / 100.0% Seating |
| Unseen wording (`scripts/evaluate_unseen.py`, n=200) | 81/200 (40.5%) | 89/200 (44.5%) | 110/200 (55.0%) *(20.0% reworded seating, 8.0% alt. series)* |
| Legacy 5-type (`scripts/evaluate_other_types.py`, n=150) | 100/150 (66.7%) | 77/150 (51.3%) | 66/150 (44.0%) |

### What changed since the recorded demo video ([youtu.be/zlnYBClnK3g](https://youtu.be/zlnYBClnK3g))

The linked demo video is kept intact above. These updates landed after it was recorded and may be worth showing in a quick updated clip:
- Trained **LoRA adapter v3** from base `Qwen/Qwen3-1.7B` on balanced, verified 5-type data (`86.0%` overall on strictly held-out `test_final` vs `50.0%` Base and `48.0%` v2).
- Added validation-driven routing (`shared/router.ts`) and an **active-model badge** (`Answered by: Fine-tuned v3` / `Answered by: Base Qwen3-1.7B`) in `ReasoningStage.tsx`.
- Extended the deterministic rule verifier (`shared/verifier.ts`) to **Direction**, **Scheduling**, and **Caesar Coding** (in addition to Series and Seating).
- Added `Dockerfile`, MIT `LICENSE`, and route-level code splitting (main entry bundle `8.64 kB`).

- User history, guesses, flagged outputs, study streaks, and spaced-repetition intervals stay strictly in browser `localStorage`.
- Code licence: **MIT** (`LICENSE`). Base model licence: **Qwen3-1.7B** (Apache License 2.0).

## Reproducing the evaluation

- `docs/retrain_and_evaluate.ipynb`: Colab notebook with the data generation, v2 training, evaluation and its output.
- `scripts/evaluate_unseen.py`: tests base, old adapter and v2 on wording and puzzle variations not used in v2 training.
- `scripts/evaluate_other_types.py`: tests base, optional old adapter, and v2 across coding, direction, scheduling, seating, and series:
  ```bash
  python scripts/evaluate_other_types.py \
    --v2 /content/drive/MyDrive/cluelens_project/reasoning_v2 \
    --old /content/drive/MyDrive/cluelens_project/reasoning
  ```
- `scripts/upload_to_hf.py`: uploads the saved LoRA adapter folder to Hugging Face Hub.
