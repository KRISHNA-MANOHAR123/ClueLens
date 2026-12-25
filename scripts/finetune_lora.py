#!/usr/bin/env python3
"""
Fine-tune a small LoRA adapter on top of Qwen3-1.7B using chat-format JSONL
exported from ClueLens ("Export training data").

Important:
  LoRA trains a compact low-rank adapter saved to adapters/<name>/.
  It does NOT grow the base model's parameter count.

Example:
  python scripts/finetune_lora.py \
      --data cluelens-training.jsonl \
      --output adapters/my-exam-adapter \
      --epochs 3
"""

import argparse
import json
import os
from pathlib import Path

import torch
from peft import LoraConfig, get_peft_model
from torch.utils.data import Dataset
from transformers import (
    AutoModelForCausalLM,
    AutoTokenizer,
    Trainer,
    TrainingArguments,
)

DEFAULT_BASE_MODEL = "Qwen/Qwen3-1.7B"
ALLOWED_ROLES = {"system", "user", "assistant"}


class ChatJsonlDataset(Dataset):
    """Tokenises chat-format JSONL records: {"messages": [system, user, assistant]}."""

    def __init__(self, jsonl_path: Path, tokenizer, max_length: int = 1024):
        self.samples = []
        with jsonl_path.open("r", encoding="utf-8") as handle:
            for line_no, raw_line in enumerate(handle, start=1):
                line = raw_line.strip()
                if not line:
                    continue
                record = json.loads(line)
                messages = record.get("messages")
                if not isinstance(messages, list) or len(messages) < 2:
                    raise ValueError(
                        f"Line {line_no}: expected 'messages' list with at least 2 entries."
                    )
                cleaned = []
                for msg in messages:
                    role = msg.get("role")
                    content = msg.get("content")
                    if role not in ALLOWED_ROLES or not isinstance(content, str):
                        raise ValueError(
                            f"Line {line_no}: invalid message role or content."
                        )
                    cleaned.append({"role": role, "content": content})

                rendered = tokenizer.apply_chat_template(
                    cleaned,
                    tokenize=False,
                    add_generation_prompt=False,
                    enable_thinking=False,
                )
                encoded = tokenizer(
                    rendered,
                    truncation=True,
                    max_length=max_length,
                    padding="max_length",
                    return_tensors="pt",
                )
                input_ids = encoded["input_ids"].squeeze(0)
                attention_mask = encoded["attention_mask"].squeeze(0)
                labels = input_ids.clone()
                labels[attention_mask == 0] = -100
                self.samples.append(
                    {
                        "input_ids": input_ids,
                        "attention_mask": attention_mask,
                        "labels": labels,
                    }
                )

        if not self.samples:
            raise ValueError(f"No valid training rows found in {jsonl_path}")

    def __len__(self) -> int:
        return len(self.samples)

    def __getitem__(self, idx: int):
        return self.samples[idx]


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description=(
            "Train a small LoRA adapter on ClueLens exported JSONL "
            "(does not grow base model parameter count)."
        )
    )
    parser.add_argument(
        "--data",
        required=True,
        help="Path to exported chat-format JSONL file.",
    )
    parser.add_argument(
        "--output",
        default="adapters/custom",
        help="Output folder for the LoRA adapter (default: adapters/custom).",
    )
    parser.add_argument(
        "--base",
        default=DEFAULT_BASE_MODEL,
        help=f"Base model repo or local path (default: {DEFAULT_BASE_MODEL}).",
    )
    parser.add_argument("--epochs", type=int, default=3)
    parser.add_argument("--batch-size", type=int, default=1)
    parser.add_argument("--lr", type=float, default=2e-4)
    parser.add_argument("--rank", type=int, default=8, help="LoRA rank r.")
    parser.add_argument("--max-length", type=int, default=1024)
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    data_path = Path(args.data).resolve()
    output_dir = Path(args.output).resolve()

    if not data_path.is_file():
        raise SystemExit(f"Training data file not found: {data_path}")

    output_dir.mkdir(parents=True, exist_ok=True)

    use_cuda = torch.cuda.is_available()
    dtype = torch.float16 if use_cuda else torch.float32

    print(f"Loading tokenizer and base model: {args.base}")
    tokenizer = AutoTokenizer.from_pretrained(args.base)
    if tokenizer.pad_token is None:
        tokenizer.pad_token = tokenizer.eos_token

    model = AutoModelForCausalLM.from_pretrained(args.base, torch_dtype=dtype)

    lora_config = LoraConfig(
        r=args.rank,
        lora_alpha=args.rank * 2,
        lora_dropout=0.05,
        bias="none",
        task_type="CAUSAL_LM",
        target_modules=["q_proj", "k_proj", "v_proj", "o_proj"],
    )
    model = get_peft_model(model, lora_config)
    model.print_trainable_parameters()

    dataset = ChatJsonlDataset(data_path, tokenizer, max_length=args.max_length)
    print(f"Loaded {len(dataset)} training examples from {data_path}")

    training_args = TrainingArguments(
        output_dir=str(output_dir),
        num_train_epochs=args.epochs,
        per_device_train_batch_size=args.batch_size,
        learning_rate=args.lr,
        logging_steps=1,
        save_strategy="no",
        fp16=use_cuda,
        report_to="none",
        remove_unused_columns=False,
    )

    trainer = Trainer(
        model=model,
        args=training_args,
        train_dataset=dataset,
    )
    trainer.train()

    model.save_pretrained(str(output_dir))
    tokenizer.save_pretrained(str(output_dir))
    rel_out = os.path.relpath(output_dir, Path.cwd())
    print(f"\nSaved LoRA adapter to: {rel_out}")
    print(
        "Note: This saves a small LoRA adapter on top of the frozen base model "
        "and does not grow the model's parameter count."
    )
    print(f"To serve it in app.py, set: USER_ADAPTER={rel_out}")


if __name__ == "__main__":
    main()
