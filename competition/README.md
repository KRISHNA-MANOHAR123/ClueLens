# ClueLens — Small Brain, Big Reasoning (Reproducibility Guide)

## Reproducing the Submitted Model

### 1. Train the LoRA Adapter (`official_sft_2k`)
Run on a free Kaggle T4 GPU (or any 8 GB+ CUDA GPU) using the official starter kit `data/train.jsonl`:

```bash
python competition/train_official.py \
  --model Qwen/Qwen3-1.7B \
  --train path/to/starter_kit/data/train.jsonl \
  --out competition/runs/official_sft_2k \
  --n 2000 --epochs 1 --lr 1e-4 --rank 16 --max-len 896 --micro-bs 2 --grad-accum 4
```

This writes the adapter to `competition/runs/official_sft_2k/adapter/` and the required training logs (`train_config.json`, `log_history.jsonl`, `run_summary.json`) to `competition/runs/official_sft_2k/logs/`.

### 2. Merge at `alpha = 0.5` (no adapter folder)
Merge the LoRA adapter into `Qwen/Qwen3-1.7B` at `alpha = 0.5` and save a standalone model and tokenizer to `competition/weights/base/`:

```bash
python competition/merge.py \
  --base Qwen/Qwen3-1.7B \
  --adapter competition/runs/official_sft_2k/adapter \
  --alpha 0.5 \
  --out competition/weights/base \
  --hashes-out competition/logs/merged_weights_info.json
```

### 3. Install Dependencies & Run Offline Inference
`competition/requirements.txt` lists the minimal runtime packages for `solve.py` (the Appendix B server already pre-installs Python 3.14, PyTorch 2.13, `transformers 5.19`, `peft 0.22`, and `vLLM 0.32`).

```bash
pip install -r competition/requirements.txt

python competition/solve.py \
  --input path/to/dev_unlabeled.jsonl \
  --output-dir competition/local_eval/merged_a05_dev1000 \
  --weights-dir competition/weights

python path/to/starter_kit/validate.py \
  competition/local_eval/merged_a05_dev1000/predictions.csv \
  path/to/starter_kit/data/dev_unlabeled.jsonl \
  competition/local_eval/merged_a05_dev1000/generations.jsonl

python path/to/starter_kit/evaluate.py \
  competition/local_eval/merged_a05_dev1000/predictions.csv \
  path/to/starter_kit/data/dev.jsonl \
  --details
```

`competition/solve.py` is the organisers' starter-kit `solve.py` with only two minimal edits: UTF-8 file encoding on the JSONL/CSV `open()` calls and an optional `SOLVE_BATCH` environment variable override (default `48`, matching the official template).

## Model Weights
- **Download link (pinned revision):** [krishnamanohar01/cluelens-qwen3-1.7b-merged-a05 @ `8a1819c`](https://huggingface.co/krishnamanohar01/cluelens-qwen3-1.7b-merged-a05/tree/8a1819c6ebe3d3a61c81cbe6b726d48043ed2a6d) (`https://huggingface.co/krishnamanohar01/cluelens-qwen3-1.7b-merged-a05`, revision `8a1819c6ebe3d3a61c81cbe6b726d48043ed2a6d`)
- **Merged model SHA-256 (`weights/base/model.safetensors`):** `8e47b277008f3acad2e63226ed36974f5fd5141eb969761e247e1a4deeae7587`
- **Unique parameter count (tied embeddings counted once):** `1,720,574,976` (1.72B)

## Key Files
- `competition/solve.py` — organisers' inference template (offline, pure-model, `max_new_tokens=1024`)
- `competition/merge.py` — merges `official_sft_2k` at `alpha=0.5` into `weights/base/`
- `competition/train_official.py` — reproducible low-VRAM LoRA trainer
- `competition/REPORT.md` — technical report (approach, ablations, error analysis, compute, hashes)
- `competition/runs/official_sft_2k/logs/` — `train_config.json`, `log_history.jsonl`, `run_summary.json`
- `competition/logs/merged_weights_info.json` — merged model SHA-256 and parameter count
