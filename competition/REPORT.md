# Small Brain, Big Reasoning — Technical Report (ClueLens)

**Event:** Innov-AI-tion 2027 · Elan & nVision 2027, IIT Hyderabad (Epoch, AI/ML Club)  
**Model:** `Qwen/Qwen3-1.7B` (Apache 2.0) merged with LoRA SFT (`official_sft_2k`) at `alpha = 0.5` (standalone `weights/base/`, no adapter folder)  
**Parameter count (unique, tied embeddings counted once):** `1,720,574,976` (1.72B ≤ 2.0B limit)  
**Inference:** `competition/solve.py` (starter-kit template, offline, pure-model only, `max_new_tokens = 1024`, greedy `do_sample=False`, `LoopStop` enabled; no solvers, retrieval, or routing).

---

## 1. Approach

The competition objective is a weighted geometric mean over family-averaged accuracies:

$$\text{Objective} = \text{seen}^{0.3} \times \text{harder}^{0.3} \times \text{unseen}^{0.4}$$

We train a low-rank adapter (`r=16, alpha=32`, `q_proj/k_proj/v_proj/o_proj`, `lr=1e-4`, cosine schedule, 1 epoch) on a stratified `n = 2,000` sample from the official `train.jsonl` (`250` per family × 8 families) using `competition/train_official.py`. We then merge the adapter delta linearly into the base weights using `competition/merge.py`:

$$W_{\text{merged}} = W_{\text{base}} + \alpha \cdot \Delta W_{\text{LoRA}}, \quad \alpha = 0.5$$

Saving the merged model directly to `weights/base/` removes the adapter folder at inference and keeps the exact base parameter count (`1,720,574,976`).

---

## 2. Ablations & Selection Caveat

On our 220-puzzle evaluation set (**160 official `dev.jsonl` puzzles** split into `seen` diff 1–2 and `harder` diff 3, plus **60 locally generated unseen proxy puzzles**: `boolean_logic`, `modulo_remainder`, `percentage_change`), scored with the official `evaluate.py` and checked with `validate.py` (`VALID` on every run):

| Model | `OBJECTIVE` | `seen` (diff 1–2) | `harder` (diff 3) | `unseen` (3 proxy types) | Empty Answers | Mean Tok / Puzzle |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Zero-shot `Qwen/Qwen3-1.7B` | `0.4519` | `0.3855` | `0.2014` | `0.9333` | 54 / 220 | 243.6 |
| LoRA SFT (`alpha = 1.0`) | `0.3980` | `0.3685` | `0.1563` | `0.8500` | 15 / 220 | 135.2 |
| LoRA SFT (`alpha = 0.5`) | `0.4553` | `0.3359` | `0.2314` | `0.9500` | 14 / 220 | 118.2 |

**Important caveat:** `alpha = 0.5` was chosen directly on this 220-puzzle set, and the `+0.0034` difference in `OBJECTIVE` over zero-shot (`0.4553` vs `0.4519`) is **within sampling noise** (at `n = 220` with 7–13 items per family-difficulty cell, a single flipped puzzle moves family accuracy by 7–14%). The clearer, consistent effect observed on both this 220-puzzle set and the 1,000-puzzle `dev_unlabeled.jsonl` run is **shorter, better-formatted output** (fewer empty answers and fewer generated tokens per puzzle).

### Per-Family Breakdown (220-puzzle set)

| Family | `seen` (Zero-shot → `α=1.0` → `α=0.5`) | `harder` (Zero-shot → `α=1.0` → `α=0.5`) |
| --- | :---: | :---: |
| `arith` | 0.750 → 0.667 → 0.750 | 0.750 → 0.250 → 0.500 |
| `blood` | 0.182 → 0.273 → 0.545 | 0.111 → 0.111 → 0.333 |
| `calendar` | 0.692 → 0.385 → 0.231 | 0.286 → 0.286 → 0.286 |
| `coding` | 0.077 → 0.154 → 0.000 | 0.143 → 0.143 → 0.143 |
| `direction` | 0.333 → 0.667 → 0.111 | 0.091 → 0.273 → 0.182 |
| `scheduling` | 0.182 → 0.364 → 0.182 | 0.000 → 0.111 → 0.111 |
| `seating` | 0.154 → 0.154 → 0.154 | 0.000 → 0.000 → 0.143 |
| `series` | 0.714 → 0.286 → 0.714 | 0.231 → 0.077 → 0.154 |
| `boolean_logic` (proxy unseen) | — | 1.000 → 0.950 → 1.000 |
| `modulo_remainder` (proxy unseen) | — | 0.850 → 0.650 → 0.850 |
| `percentage_change` (proxy unseen) | — | 0.950 → 0.950 → 1.000 |

