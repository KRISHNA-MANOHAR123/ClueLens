"""Fast evaluator using the exact official starter kit prompt, extractor, validator & scorer.

Supports --alpha (0.0..1.0) to scale a LoRA adapter delta before merging:
  W = W_base + alpha * Delta_LoRA
This preserves base-model reasoning on unseen puzzle types while keeping the
seen/harder gains of fine-tuning — directly optimizing:
  objective = seen^0.3 * harder^0.3 * unseen^0.4
with zero extra parameters and zero solvers/routing.
"""

from __future__ import annotations

import argparse
import csv
import json
import subprocess
import sys
import time
from collections import Counter
from pathlib import Path

import torch
from transformers import AutoModelForCausalLM, AutoTokenizer, StoppingCriteria, StoppingCriteriaList

SK = Path(__file__).resolve().parent / "starter" / "small_brain_big_reasoning_starter_kit"
sys.path.insert(0, str(SK))
from evaluate import extract_answer  # noqa: E402

SYSTEM = (
    "You are an expert at logic and aptitude puzzles. Solve the puzzle step by step, "
    "concisely. Finish with a final line of the form 'ANSWER: <answer>'."
)


class LoopStop(StoppingCriteria):
    def __init__(self, tok, prompt_len: int, repeats: int = 4, every: int = 32):
        self.tok, self.prompt_len, self.repeats, self.every = tok, prompt_len, repeats, every

    def __call__(self, input_ids, scores, **kwargs):
        done = torch.zeros(input_ids.shape[0], dtype=torch.bool, device=input_ids.device)
        n = input_ids.shape[1] - self.prompt_len
        if n < 128 or n % self.every:
            return done
        for i, t in enumerate(self.tok.batch_decode(input_ids[:, self.prompt_len :], skip_special_tokens=True)):
            lines = [l.strip() for l in t.splitlines()[:-1] if len(l.strip()) >= 20]
            if lines and max(Counter(lines).values()) >= self.repeats:
                done[i] = True
        return done


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--input", required=True)
    p.add_argument("--labels", required=True)
    p.add_argument("--out-dir", required=True)
    p.add_argument("--base", default="Qwen/Qwen3-1.7B")
    p.add_argument("--adapter", default=None)
    p.add_argument("--alpha", type=float, default=1.0, help="LoRA merge scaling factor (0.0..1.0).")
    p.add_argument("--max-new-tokens", type=int, default=1024)
    p.add_argument("--batch-size", type=int, default=32)
    args = p.parse_args()

    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    tok = AutoTokenizer.from_pretrained(args.base, local_files_only=True)
    tok.padding_side = "left"
    if tok.pad_token is None:
        tok.pad_token = tok.eos_token

    model = AutoModelForCausalLM.from_pretrained(
        args.base, torch_dtype=torch.float16, local_files_only=True
    ).to("cuda")

    if args.adapter and args.alpha > 0.0:
        from peft import PeftModel

        pm = PeftModel.from_pretrained(model, args.adapter)
        if args.alpha != 1.0:
            # Scale lora_B weights by alpha before merging (exact linear interpolation W_base + alpha * dW)
            for name, mod in pm.named_modules():
                if hasattr(mod, "lora_B") and "default" in mod.lora_B:
                    mod.lora_B["default"].weight.data.mul_(args.alpha)
        model = pm.merge_and_unload()

    model.eval()

    rows = [json.loads(l) for l in Path(args.input).open("r", encoding="utf-8") if l.strip()]
    order = sorted(range(len(rows)), key=lambda i: len(rows[i]["question"]))

    answers: dict[str, str] = {}
    gens: dict[str, dict] = {}
    t0 = time.perf_counter()
    bs = args.batch_size
    idx = 0
    total_toks = 0

    while idx < len(order):
        batch_idx = order[idx : idx + bs]
        prompts = [
            tok.apply_chat_template(
                [{"role": "system", "content": SYSTEM}, {"role": "user", "content": rows[i]["question"]}],
                tokenize=False,
                add_generation_prompt=True,
                enable_thinking=False,
            )
            for i in batch_idx
        ]
        try:
            enc = tok(prompts, return_tensors="pt", padding=True).to("cuda")
            stop = StoppingCriteriaList([LoopStop(tok, enc["input_ids"].shape[1])])
            with torch.inference_mode():
                out = model.generate(
                    **enc,
                    max_new_tokens=args.max_new_tokens,
                    do_sample=False,
                    pad_token_id=tok.pad_token_id,
                    stopping_criteria=stop,
                )
            gen = out[:, enc["input_ids"].shape[1] :]
            lens = (gen != tok.pad_token_id).sum(dim=1).tolist()
            texts = tok.batch_decode(gen, skip_special_tokens=True)
        except torch.cuda.OutOfMemoryError:
            torch.cuda.empty_cache()
            if bs == 1:
                raise
            bs = max(1, bs // 2)
            print(f"OOM -> batch size {bs}", flush=True)
            continue

        total_toks += sum(lens)
        for i, txt, n in zip(batch_idx, texts, lens):
            rid = rows[i]["id"]
            answers[rid] = extract_answer(txt)[:64]
            gens[rid] = {"id": rid, "sample": 0, "n_tokens": int(n), "text": txt}
        idx += len(batch_idx)
        print(f"  {idx}/{len(order)} | {time.perf_counter() - t0:.0f}s | mean_tok={total_toks / idx:.1f}", flush=True)

    pred_path = out_dir / "predictions.csv"
    with pred_path.open("w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(["id", "answer"])
        for r in rows:
            w.writerow([r["id"], answers.get(r["id"], "")])

    gen_path = out_dir / "generations.jsonl"
    with gen_path.open("w", encoding="utf-8") as f:
        for r in rows:
            f.write(json.dumps(gens[r["id"]], ensure_ascii=False) + "\n")

    print(f"\n=== validate.py ({out_dir.name}) ===")
    subprocess.run([sys.executable, str(SK / "validate.py"), str(pred_path), args.input, str(gen_path)], check=False)

    print(f"\n=== evaluate.py ({out_dir.name}) ===")
    res = subprocess.run(
        [sys.executable, str(SK / "evaluate.py"), str(pred_path), args.labels, "--details"],
        capture_output=True,
        text=True,
        check=False,
    )
    print(res.stdout)
    (out_dir / "eval.txt").write_text(res.stdout, encoding="utf-8")


if __name__ == "__main__":
    main()
