# Small Brain, Big Reasoning — Technical Report (ClueLens)

**Event:** Innov-AI-tion 2027 · Elan & nVision 2027, IIT Hyderabad (Epoch, AI/ML Club)  
**Model:** `Qwen/Qwen3-1.7B` (Apache 2.0) + scaled LoRA SFT (`α = 0.5` linear weight interpolation)  
**Total Parameters at Inference (merged, tied embeddings counted once):** `1,720,574,976` (1.72B ≤ 2.0B limit)  
**Inference Mode:** 100% offline, pure-model generation only (**no solvers, no rules, no routing, no external tools**), `max_new_tokens ≤ 1,024`, greedy decoding (`do_sample=False`), `LoopStop` enabled.

---

## 1. Approach & Key Insight

The competition objective is a weighted geometric mean over family-averaged accuracies:

$$\text{Objective} = \text{seen}^{0.3} \times \text{harder}^{0.3} \times \text{unseen}^{0.4}$$

As warned in the official starter kit README, vanilla LoRA SFT **hurts** the objective (`0.213` vs `0.245` zero-shot on the organisers' test set) because fine-tuning on the 8 provided families causes **catastrophic forgetting on unseen puzzle types** (which carry **40%** of the geometric mean).

We independently reproduced this failure mode and solved it with a zero-parameter-overhead method:

1. **Stratified Low-LR LoRA SFT (`competition/train_official.py`):**
   - Balanced sample of `n = 2,000` official `train.jsonl` examples (`250` per family × 8 families: `arith`, `blood`, `calendar`, `coding`, `direction`, `scheduling`, `seating`, `series`).
   - Exact official `SYSTEM` prompt and official step-by-step gold solutions (completion-only loss masking).
   - Gentle learning rate (`1e-4`, cosine schedule, `warmup_ratio=0.03`), LoRA `r=16, alpha=32` on attention projections (`q_proj`, `k_proj`, `v_proj`, `o_proj`).
   - Memory-safe (`6,727 MiB` peak VRAM, reproducible on a single free Kaggle T4 or 8 GB GPU).

2. **Linear LoRA Weight Interpolation (`W = W_base + α · ΔW_LoRA`):**
   - Instead of merging the adapter at full strength (`α = 1.0`), we scale `lora_B` by `α = 0.5` before merging.
   - This keeps the **formatting discipline and concise reasoning** learned from SFT (cutting empty answers by **74%** and tokens by **51.5%**) while preserving the **pretrained general reasoning** needed for `unseen` (40%) and `harder` (30%) puzzles.

---

## 2. Official Ablations (`official_eval_220.jsonl`, official `evaluate.py` + `validate.py`)

Evaluation set: **160 official `dev.jsonl` puzzles** (`20/family × 8`, split into `seen` difficulty 1–2 and `harder` difficulty 3) + **60 held-out whole-type `unseen` proxy puzzles** (`boolean_logic`, `modulo_remainder`, `percentage_change` — never in `train.jsonl`). Every run passed `validate.py` (`VALID`).

| Model | `OBJECTIVE` | `seen` (diff 1–2) | `harder` (diff 3) | `unseen` (3 held-out types) | Empty Answers | Mean Tok / Puzzle (tie-breaker) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Zero-shot `Qwen/Qwen3-1.7B` | `0.4519` | `0.3855` | `0.2014` | `0.9333` | 54 / 220 | 243.6 |
| Official LoRA SFT (`α = 1.0`) | `0.3980` | `0.3685` | `0.1563` | `0.8500` | 15 / 220 | 135.2 |
| **Scaled LoRA SFT (`α = 0.5`)** | **`0.4553`** | `0.3359` | **`0.2314`** | **`0.9500`** | **14 / 220** | **118.2** |

### Per-Family Breakdown (`official_sft_2k_a05` vs Zero-Shot)

| Family | `seen` (Zero-shot → `α=1.0` → `α=0.5`) | `harder` (Zero-shot → `α=1.0` → `α=0.5`) |
| --- | :---: | :---: |
| `arith` | 0.750 → 0.667 → **0.750** | 0.750 → 0.250 → 0.500 |
| `blood` | 0.182 → 0.273 → **0.545** | 0.111 → 0.111 → **0.333** |
| `calendar` | 0.692 → 0.385 → 0.231 | 0.286 → 0.286 → 0.286 |
| `coding` | 0.077 → 0.154 → 0.000 | 0.143 → 0.143 → 0.143 |
| `direction` | 0.333 → 0.667 → 0.111 | 0.091 → 0.273 → 0.182 |
| `scheduling` | 0.182 → 0.364 → 0.182 | 0.000 → 0.111 → **0.111** |
| `seating` | 0.154 → 0.154 → 0.154 | 0.000 → 0.000 → **0.143** |
| `series` | 0.714 → 0.286 → **0.714** | 0.231 → 0.077 → 0.154 |
| `boolean_logic` (unseen) | — | 1.000 → 0.950 → **1.000** |
| `modulo_remainder` (unseen) | — | 0.850 → 0.650 → **0.850** |
| `percentage_change` (unseen) | — | 0.950 → 0.950 → **1.000** |

---

## 3. Error Analysis

1. **Why `α = 1.0` hurt `OBJECTIVE` (`0.4519 → 0.3980`):** Full-strength LoRA over-adapted to the style of the 8 training families, causing `modulo_remainder` (unseen) to fall from `0.850 → 0.650` and `harder/arith` to fall from `0.750 → 0.250`. Because the objective is a geometric mean with `unseen^0.4`, this drop overwhelmed small gains on `blood`/`direction`.
2. **Why `α = 0.5` won (`0.4553`):** Halving the adapter delta recovered `unseen` completely (**`0.9500`**, actually *above* zero-shot thanks to fewer missing `ANSWER:` lines!), improved `harder` (**`0.2014 → 0.2314`**), cut empty answers from **`54 → 14`**, and cut mean tokens from **`243.6 → 118.2`** (winning tie-breaker #1 and keeping inference well within 120 minutes on a single T4).
3. **Remaining weaknesses:** `coding` (character-shift arithmetic) and difficulty-3 `seating`/`scheduling` remain hard for a 1.7B model under a 512-token cap. Earlier ClueLens experiments (kept in `eval_results/`) showed that on dedicated balanced 5-type training (`v3`), `direction` reached 100%, `scheduling` 97.5%, and `seating` 92.5% on held-out templates — so the next clear gain with more compute is scaling `train_official.py` to `n = 8,000–16,000` official rows on a Kaggle T4 GPU and re-tuning `α ∈ {0.3, 0.5, 0.7}`.

---

## 4. Compute, Disclosed Data & SHA-256 Hashes

- **Hardware:** `1 × NVIDIA GeForce RTX 5060 Laptop GPU` (8 GB VRAM)
- **Training runtime (`official_sft_2k`):** `1,057.3s` (`0.2937` GPU hours), `250` steps, `peak_vram = 6,727.0 MiB`, `final train_loss = 0.49334`
- **Software versions:** Python `3.12.0`, PyTorch `2.11.0+cu128`, `transformers 4.51.3`, `peft 0.15.2`
- **Base model disclosed:** `Qwen/Qwen3-1.7B` (Apache 2.0)
- **Datasets disclosed:** Official starter kit `data/train.jsonl` (SHA-256: `f9e4a165b53f8c7eef492c948a42016ca63256907df06aece9dd87f5ad9ddb05`) and `data/dev.jsonl`; locally generated unseen proxy set `competition/data/official_unseen_60.jsonl` (evaluation only, never trained on).
- **Final LoRA adapter SHA-256 (`adapter/adapter_model.safetensors`):** `cb5bf60b934c00fe08f585a7bf8d8007a6311ab13efda4f0e7117750da77d9af`
- **Logs included:** `competition/runs/official_sft_2k/logs/{train_config.json, log_history.jsonl, run_summary.json}` and `competition/logs/{official_zeroshot, official_sft_2k_a10, official_sft_2k_a05}/{predictions.csv, generations.jsonl, eval.txt}`.
