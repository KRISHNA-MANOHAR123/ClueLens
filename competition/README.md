# ClueLens — Small Brain, Big Reasoning (Reproducibility Guide)

## Reproducing the Submitted Model (Free Kaggle T4 GPU)

```bash
# 1. Train balanced LoRA SFT (q/k/v/o, r=16, lr=1e-4, 1 epoch, n=2000 stratified)
python competition/train_official.py \
  --model Qwen/Qwen3-1.7B \
  --train competition/starter/small_brain_big_reasoning_starter_kit/data/train.jsonl \
  --out competition/runs/official_sft_2k \
  --n 2000 --epochs 1 --lr 1e-4 --rank 16 --max-len 896 --micro-bs 2 --grad-accum 4

# 2. Evaluate and verify with official validate.py + evaluate.py (alpha=0.5 scaled merge)
python competition/eval_official.py \
  --input competition/data/official_eval_220_unlabeled.jsonl \
  --labels competition/data/official_eval_220.jsonl \
  --out-dir competition/logs/official_sft_2k_a05 \
  --adapter competition/runs/official_sft_2k/adapter \
  --alpha 0.5 --batch-size 16 --max-new-tokens 512
```

## Key Artifacts
- `REPORT.md` — full technical report (approach, ablations, error analysis, compute, SHA-256 hashes)
- `train_official.py` — reproducible low-VRAM LoRA trainer (writes official `logs/` bundle)
- `eval_official.py` — official prompt/extractor/validator/scorer wrapper with `--alpha` LoRA interpolation
- `runs/official_sft_2k/logs/` — `train_config.json`, `log_history.jsonl`, `run_summary.json`
- `logs/official_zeroshot/`, `logs/official_sft_2k_a10/`, `logs/official_sft_2k_a05/` — validated `predictions.csv`, `generations.jsonl`, and `eval.txt`

## Pre-Submission Compliance Reminder
- Set GitHub repo `KRISHNA-MANOHAR123/ClueLens` and any Hugging Face weight repos to **private** until after the deadline (Section 4 & 6 of the problem statement).
- Never publish weights before the deadline.
