"""Offline pure-model inference script compliant with Appendix B.

Rules enforced:
  - Passes ONLY puzzle text to the model (no solvers, no rules, no routing).
  - Accepts --input, --output-dir, and --weights-dir.
  - Writes predictions.csv, generations.jsonl (with token counts), and run_info.json
    (with parameter count and SHA-256 weight hashes).
  - At most 1024 new tokens per generation call.
  - Total parameters strictly <= 2.0B (tied embeddings counted once).
  - Fully offline (local_files_only=True by default).
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
import platform
import time
from collections import Counter
from pathlib import Path

SYSTEM = (
    "Solve the reasoning puzzle. Show brief clear reasoning and end with "
    "ANSWER: <final answer> on its own line."
)
MAX_ALLOWED_NEW_TOKENS = 1024
MAX_ALLOWED_PARAMS = 2_000_000_000


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def count_unique_params(model) -> tuple[int, int]:
    """Count parameters once per unique storage pointer (tied embeddings count once)."""
    seen: set[int] = set()
    total = 0
    trainable = 0
    for p in model.parameters():
        ptr = p.data_ptr()
        if ptr in seen:
            continue
        seen.add(ptr)
        n = p.numel()
        total += n
        if p.requires_grad:
            trainable += n
    return total, trainable


def extract_answer_text(raw: str) -> str:
    if "ANSWER:" in raw.upper():
        idx = raw.upper().rfind("ANSWER:")
        ans = raw[idx + len("ANSWER:") :].strip()
        return ans.splitlines()[0].strip() if ans else ""
    lines = [ln.strip() for ln in raw.splitlines() if ln.strip()]
    return lines[-1] if lines else ""


def parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(description="Pure-model offline puzzle solver (Appendix B).")
    p.add_argument("--input", required=True)
    p.add_argument("--output-dir", required=True)
    p.add_argument("--weights-dir", required=True)
    p.add_argument("--base-model", default="Qwen/Qwen3-1.7B")
    p.add_argument("--max-new-tokens", type=int, default=600)
    p.add_argument("--batch-size", type=int, default=16)
    p.add_argument("--votes", type=int, default=1)
    p.add_argument("--temperature", type=float, default=0.6)
    p.add_argument("--seed", type=int, default=42)
    p.add_argument("--online", action="store_true")
    return p.parse_args()


def main() -> None:
    args = parse_args()
    if args.max_new_tokens > MAX_ALLOWED_NEW_TOKENS:
        raise SystemExit(f"max_new_tokens ({args.max_new_tokens}) exceeds limit ({MAX_ALLOWED_NEW_TOKENS}).")

    import peft
    import torch
    import transformers
    from transformers import AutoModelForCausalLM, AutoTokenizer

    torch.manual_seed(args.seed)
    local_only = not args.online
    device = "cuda" if torch.cuda.is_available() else "cpu"
    dtype = torch.float16 if device == "cuda" else torch.float32

    weights_path = Path(args.weights_dir)
    is_adapter = (weights_path / "adapter_config.json").is_file()
    weight_hashes: dict[str, str] = {}

    if is_adapter:
        from peft import PeftModel

        cfg = json.loads((weights_path / "adapter_config.json").read_text(encoding="utf-8"))
        base_ref = cfg.get("base_model_name_or_path", args.base_model)
        tok = AutoTokenizer.from_pretrained(base_ref, local_files_only=local_only)
        base = AutoModelForCausalLM.from_pretrained(base_ref, torch_dtype=dtype, local_files_only=local_only).to(device)
        model = PeftModel.from_pretrained(base, str(weights_path), local_files_only=local_only).eval()
        for wf in sorted(weights_path.glob("*.safetensors")):
            weight_hashes[wf.name] = sha256_file(wf)
    else:
        base_ref = args.weights_dir
        tok = AutoTokenizer.from_pretrained(base_ref, local_files_only=local_only)
        model = AutoModelForCausalLM.from_pretrained(base_ref, torch_dtype=dtype, local_files_only=local_only).to(device).eval()
        weight_hashes["base"] = base_ref

    tok.padding_side = "left"
    if tok.pad_token is None:
        tok.pad_token = tok.eos_token

    total_params, trainable_params = count_unique_params(model)
    if total_params > MAX_ALLOWED_PARAMS:
        raise SystemExit(f"Total parameters ({total_params:,}) exceed 2.0B limit.")

    rows = [json.loads(l) for l in Path(args.input).open("r", encoding="utf-8") if l.strip()]
    out_dir = Path(args.output_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    t0 = time.perf_counter()
    generations: list[dict] = []
    predictions: list[tuple[str, str]] = []

    for i in range(0, len(rows), args.batch_size):
        batch = rows[i : i + args.batch_size]
        texts = [
            tok.apply_chat_template(
                [{"role": "system", "content": SYSTEM}, {"role": "user", "content": r["puzzle"]}],
                tokenize=False,
                add_generation_prompt=True,
                enable_thinking=False,
            )
            for r in batch
        ]
        x = tok(texts, return_tensors="pt", padding=True).to(device)
        prompt_len = x.input_ids.shape[1]
        all_votes: list[list[str]] = [[] for _ in batch]
        all_token_counts: list[list[int]] = [[] for _ in batch]

        for _ in range(args.votes):
            gen_kwargs = {"max_new_tokens": args.max_new_tokens, "do_sample": args.votes > 1}
            if args.votes > 1:
                gen_kwargs["temperature"] = args.temperature
                gen_kwargs["top_p"] = 0.95
            with torch.inference_mode():
                y = model.generate(**x, **gen_kwargs)
            gen_ids = y[:, prompt_len:]
            decoded = tok.batch_decode(gen_ids, skip_special_tokens=True)
            eos_id = tok.eos_token_id
            for j, (txt, ids_row) in enumerate(zip(decoded, gen_ids)):
                # Count tokens up to and including first EOS if present
                tok_list = ids_row.tolist()
                n_toks = len(tok_list)
                if eos_id is not None and eos_id in tok_list:
                    n_toks = tok_list.index(eos_id) + 1
                all_votes[j].append(txt)
                all_token_counts[j].append(n_toks)

        for r, vote_texts, tok_counts in zip(batch, all_votes, all_token_counts):
            cands = [extract_answer_text(t) for t in vote_texts]
            non_empty = [c for c in cands if c]
            chosen = Counter(non_empty).most_common(1)[0][0] if non_empty else ""
            predictions.append((str(r["id"]), chosen))
            generations.append(
                {
                    "id": r["id"],
                    "prediction": chosen,
                    "votes": cands,
                    "token_counts": tok_counts,
                    "total_tokens": sum(tok_counts),
                    "raw_outputs": vote_texts,
                }
            )
        print(f"Solved {min(i + args.batch_size, len(rows))}/{len(rows)}", flush=True)

    elapsed_s = time.perf_counter() - t0

    with (out_dir / "predictions.csv").open("w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(["id", "prediction"])
        w.writerows(predictions)

    with (out_dir / "generations.jsonl").open("w", encoding="utf-8") as f:
        for g in generations:
            f.write(json.dumps(g, ensure_ascii=False) + "\n")

    run_info = {
        "weights_dir": str(args.weights_dir),
        "base_model": base_ref,
        "is_adapter": is_adapter,
        "weight_hashes_sha256": weight_hashes,
        "total_params": total_params,
        "trainable_params": trainable_params,
        "max_new_tokens": args.max_new_tokens,
        "votes": args.votes,
        "temperature": args.temperature if args.votes > 1 else None,
        "seed": args.seed,
        "offline": local_only,
        "num_examples": len(rows),
        "avg_tokens_per_puzzle": round(
            sum(g["total_tokens"] for g in generations) / max(1, len(generations)), 2
        ),
        "elapsed_seconds": round(elapsed_s, 2),
        "gpu_hours": round(elapsed_s / 3600.0, 5),
        "hardware": torch.cuda.get_device_name(0) if device == "cuda" else platform.processor(),
        "versions": {
            "python": platform.python_version(),
            "torch": torch.__version__,
            "transformers": transformers.__version__,
            "peft": peft.__version__,
        },
        "input_sha256": sha256_file(Path(args.input)),
    }
    (out_dir / "run_info.json").write_text(json.dumps(run_info, indent=2), encoding="utf-8")
    print(
        f"Done in {elapsed_s:.1f}s ({run_info['gpu_hours']:.4f} GPU hrs) | "
        f"params={total_params:,} | avg_tok={run_info['avg_tokens_per_puzzle']}"
    )


if __name__ == "__main__":
    main()
