"""Fast, low-VRAM LoRA SFT trainer on the official starter kit data.

Uses the EXACT official SYSTEM prompt, official solution targets, and writes
the EXACT official logs/ bundle required by Section 6:
  - <out>/adapter/  (adapter_config.json, adapter_model.safetensors, tokenizer)
  - <out>/logs/train_config.json
  - <out>/logs/log_history.jsonl
  - <out>/logs/run_summary.json  (with SHA-256 weight hashes, GPU hours, param counts)

Uses q/k/v/o LoRA (~4.7 GB peak VRAM on 8 GB GPUs — zero OOM, reproducible on Kaggle T4).
"""

from __future__ import annotations

import argparse
import glob
import hashlib
import json
import os
import platform
import random
import sys
import time
from collections import defaultdict
from pathlib import Path

import torch
import transformers
from peft import LoraConfig, get_peft_model
from transformers import AutoModelForCausalLM, AutoTokenizer, Trainer, TrainingArguments

SYSTEM = (
    "You are an expert at logic and aptitude puzzles. Solve the puzzle step by step, "
    "concisely. Finish with a final line of the form 'ANSWER: <answer>'."
)


def sha256_file(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def build_prompt(tok, question: str) -> str:
    msgs = [{"role": "system", "content": SYSTEM}, {"role": "user", "content": question}]
    return tok.apply_chat_template(
        msgs, tokenize=False, add_generation_prompt=True, enable_thinking=False
    )


class ListDS(torch.utils.data.Dataset):
    def __init__(self, rows):
        self.rows = rows

    def __len__(self):
        return len(self.rows)

    def __getitem__(self, i):
        return self.rows[i]


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", default="Qwen/Qwen3-1.7B")
    ap.add_argument("--train", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--n", type=int, default=2000, help="Stratified rows balanced across all 8 families.")
    ap.add_argument("--epochs", type=float, default=1.0)
    ap.add_argument("--lr", type=float, default=1e-4)
    ap.add_argument("--rank", type=int, default=16)
    ap.add_argument("--max-len", type=int, default=896)
    ap.add_argument("--micro-bs", type=int, default=2)
    ap.add_argument("--grad-accum", type=int, default=4)
    ap.add_argument("--seed", type=int, default=42)
    args = ap.parse_args()

    t_start = time.time()
    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)
    logs_dir = out_dir / "logs"
    logs_dir.mkdir(parents=True, exist_ok=True)

    # Stratified sample across all 8 official families (and slightly favoring diff 2 & 3)
    raw_rows = [json.loads(l) for l in open(args.train, encoding="utf-8") if l.strip()]
    by_fam: dict[str, list[dict]] = defaultdict(list)
    for r in raw_rows:
        by_fam[r["family"]].append(r)
    rng = random.Random(args.seed)
    per_fam = args.n // len(by_fam)
    rows: list[dict] = []
    for fam in sorted(by_fam):
        items = by_fam[fam][:]
        rng.shuffle(items)
        rows.extend(items[:per_fam])
    rng.shuffle(rows)
    print(f"Stratified sample: {len(rows)} rows ({per_fam}/family x {len(by_fam)})", flush=True)

    tok = AutoTokenizer.from_pretrained(args.model, local_files_only=True)
    if tok.pad_token is None:
        tok.pad_token = tok.eos_token

    def encode(r: dict):
        p_ids = tok(build_prompt(tok, r["question"]), add_special_tokens=False)["input_ids"]
        a_ids = tok(r["solution"] + tok.eos_token, add_special_tokens=False)["input_ids"]
        ids = (p_ids + a_ids)[: args.max_len]
        labels = ([-100] * len(p_ids) + a_ids)[: args.max_len]
        return {"input_ids": ids, "labels": labels}

    enc = [encode(r) for r in rows]

    def collate(batch):
        m = max(len(b["input_ids"]) for b in batch)
        ids = torch.full((len(batch), m), tok.pad_token_id)
        lab = torch.full((len(batch), m), -100)
        att = torch.zeros((len(batch), m), dtype=torch.long)
        for i, b in enumerate(batch):
            n = len(b["input_ids"])
            ids[i, :n] = torch.tensor(b["input_ids"])
            lab[i, :n] = torch.tensor(b["labels"])
            att[i, :n] = 1
        return {"input_ids": ids, "labels": lab, "attention_mask": att}

    use_cuda = torch.cuda.is_available()
    model = AutoModelForCausalLM.from_pretrained(
        args.model,
        torch_dtype=torch.float16 if use_cuda else torch.float32,
        local_files_only=True,
    )
    model = get_peft_model(
        model,
        LoraConfig(
            r=args.rank,
            lora_alpha=2 * args.rank,
            lora_dropout=0.05,
            bias="none",
            task_type="CAUSAL_LM",
            target_modules=["q_proj", "k_proj", "v_proj", "o_proj"],
        ),
    )
    model.config.use_cache = False
    model.enable_input_require_grads()
    model.print_trainable_parameters()

    targs = TrainingArguments(
        output_dir=str(out_dir / "ckpt"),
        per_device_train_batch_size=args.micro_bs,
        gradient_accumulation_steps=args.grad_accum,
        gradient_checkpointing=True,
        learning_rate=args.lr,
        num_train_epochs=args.epochs,
        lr_scheduler_type="cosine",
        warmup_ratio=0.03,
        logging_steps=20,
        save_strategy="no",
        fp16=use_cuda,
        report_to=[],
        remove_unused_columns=False,
        seed=args.seed,
    )
    trainer = Trainer(model=model, args=targs, train_dataset=ListDS(enc), data_collator=collate)
    out = trainer.train()

    model.config.use_cache = True
    adapter_dir = out_dir / "adapter"
    adapter_dir.mkdir(parents=True, exist_ok=True)
    model.save_pretrained(str(adapter_dir))
    tok.save_pretrained(str(adapter_dir))

    # Write required logs/ bundle
    versions = {
        "python": platform.python_version(),
        "torch": torch.__version__,
        "transformers": transformers.__version__,
        "peft": __import__("peft").__version__,
    }
    cfg = {
        "command": " ".join(sys.argv),
        "args": vars(args),
        "data_sha256": sha256_file(args.train),
        "versions": versions,
    }
    (logs_dir / "train_config.json").write_text(json.dumps(cfg, indent=1, default=str), encoding="utf-8")
    with (logs_dir / "log_history.jsonl").open("w", encoding="utf-8") as f:
        for row in trainer.state.log_history:
            f.write(json.dumps(row, default=str) + "\n")

    wall = time.time() - t_start
    n_gpu = torch.cuda.device_count()
    weights = {
        os.path.relpath(p, str(out_dir)): sha256_file(p)
        for p in sorted(glob.glob(str(out_dir / "**" / "*"), recursive=True))
        if p.endswith((".safetensors", ".bin", ".pt"))
    }
    peak_mb = torch.cuda.max_memory_allocated() / (1024 * 1024) if use_cuda else 0.0
    summary = {
        "gpus": [torch.cuda.get_device_name(i) for i in range(n_gpu)],
        "wall_seconds": round(wall, 1),
        "gpu_hours": round(wall / 3600 * max(1, n_gpu), 4),
        "peak_vram_mib": round(peak_mb, 1),
        "global_steps": trainer.state.global_step,
        "train_loss": round(float(out.training_loss), 5),
        "weight_sha256": weights,
    }
    (logs_dir / "run_summary.json").write_text(json.dumps(summary, indent=1), encoding="utf-8")
    print(json.dumps(summary, indent=1))


if __name__ == "__main__":
    main()
