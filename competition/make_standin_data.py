"""Generate SMALL STAND-IN train.jsonl and dev.jsonl for the 8 official families.

CLEARLY LABELED STAND-IN DATA — replace with official starter kit when released.

Official 8 families:
  1. seating
  2. blood_relations
  3. scheduling
  4. direction_sense
  5. coding_decoding
  6. series
  7. clocks_and_calendars
  8. arithmetic

Unseen holdout (never in standin_train.jsonl):
  - boolean_logic
  - modulo_remainder
"""

from __future__ import annotations

import argparse
import hashlib
import json
import random
from pathlib import Path

NAMES = ["Asha", "Bala", "Chitra", "Dev", "Esha", "Farid", "Gita", "Hari", "Isha", "Jay"]
DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
WORDS = ["CAT", "DOG", "PEN", "SUN", "MAP", "BOX", "KEY", "HAT", "RED", "LOG", "WIN", "BUS", "FAN", "JAM", "KIT"]

FAMILIES = [
    "seating",
    "blood_relations",
    "scheduling",
    "direction_sense",
    "coding_decoding",
    "series",
    "clocks_and_calendars",
    "arithmetic",
]
UNSEEN_FAMILIES = ["boolean_logic", "modulo_remainder"]


def _shift(word: str, k: int) -> str:
    return "".join(chr((ord(c) - 65 + k) % 26 + 65) for c in word)


def make_family(family: str, rng: random.Random, hard: bool) -> tuple[str, str]:
    if family == "seating":
        n = 6 if hard else 5
        row = rng.sample(NAMES, n)
        clues = [f"{row[i]} is immediately to the left of {row[i + 1]}." for i in range(n - 1)]
        rng.shuffle(clues)
        k = rng.randrange(n)
        from_end = "right" if hard else "left"
        ans = row[::-1][k] if from_end == "right" else row[k]
        return (
            f"{n} friends sit in a row facing north. {' '.join(clues)} "
            f"Who sits at position {k + 1} from the {from_end} end? Answer with just the name.",
            ans,
        )

    if family == "blood_relations":
        a, b, c, d = rng.sample(NAMES, 4)
        if not hard:
            rel = rng.choice([
                (f"{a} is the father of {b}. {b} is the brother of {c}. How is {a} related to {c}?", "father"),
                (f"{a} is the mother of {b}. {b} is the sister of {c}. How is {a} related to {c}?", "mother"),
                (f"{a} is the brother of {b}. {b} is the father of {c}. How is {a} related to {c}?", "uncle"),
                (f"{a} is the sister of {b}. {b} is the mother of {c}. How is {a} related to {c}?", "aunt"),
                (f"{a} is the father of {b}. {b} is the father of {c}. How is {a} related to {c}?", "grandfather"),
                (f"{a} is the mother of {b}. {b} is the mother of {c}. How is {a} related to {c}?", "grandmother"),
            ])
            return rel[0] + " Answer with one word.", rel[1]
        rel = rng.choice([
            (f"{a} is the father of {b}. {b} is the mother of {c}. {c} is the sister of {d}. How is {a} related to {d}?", "grandfather"),
            (f"{a} is the mother of {b}. {b} is the father of {c}. {c} is the brother of {d}. How is {a} related to {d}?", "grandmother"),
            (f"{a} is the brother of {b}. {b} is the mother of {c}. {c} is the brother of {d}. How is {a} related to {d}?", "uncle"),
            (f"{a} is the sister of {b}. {b} is the father of {c}. {c} is the sister of {d}. How is {a} related to {d}?", "aunt"),
            (f"{a} is the father of {b}. {b} is the brother of {c}. {c} is the mother of {d}. How is {a} related to {d}?", "grandfather"),
            (f"{a} is the mother of {b}. {b} is the sister of {c}. {c} is the father of {d}. How is {a} related to {d}?", "grandmother"),
        ])
        return rel[0] + " Answer with one word.", rel[1]

    if family == "scheduling":
        start = rng.randrange(7)
        off = rng.randint(15, 60) if hard else rng.randint(2, 14)
        direction = "earlier" if hard else "later"
        ans = DAYS[(start + (-off if direction == "earlier" else off)) % 7]
        return f"Today is {DAYS[start]}. What day of the week is {off} days {direction}? Answer with the day only.", ans

    if family == "direction_sense":
        d1 = rng.choice(["north", "south"])
        d2 = rng.choice(["east", "west"])
        a, b = rng.randint(2, 15), rng.randint(2, 15)
        if not hard:
            return (
                f"A person walks {a} km {d1}, then {b} km {d2}. "
                "In which direction are they from the starting point? Answer with the direction only (e.g. North-East).",
                f"{d1}-{d2}",
            )
        opp1 = "south" if d1 == "north" else "north"
        c = rng.randint(1, a - 1)
        return (
            f"A person walks {a} km {d1}, then {b} km {d2}, then {c} km {opp1}. "
            "In which direction are they from the starting point? Answer with the direction only (e.g. North-East).",
            f"{d1}-{d2}",
        )

    if family == "coding_decoding":
        shift = rng.randint(4, 9) if hard else rng.randint(1, 3)
        w1, w2 = rng.sample(WORDS, 2)
        return (
            f"In a certain code, {w1} is written as {_shift(w1, shift)}. How is {w2} written? Answer with the word only.",
            _shift(w2, shift),
        )

    if family == "series":
        if not hard:
            a, d = rng.randint(2, 50), rng.randint(2, 12)
            s = [a + d * i for i in range(6)]
            return f"Find the next number: {', '.join(map(str, s[:5]))}, ? Answer with just the number.", str(s[5])
        a, b, d, e = rng.randint(2, 25), rng.randint(30, 80), rng.randint(2, 8), rng.randint(2, 8)
        s = [x for i in range(4) for x in (a + d * i, b + e * i)]
        return f"What comes next in this alternating series? {', '.join(map(str, s[:7]))}, ? Answer with just the number.", str(s[7])

    if family == "clocks_and_calendars":
        h = rng.randint(1, 12)
        m = rng.choice([0, 10, 20, 30, 40, 50] if not hard else [5, 15, 25, 35, 45, 55])
        ang = abs((30 * h + 0.5 * m) - 6 * m)
        ans = min(ang, 360 - ang)
        ans_str = str(int(ans)) if ans == int(ans) else f"{ans:.2f}".rstrip("0").rstrip(".")
        return (
            f"What is the smaller angle in degrees between the hour and minute hands of a clock at {h}:{m:02d}? Answer with just the number.",
            ans_str,
        )

    if family == "arithmetic":
        if not hard:
            x, y = rng.randint(3, 12), rng.randint(5, 25)
            return f"A box has {x} packs of {y} pencils each. How many pencils in total? Answer with just the number.", str(x * y)
        x, y, z = rng.randint(4, 15), rng.randint(6, 20), rng.randint(5, 30)
        return (
            f"A store gets {x} crates of {y} notebooks each and sells {z} notebooks. How many remain? Answer with just the number.",
            str(x * y - z),
        )

    raise ValueError(f"Unknown family: {family}")


