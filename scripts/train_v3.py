"""Train ClueLens LoRA adapter v3 from base Qwen/Qwen3-1.7B on balanced 5-type data.

Never trains on validation or final test sets.
Supports --max-steps for a quick GPU speed & VRAM trial before full training.
"""

from __future__ import annotations

import argparse
import json
import time
from pathlib import Path

import torch
from peft import LoraConfig, get_peft_model
from transformers import AutoModelForCausalLM, AutoTokenizer, Trainer, TrainingArguments


def parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(description="Train ClueLens LoRA v3 from base Qwen3-1.7B.")
    p.add_argument("--data", default="data/train.jsonl")
    p.add_argument("--base", default="Qwen/Qwen3-1.7B")
    p.add_argument("--output", required=True, help="Output folder for v3 adapter.")
    p.add_argument("--epochs", type=float, default=2.0)
    p.add_argument("--max-steps", type=int, default=-1, help="Set e.g. 20 for a short trial.")
    p.add_argument("--batch-size", type=int, default=2)
    p.add_argument("--grad-accum", type=int, default=4)
    p.add_argument("--lr", type=float, default=2e-4)
    p.add_argument("--rank", type=int, default=16)
    p.add_argument("--max-length", type=int, default=1024)
    p.add_argument("--seed", type=int, default=42)
    return p.parse_args()


def main() -> None:
    args = parse_args()
    data_path = Path(args.data).resolve()
    output_dir = Path(args.output).resolve()
    if "val" in data_path.name.lower() or "test" in data_path.name.lower():
        raise SystemExit(f"Refusing to train on non-train split: {data_path.name}")

    rows = [json.loads(line) for line in data_path.open("r", encoding="utf-8") if line.strip()]
    counts: dict[str, int] = {}
    for r in rows:
        t = r.get("type", "unknown")
        counts[t] = counts.get(t, 0) + 1
    print(f"Loaded {len(rows)} training rows from {data_path}: {counts}")

    tok = AutoTokenizer.from_pretrained(args.base)
    if tok.pad_token is None:
        tok.pad_token = tok.eos_token

    def encode(row: dict):
        msgs = row["messages"]
        prompt = tok.apply_chat_template(
            msgs[:-1], tokenize=False, add_generation_prompt=True, enable_thinking=False
        )
        p_ids = tok(prompt, add_special_tokens=False).input_ids
        a_ids = tok(msgs[-1]["content"] + "<|im_end|>\n", add_special_tokens=False).input_ids
        ids = p_ids + a_ids
        if len(ids) > args.max_length:
            return None
        return {"input_ids": ids, "labels": [-100] * len(p_ids) + a_ids}

    encoded = [e for r in rows if (e := encode(r)) is not None]
    print(f"Encoded {len(encoded)}/{len(rows)} rows (max_length={args.max_length})")

    def collate(batch: list[dict]):
        max_len = max(len(x["input_ids"]) for x in batch)
        pad = lambda seq, v: seq + [v] * (max_len - len(seq))
        return {
            "input_ids": torch.tensor([pad(x["input_ids"], tok.pad_token_id) for x in batch]),
            "attention_mask": torch.tensor([pad([1] * len(x["input_ids"]), 0) for x in batch]),
            "labels": torch.tensor([pad(x["labels"], -100) for x in batch]),
        }

    use_cuda = torch.cuda.is_available()
    dtype = torch.float16 if use_cuda else torch.float32
    model = AutoModelForCausalLM.from_pretrained(args.base, torch_dtype=dtype)
    model = get_peft_model(
        model,
        LoraConfig(
            r=args.rank,
            lora_alpha=args.rank * 2,
            lora_dropout=0.05,
            bias="none",
            task_type="CAUSAL_LM",
            target_modules=["q_proj", "k_proj", "v_proj", "o_proj"],
        ),
    )
    model.config.use_cache = False
    model.enable_input_require_grads()
    model.print_trainable_parameters()

    ckpt_dir = output_dir / "_ckpt"
    t0 = time.perf_counter()
    targs = TrainingArguments(
        output_dir=str(ckpt_dir),
        num_train_epochs=args.epochs,
        max_steps=args.max_steps,
        per_device_train_batch_size=args.batch_size,
        gradient_accumulation_steps=args.grad_accum,
        gradient_checkpointing=True,
        learning_rate=args.lr,
        fp16=use_cuda,
        logging_steps=10 if args.max_steps > 0 else 25,
        save_strategy="no",
        report_to="none",
        remove_unused_columns=False,
        seed=args.seed,
    )
    trainer = Trainer(
        model=model,
        args=targs,
        train_dataset=encoded,
        data_collator=collate,
    )
    result = trainer.train()
    elapsed = time.perf_counter() - t0
    peak_mb = torch.cuda.max_memory_allocated() / (1024 * 1024) if use_cuda else 0.0
    print(f"Done in {elapsed:.1f}s | loss={result.training_loss:.4f} | peak_vram={peak_mb:.0f} MiB")

    if args.max_steps <= 0:
        model.config.use_cache = True
        output_dir.mkdir(parents=True, exist_ok=True)
        model.save_pretrained(str(output_dir))
        tok.save_pretrained(str(output_dir))
        print(f"Saved v3 adapter to {output_dir}")
    else:
        print("Trial run complete (adapter not saved).")


if __name__ == "__main__":
    main()