---

## 3. Offline `solve.py` Validation (`dev_unlabeled.jsonl`, 1,000 puzzles)

Running `competition/solve.py` offline (`HF_HUB_OFFLINE=1`, `SOLVE_BATCH=16`, `max_new_tokens=1024`) on the official 1,000-puzzle `dev_unlabeled.jsonl`:

| Run | `validate.py` | Answered | Empty Answers | Mean Tok / Puzzle | Wall Time (RTX 5060 8 GB) |
| --- | :---: | ---: | ---: | ---: | ---: |
| Merged `alpha = 0.5` (`weights/base/`) | `VALID` | 1,000 / 1,000 | 92 / 1,000 | 164.2 | `4,337.6 s` (72.3 min) |
| Zero-shot `Qwen/Qwen3-1.7B` | `VALID` | 928 / 1,000 *(time limit)* | 137 / 1,000 | 288.4 | `6,736.6 s` (112.3 min) |

`dev_unlabeled.jsonl` has anonymous IDs (`u00000`–`u00999`) and distinct puzzle text from `dev.jsonl`, so it cannot be scored with `evaluate.py` against `dev.jsonl`. Running `solve.py` against the labeled 1,000-puzzle `dev.jsonl` (stripped of labels) is required to obtain a full 1,000-puzzle accuracy comparison.

---

## 4. Error Analysis

- **Observed difference between `alpha = 1.0` and `alpha = 0.5`:** At `alpha = 1.0`, `modulo_remainder` dropped from `0.850` to `0.650` and `harder/arith` dropped from `0.750` to `0.250`, pulling `OBJECTIVE` down from `0.4519` to `0.3980`. At `alpha = 0.5`, both `seen` (`0.3359` vs `0.3855`) and `coding`/`calendar`/`direction` on `seen` were lower than zero-shot, while `blood`, `harder`, and `unseen` proxy accuracy were higher. With only 7–13 examples per family-difficulty cell, individual family swings are noisy.
- **Formatting and runtime:** Both fine-tuned runs (`alpha = 1.0` and `alpha = 0.5`) substantially reduced missing `ANSWER:` lines and mean generated tokens compared to zero-shot, allowing the merged model to finish all 1,000 `dev_unlabeled.jsonl` puzzles within the time limit on an 8 GB laptop GPU (while zero-shot left 72 unanswered at the 110-minute internal cap).
- **Hardest families:** `coding`, difficulty-3 `scheduling`, and difficulty-3 `seating` remained low across all three runs under greedy decoding with a 1.7B model.

---

## 5. Compute, Disclosures & SHA-256 Hashes

- **Hardware:** `1 × NVIDIA GeForce RTX 5060 Laptop GPU` (8 GB VRAM)
- **Training (`official_sft_2k`):** `1,057.3 s` (`0.2937` GPU hours), `250` steps, `peak_vram = 6,727.0 MiB`, `final train_loss = 0.49334`
- **Software versions (local):** Python `3.12.0`, PyTorch `2.11.0+cu128`, `transformers 4.51.3`, `peft 0.15.2`
- **Base model:** `Qwen/Qwen3-1.7B` (Apache 2.0)
- **Datasets disclosed:** Official starter kit `data/train.jsonl` (SHA-256: `f9e4a165b53f8c7eef492c948a42016ca63256907df06aece9dd87f5ad9ddb05`) and `data/dev.jsonl`; locally generated unseen proxy set `competition/data/official_unseen_60.jsonl` (evaluation only).
- **LoRA adapter SHA-256 (`adapter/adapter_model.safetensors`):** `cb5bf60b934c00fe08f585a7bf8d8007a6311ab13efda4f0e7117750da77d9af`
- **Merged model SHA-256 (`weights/base/model.safetensors`):** `8e47b277008f3acad2e63226ed36974f5fd5141eb969761e247e1a4deeae7587`
- **Parameter count:** `1,720,574,976` (unique, tied embeddings counted once)
