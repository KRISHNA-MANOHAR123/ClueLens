"""Merge official_sft_2k LoRA adapter into Qwen/Qwen3-1.7B at alpha=0.5.

Saves a standalone merged model and tokenizer to --out (default:
competition/weights/base) with NO adapter folder, so total parameters at
inference equal the base Qwen3-1.7B count (~1.72B, tied embeddings counted once).

Writes SHA-256 hashes and parameter count to --hashes-out (default:
competition/logs/merged_weights_info.json).
"""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path

import torch
import transformers
from peft import PeftModel
from transformers import AutoModelForCausalLM, AutoTokenizer


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 24), b""):
            h.update(chunk)
    return h.hexdigest()


def count_unique_params(model) -> int:
    seen: set[int] = set()
    total = 0
    for p in model.parameters():
        ptr = p.data_ptr()
        if ptr in seen:
            continue
        seen.add(ptr)
        total += p.numel()
    return total


def main() -> None:
    ap = argparse.ArgumentParser(description="Merge LoRA adapter into base model at given alpha.")
    ap.add_argument("--base", default="Qwen/Qwen3-1.7B")
    ap.add_argument("--adapter", default="competition/runs/official_sft_2k/adapter")
    ap.add_argument("--alpha", type=float, default=0.5)
    ap.add_argument("--out", default="competition/weights/base")
    ap.add_argument("--hashes-out", default="competition/logs/merged_weights_info.json")
    ap.add_argument("--online", action="store_true", help="Allow HF downloads if base is not cached.")
    args = ap.parse_args()

    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)
    local_only = not args.online

    major, minor = (int(x) for x in transformers.__version__.split(".")[:2])
    dtype_kw = "dtype" if (major, minor) >= (4, 56) else "torch_dtype"

    print(f"Loading base model {args.base} (local_files_only={local_only})...")
    tok = AutoTokenizer.from_pretrained(args.base, local_files_only=local_only)
    model = AutoModelForCausalLM.from_pretrained(
        args.base,
        local_files_only=local_only,
        **{dtype_kw: torch.float16},
    )

    print(f"Loading adapter {args.adapter} and scaling lora_B by alpha={args.alpha}...")
    pm = PeftModel.from_pretrained(model, args.adapter)
    if args.alpha != 1.0:
        for _, mod in pm.named_modules():
            if hasattr(mod, "lora_B") and "default" in mod.lora_B:
                mod.lora_B["default"].weight.data.mul_(args.alpha)
    merged = pm.merge_and_unload()
    merged.eval()

    n_params = count_unique_params(merged)
    print(f"Saving merged model and tokenizer to {out_dir} (no adapter folder)...")
    merged.save_pretrained(str(out_dir), safe_serialization=True)
    tok.save_pretrained(str(out_dir))

    hashes = {}
    for p in sorted(out_dir.rglob("*")):
        if p.is_file() and p.suffix in (".safetensors", ".bin", ".pt", ".gguf"):
            hashes[p.name] = sha256_file(p)

    info = {
        "base_model": args.base,
        "adapter": str(args.adapter),
        "alpha": args.alpha,
        "merged_dir": str(out_dir),
        "n_params": n_params,
        "weight_sha256": hashes,
    }
    hashes_path = Path(args.hashes_out)
    hashes_path.parent.mkdir(parents=True, exist_ok=True)
    hashes_path.write_text(json.dumps(info, indent=2), encoding="utf-8")
    print(json.dumps(info, indent=2))


if __name__ == "__main__":
    main()
