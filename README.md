# ClueLens

ClueLens is an exam reasoning coach that compares **Base** and **Fine-tuned Qwen3-1.7B** side by side, step by step.
Learners commit to their own guess before uncovering `FACTS → GOAL → MODEL → STEPS → CHECK → ANSWER`, eliminating hindsight bias.
Interactive clue ablation lets you switch off or edit individual sentences to observe how each model's reasoning responds.
Flagged or fixed answers power a local spaced-repetition quiz (1 / 3 / 7 days), study stats, and sanitised chat-format JSONL exports for LoRA fine-tuning.
All user history stays strictly in your browser's `localStorage`, while live inference runs through a hardened Express proxy with strict CSP and no exposed secrets.

- **Demo video:** [Watch ClueLens on YouTube](https://youtu.be/zlnYBClnK3g) (`https://youtu.be/zlnYBClnK3g`)
- **v2 LoRA adapter (Hugging Face):** [krishnamanohar01/cluelens-qwen3-1.7b-reasoning-v2](https://huggingface.co/krishnamanohar01/cluelens-qwen3-1.7b-reasoning-v2)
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
| `USER_ADAPTER` | `krishnamanohar01/cluelens-qwen3-1.7b-reasoning-v2` *(or local `adapters/reasoning_v2`)* |
| `GRADIO_USER`, `GRADIO_PASS` | Login you choose |
| `GRADIO_SHARE` | `true` for a temporary public link (Colab) |

The published v2 LoRA adapter is on Hugging Face at **[krishnamanohar01/cluelens-qwen3-1.7b-reasoning-v2](https://huggingface.co/krishnamanohar01/cluelens-qwen3-1.7b-reasoning-v2)** — set `USER_ADAPTER=krishnamanohar01/cluelens-qwen3-1.7b-reasoning-v2` in `app.py` to load it directly without retraining. Alternatively, reproduce the weights with `docs/retrain_and_evaluate.ipynb` and copy the `reasoning_v2` folder to `adapters/reasoning_v2`. To run without an adapter, leave `USER_ADAPTER` unset.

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

All numbers below are also recorded in `results.json` (greedy decoding, `do_sample=False`, `max_new_tokens=600`). Unseen and 5-type evaluations were run directly against the saved Google Drive `reasoning` and `reasoning_v2` LoRA adapters on an RTX 5060 Laptop GPU (`torch 2.11.0+cu128`, `transformers 4.51.3`, `peft 0.15.2`).

### 1. In-format evaluation (`test_v2.json`, 400 puzzles — shares training templates)

| Puzzle Type | Base Qwen3-1.7B | Old Adapter | Fine-Tuned Adapter v2 |
| --- | ---: | ---: | ---: |
| Series (n=200) | 129/200 (64.5%) | 145/200 (72.5%) | 200/200 (100.0%) |
| Seating (n=200) | 120/200 (60.0%) | 105/200 (52.5%) | 200/200 (100.0%) |

> **Caveat:** These test puzzles share the exact training templates/formats, so **100.0% reflects in-format fitting, not general reasoning.**

### 2. Unseen wording & variations (`scripts/evaluate_unseen.py`, 200 puzzles)

| Variation | Base Qwen3-1.7B | Old Adapter | Fine-Tuned Adapter v2 |
| --- | ---: | ---: | ---: |
| Reworded seating ("left of", from right, n=50) | 15/50 (30.0%) | 16/50 (32.0%) | 10/50 (20.0%) |
| Six-person seating (n=50) | 14/50 (28.0%) | 24/50 (48.0%) | 49/50 (98.0%) |
| Decreasing series (n=50) | 39/50 (78.0%) | 43/50 (86.0%) | 47/50 (94.0%) |
| Alternating series (n=50) | 13/50 (26.0%) | 6/50 (12.0%) | 4/50 (8.0%) |
| **Overall (n=200)** | **81/200 (40.5%)** | **89/200 (44.5%)** | **110/200 (55.0%)** |

v2 generalizes well to **Six-person seating** (98.0% vs 28.0% base) and **Decreasing series** (94.0% vs 78.0% base), but drops **below base** on **Reworded seating** (20.0% vs 30.0%) and **Alternating series** (8.0% vs 26.0%).

### 3. Multi-type regression check (`scripts/evaluate_other_types.py`, 150 puzzles)

| Puzzle Type | Base Qwen3-1.7B | Old Adapter | Fine-Tuned Adapter v2 |
| --- | ---: | ---: | ---: |
| Coding (Caesar shift, n=30) | 3/30 (10.0%) | 1/30 (3.3%) | 1/30 (3.3%) |
| Direction (grid walk, n=30) | 27/30 (90.0%) | 13/30 (43.3%) | 10/30 (33.3%) |
| Scheduling (day offset, n=30) | 25/30 (83.3%) | 22/30 (73.3%) | 15/30 (50.0%) |
| Seating (reworded "left of", n=30) | 17/30 (56.7%) | 11/30 (36.7%) | 10/30 (33.3%) |
| Series (arith / decreasing, n=30) | 28/30 (93.3%) | 30/30 (100.0%) | 30/30 (100.0%) |
| **Overall (n=150)** | **100/150 (66.7%)** | **77/150 (51.3%)** | **66/150 (44.0%)** |

> **Key finding:** This confirms the warning in `docs/retrain_and_evaluate.ipynb` that training `reasoning_v2` without the original `cluelens-training.jsonl` caused regression (**catastrophic forgetting**) on out-of-distribution types: v2 scores **44.0% overall vs 66.7% for Base Qwen3-1.7B**, with major drops on Direction (-56.7 pts), Scheduling (-33.3 pts), and reworded Seating (-23.4 pts).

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
