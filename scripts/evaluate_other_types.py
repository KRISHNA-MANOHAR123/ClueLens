"""Evaluate Base, Old adapter, and v2 adapter across 5 exam reasoning types:
coding (letter shift / Caesar), direction, scheduling, seating, and series.

This directly checks whether fine-tuning v2 without the original training file
caused regression (catastrophic forgetting) on puzzle types outside series and
seating.
"""

import argparse
import json
import random
import re
from pathlib import Path

SYSTEM = (
    "Solve the exam reasoning puzzle. Reply with exactly these headings, "
    "each on its own line: FACTS:, GOAL:, MODEL:, STEPS:, CHECK:, ANSWER:"
)

NAMES = ["Ravi", "Meena", "Kiran", "Latha", "Imran", "Joseph", "Nisha", "Tara"]
DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
DIRS = ["North", "East", "South", "West"]
WORDS = ["CAT", "DOG", "PEN", "SUN", "MAP", "BOX", "CUP", "KEY", "HAT", "RED", "LOG", "WIN"]


def _shift_word(word: str, k: int) -> str:
    return "".join(chr((ord(ch) - 65 + k) % 26 + 65) for ch in word)


def make_tests(per_type: int = 30, seed: int = 42):
    rng = random.Random(seed)
    tests = []

    # 1. Coding (letter-shift cipher)
    for _ in range(per_type):
        shift = rng.randint(1, 5)
        w1, w2 = rng.sample(WORDS, 2)
        c1, c2 = _shift_word(w1, shift), _shift_word(w2, shift)
        tests.append(
            (
                "Coding",
                f"In a certain code, {w1} is written as {c1}. How is {w2} written in that code?",
                c2,
                "word",
            )
        )

    # 2. Direction (relative grid walk, final cardinal direction from start)
    for _ in range(per_type):
        d1 = rng.choice(["north", "south", "east", "west"])
        dist1 = rng.randint(2, 9)
        perp = ["east", "west"] if d1 in ("north", "south") else ["north", "south"]
        d2 = rng.choice(perp)
        dist2 = rng.randint(2, 9)
        dx = dist1 * (1 if d1 == "east" else -1 if d1 == "west" else 0) + dist2 * (
            1 if d2 == "east" else -1 if d2 == "west" else 0
        )
        dy = dist1 * (1 if d1 == "north" else -1 if d1 == "south" else 0) + dist2 * (
            1 if d2 == "north" else -1 if d2 == "south" else 0
        )
        ns = "north" if dy > 0 else "south"
        ew = "east" if dx > 0 else "west"
        gold = f"{ns}-{ew}"
        tests.append(
            (
                "Direction",
                (
                    f"A student walks {dist1} km {d1}, then turns and walks {dist2} km {d2}. "
                    "In which direction is the student from the starting point (e.g. north-east)?"
                ),
                gold,
                "direction",
            )
        )

    # 3. Scheduling (day-of-week ordering)
    for _ in range(per_type):
        start_idx = rng.randrange(7)
        offset = rng.randint(2, 10)
        gold = DAYS[(start_idx + offset) % 7]
        tests.append(
            (
                "Scheduling",
                (
                    f"A project review is scheduled on {DAYS[start_idx]}. "
                    f"The follow-up meeting is exactly {offset} days later. "
                    "On which day of the week is the follow-up meeting?"
                ),
                gold,
                "day",
            )
        )

    # 4. Seating (reworded 5-person row, left/right)
    for _ in range(per_type):
        row = rng.sample(NAMES, 5)
        clues = [f"{row[i]} is immediately to the left of {row[i + 1]}." for i in range(4)]
        rng.shuffle(clues)
        k = rng.randrange(5)
        ord_words = ["first", "second", "third", "fourth", "fifth"]
        tests.append(
            (
                "Seating",
                (
                    f"Five people sit in a row facing north. {' '.join(clues)} "
                    f"Who sits {ord_words[k]} from the left?"
                ),
                row[k],
                "name",
            )
        )

    # 5. Series (arithmetic or decreasing)
    for idx in range(per_type):
        if idx % 2 == 0:
            a, d = rng.randint(5, 80), rng.randint(3, 14)
            s = [a + d * i for i in range(6)]
        else:
            a, d = rng.randint(200, 500), rng.randint(3, 15)
            s = [a - d * i for i in range(6)]
        shown = ", ".join(map(str, s[:5]))
        tests.append(
            ("Series", f"What comes next in this sequence? {shown}, ?", str(s[5]), "number")
        )

    return tests


