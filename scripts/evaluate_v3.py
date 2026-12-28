"""Evaluate Base, v2, and v3 on val and test_final with greedy decoding.

Also computes a validation-only routing table (choosing Base or v3 per puzzle
type strictly from val results; unknown types always go to Base) and reports
the routed system score on test_final as its own row.

Saves raw outputs to JSON so every published number is auditable.
"""

from __future__ import annotations

import argparse
import json
import re
from pathlib import Path

DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]


def extract_answer(text: str) -> str:
    if "ANSWER:" in text:
        return text.split("ANSWER:")[-1].strip()
    return text.strip()


def is_correct(ptype: str, text: str, gold: str) -> bool:
    if "ANSWER:" not in text:
        return False
    ans = extract_answer(text)
    if ptype == "Series":
        found = re.findall(r"-?\d+", ans.replace(",", ""))
        return bool(found) and found[-1] == gold
    if ptype == "Seating":
        found = re.findall(r"[A-Z][a-z]+", ans)
        return bool(found) and found[-1].lower() == gold.lower()
    if ptype == "Direction":
        norm = re.sub(r"[\s_]+", "-", ans.lower())
        compact = re.sub(r"[\s_-]+", "", ans.lower())
        return gold.lower() in norm or gold.replace("-", "").lower() in compact
    if ptype == "Scheduling":
        found = re.findall(r"\b(?:%s)\b" % "|".join(DAYS), ans, flags=re.IGNORECASE)
        return bool(found) and found[-1].lower() == gold.lower()
    if ptype == "Coding":
        found = re.findall(r"\b[A-Z]{2,12}\b", ans.upper())
        return bool(found) and found[-1] == gold.upper()
    return gold.lower() in ans.lower()


def load_jsonl(path: Path) -> list[dict]:
    return [json.loads(line) for line in path.open("r", encoding="utf-8") if line.strip()]


def score_outputs(rows: list[dict], outs: list[str]) -> dict:
    types = list(dict.fromkeys(r["type"] for r in rows))
    per_type: dict[str, dict] = {}
    total_ok = 0
    for t in types:
        items = [(r["gold"], o) for r, o in zip(rows, outs) if r["type"] == t]
        ok = sum(is_correct(t, o, g) for g, o in items)
        n = len(items)
        total_ok += ok
        per_type[t] = {"correct": ok, "total": n, "pct": round(100 * ok / n, 1)}
    per_type["Overall"] = {
        "correct": total_ok,
        "total": len(rows),
        "pct": round(100 * total_ok / len(rows), 1),
    }
    return per_type


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--base", default="Qwen/Qwen3-1.7B")
    p.add_argument("--v2", required=True)
    p.add_argument("--v3", required=True)
    p.add_argument("--val", default="data/val.jsonl")
    p.add_argument("--test", default="data/test_final.jsonl")
    p.add_argument("--out-dir", default="eval_results")
    p.add_argument("--batch-size", type=int, default=20)
    args = p.parse_args()

    import torch
    from peft import PeftModel
    from transformers import AutoModelForCausalLM, AutoTokenizer

    device = "cuda" if torch.cuda.is_available() else "cpu"
    dtype = torch.float16 if device == "cuda" else torch.float32

    tok = AutoTokenizer.from_pretrained(args.base)
    tok.padding_side = "left"
    if tok.pad_token is None:
        tok.pad_token = tok.eos_token

    base = AutoModelForCausalLM.from_pretrained(args.base, torch_dtype=dtype).to(device)
    model = PeftModel.from_pretrained(base, args.v2, adapter_name="v2")
    model.load_adapter(args.v3, adapter_name="v3")
    model.eval()

    val_rows = load_jsonl(Path(args.val))
    test_rows = load_jsonl(Path(args.test))
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    def run_split(rows: list[dict], label: str) -> list[str]:
        out: list[str] = []
        for i in range(0, len(rows), args.batch_size):
            batch = rows[i : i + args.batch_size]
            texts = [
                tok.apply_chat_template(
                    r["messages"][:-1],
                    tokenize=False,
                    add_generation_prompt=True,
                    enable_thinking=False,
                )
                for r in batch
            ]
            x = tok(texts, return_tensors="pt", padding=True).to(device)
            with torch.inference_mode():
                y = model.generate(**x, max_new_tokens=600, do_sample=False)
            out.extend(tok.batch_decode(y[:, x.input_ids.shape[1] :], skip_special_tokens=True))
            print(f"  {label}: {len(out)}/{len(rows)}", flush=True)
        return out

    def eval_split(rows: list[dict], split_name: str) -> tuple[dict, dict]:
        outputs: dict[str, list[str]] = {}
        summary: dict[str, dict] = {}
        for label, adapter_name in [("Base", None), ("v2", "v2"), ("v3", "v3")]:
            print(f"[{split_name}] Evaluating {label}...")
            if adapter_name is None:
                with model.disable_adapter():
                    outputs[label] = run_split(rows, f"{split_name}/{label}")
            else:
                model.set_adapter(adapter_name)
                outputs[label] = run_split(rows, f"{split_name}/{label}")
            summary[label] = score_outputs(rows, outputs[label])
        return summary, outputs

    val_summary, val_outputs = eval_split(val_rows, "val")
    test_summary, test_outputs = eval_split(test_rows, "test_final")

    # Routing decision STRICTLY from val results (Base vs v3; ties go to Base; unknown -> Base)
    types = list(dict.fromkeys(r["type"] for r in val_rows))
    routing: dict[str, str] = {}
    for t in types:
        base_pct = val_summary["Base"][t]["pct"]
        v3_pct = val_summary["v3"][t]["pct"]
        routing[t] = "v3" if v3_pct > base_pct else "base"
    routing["default"] = "base"

    # Compute routed outputs on test_final
    routed_outs = [
        test_outputs["v3"][i] if routing.get(r["type"], "base") == "v3" else test_outputs["Base"][i]
        for i, r in enumerate(test_rows)
    ]
    test_summary["Routed"] = score_outputs(test_rows, routed_outs)

    # Print clear tables
    print("\n=== ROUTING TABLE (chosen from VAL only) ===")
    for k, v in routing.items():
        print(f"  {k:12} -> {v}")

    for name, summ in [("VAL", val_summary), ("TEST_FINAL (held-out templates)", test_summary)]:
        print(f"\n=== {name} ===")
        for label, scores in summ.items():
            line = " | ".join(f"{t}: {s['correct']}/{s['total']} ({s['pct']}%)" for t, s in scores.items())
            print(f"  {label:6} -> {line}")

    (out_dir / "routing.json").write_text(json.dumps(routing, indent=2), encoding="utf-8")
    (out_dir / "val_summary.json").write_text(json.dumps(val_summary, indent=2), encoding="utf-8")
    (out_dir / "test_final_summary.json").write_text(json.dumps(test_summary, indent=2), encoding="utf-8")
    (out_dir / "val_raw_outputs.json").write_text(
        json.dumps({"rows": val_rows, "outputs": val_outputs}, indent=2), encoding="utf-8"
    )
    (out_dir / "test_final_raw_outputs.json").write_text(
        json.dumps(
            {
                "rows": test_rows,
                "outputs": test_outputs,
                "routed_model_used": [routing.get(r["type"], "base") for r in test_rows],
                "routed_outputs": routed_outs,
            },
            indent=2,
        ),
        encoding="utf-8",
    )
    print(f"\nSaved summaries and raw outputs to {out_dir}")


if __name__ == "__main__":
    main()