def make_unseen(family: str, rng: random.Random) -> tuple[str, str]:
    if family == "boolean_logic":
        a, b, c = rng.choice([True, False]), rng.choice([True, False]), rng.choice([True, False])
        val = (a or b) and (not c)
        return (
            f"Let A = {a}, B = {b}, and C = {c}. Evaluate ((A OR B) AND (NOT C)). Answer with True or False.",
            str(val),
        )
    if family == "modulo_remainder":
        m = rng.randint(5, 13)
        a = rng.randint(40, 250)
        b = rng.randint(20, 150)
        return (
            f"What is the remainder when ({a} * {b}) is divided by {m}? Answer with just the number.",
            str((a * b) % m),
        )
    raise ValueError(f"Unknown unseen family: {family}")


def write_jsonl(path: Path, rows: list[dict]) -> str:
    path.parent.mkdir(parents=True, exist_ok=True)
    content = "".join(json.dumps(r, ensure_ascii=False) + "\n" for r in rows)
    path.write_text(content, encoding="utf-8")
    return hashlib.sha256(content.encode("utf-8")).hexdigest()


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--out-dir", default="competition/data")
    p.add_argument("--train-per-family", type=int, default=20)
    p.add_argument("--dev-per-family", type=int, default=8)
    p.add_argument("--seed", type=int, default=2026)
    args = p.parse_args()

    rng = random.Random(args.seed)
    used: set[str] = set()
    train_rows: list[dict] = []
    dev_rows: list[dict] = []

    def add_unique(target: list[dict], bucket: str, family: str, fn, count: int, prefix: str):
        got = 0
        tries = 0
        while got < count:
            tries += 1
            if tries > count * 200:
                break
            q, a = fn()
            if q in used:
                continue
            used.add(q)
            target.append(
                {
                    "id": f"{prefix}_{family}_{got:03d}",
                    "bucket": bucket,
                    "family": family,
                    "puzzle": q,
                    "answer": a,
                    "stand_in": True,
                }
            )
            got += 1

    for fam in FAMILIES:
        add_unique(train_rows, "seen", fam, lambda f=fam: make_family(f, rng, hard=False), args.train_per_family, "tr")
        add_unique(dev_rows, "seen", fam, lambda f=fam: make_family(f, rng, hard=False), args.dev_per_family, "dv_seen")
        add_unique(dev_rows, "harder", fam, lambda f=fam: make_family(f, rng, hard=True), args.dev_per_family, "dv_hard")

    for ufam in UNSEEN_FAMILIES:
        add_unique(dev_rows, "unseen", ufam, lambda f=ufam: make_unseen(f, rng), args.dev_per_family, "dv_unseen")

    assert not ({r["puzzle"] for r in train_rows} & {r["puzzle"] for r in dev_rows}), "Overlap!"
    out = Path(args.out_dir)
    h_tr = write_jsonl(out / "standin_train.jsonl", train_rows)
    h_dv = write_jsonl(out / "standin_dev.jsonl", dev_rows)
    print(f"STAND-IN train={len(train_rows)} (sha256={h_tr[:16]}...)")
    print(f"STAND-IN dev={len(dev_rows)} (sha256={h_dv[:16]}...) [8 seen + 8 harder + 2 unseen]")
    print("Overlap check PASSED.")


if __name__ == "__main__":
    main()