def extract_answer(text: str) -> str:
    if "ANSWER:" in text:
        return text.split("ANSWER:")[-1].strip()
    return text.strip()


def is_correct(text: str, gold: str, mode: str) -> bool:
    if "ANSWER:" not in text:
        return False
    ans = extract_answer(text)
    if mode == "number":
        found = re.findall(r"-?\d+", ans.replace(",", ""))
        return bool(found) and found[-1] == gold
    if mode == "name":
        found = re.findall(r"\b(?:%s)\b" % "|".join(NAMES), ans)
        return bool(found) and found[-1] == gold
    if mode == "day":
        found = re.findall(r"\b(?:%s)\b" % "|".join(DAYS), ans, flags=re.IGNORECASE)
        return bool(found) and found[-1].lower() == gold.lower()
    if mode == "direction":
        norm = re.sub(r"[\s_]+", "-", ans.lower())
        return gold.lower() in norm or gold.replace("-", "").lower() in ans.lower().replace(" ", "")
    if mode == "word":
        found = re.findall(r"\b[A-Z]{3}\b", ans.upper())
        return bool(found) and found[-1] == gold.upper()
    return gold.lower() in ans.lower()


def main():
    parser = argparse.ArgumentParser(
        description="Compare Base, optional Old adapter, and v2 adapter across 5 puzzle types."
    )
    parser.add_argument("--base", default="Qwen/Qwen3-1.7B")
    parser.add_argument("--v2", required=True, help="Path or HF repo ID for reasoning_v2 adapter.")
    parser.add_argument("--old", default=None, help="Optional path or HF repo ID for old adapter.")
    parser.add_argument("--per-type", type=int, default=30)
    parser.add_argument("--batch-size", type=int, default=16)
    parser.add_argument("--out", default="other_types_results.json")
    args = parser.parse_args()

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
    adapters = [("Base", None), ("v2", "v2")]
    if args.old:
        model.load_adapter(args.old, adapter_name="old")
        adapters.insert(1, ("old", "old"))
    model.eval()

    tests = make_tests(per_type=args.per_type)

    def run_eval():
        out = []
        for i in range(0, len(tests), args.batch_size):
            batch = tests[i : i + args.batch_size]
            texts = [
                tok.apply_chat_template(
                    [{"role": "system", "content": SYSTEM}, {"role": "user", "content": q}],
                    tokenize=False,
                    add_generation_prompt=True,
                    enable_thinking=False,
                )
                for _, q, _, _ in batch
            ]
            x = tok(texts, return_tensors="pt", padding=True).to(device)
            with torch.inference_mode():
                y = model.generate(**x, max_new_tokens=600, do_sample=False)
            out.extend(tok.batch_decode(y[:, x.input_ids.shape[1] :], skip_special_tokens=True))
            print(f"  {len(out)}/{len(tests)}")
        return out

    outputs = {}
    for label, adapter_name in adapters:
        print(f"Running {label}...")
        if adapter_name is None:
            with model.disable_adapter():
                outputs[label] = run_eval()
        else:
            model.set_adapter(adapter_name)
            outputs[label] = run_eval()

    summary = {}
    kinds = list(dict.fromkeys(t[0] for t in tests))
    for label, outs in outputs.items():
        summary[label] = {}
        total_ok = 0
        for kind in kinds:
            scores = [
                is_correct(o, g, m) for (k, _, g, m), o in zip(tests, outs) if k == kind
            ]
            ok = sum(scores)
            n = len(scores)
            total_ok += ok
            summary[label][kind] = {"correct": ok, "total": n, "pct": round(100 * ok / n, 1)}
            print(f"{label:5} {kind:12} {ok:2}/{n} ({100 * ok / n:5.1f}%)")
        summary[label]["Overall"] = {
            "correct": total_ok,
            "total": len(tests),
            "pct": round(100 * total_ok / len(tests), 1),
        }
        print(f"{label:5} {'Overall':12} {total_ok:2}/{len(tests)} ({100 * total_ok / len(tests):5.1f}%)")
        print()

    Path(args.out).write_text(
        json.dumps({"summary": summary, "tests": tests, "outputs": outputs}, indent=2),
        encoding="utf-8",
    )
    print(f"Saved results to {args.out}")


if __name__ == "__main__":
    main()
