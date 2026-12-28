"""Generate verified, template-split datasets for ClueLens v3.

Covers 5 exam reasoning types:
  - series (arithmetic inc/dec, geometric, increasing-diff, Fibonacci, alternating)
  - seating (5 & 6 people, left/right clues, left/right end questions)
  - direction (2-step perpendicular walk -> final direction from start)
  - scheduling (day-of-week forward/backward offset)
  - coding (Caesar letter-shift cipher)

Final test uses wording templates that NEVER appear in train or validation.
Every answer and step is computed in code and independently verified.
The run exits non-zero if any canonical puzzle key overlaps between splits.
"""

from __future__ import annotations

import argparse
import json
import random
import sys
from pathlib import Path
from typing import Callable

SYSTEM = (
    "Solve the exam reasoning puzzle. Reply with exactly these headings, "
    "each on its own line: FACTS:, GOAL:, MODEL:, STEPS:, CHECK:, ANSWER:"
)

NAMES_TRAIN = [
    "Asha", "Bala", "Chitra", "Dev", "Esha", "Farid", "Gita", "Hari",
    "Isha", "Jay", "Kavya", "Manoj", "Neha", "Omar", "Priya", "Rohan",
]
NAMES_TEST = [
    "Ravi", "Meena", "Kiran", "Latha", "Imran", "Joseph", "Nisha", "Tara",
    "Suresh", "Divya", "Arjun", "Pooja",
]
ORD = ["first", "second", "third", "fourth", "fifth", "sixth"]
DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
WORDS_TRAIN = [
    "CAT", "DOG", "PEN", "SUN", "MAP", "BOX", "CUP", "KEY", "HAT", "RED",
    "LOG", "WIN", "BUS", "FAN", "JAM", "KIT", "NET", "POT", "RUN", "TAP",
    "VAN", "BED", "CAR", "DAY", "EAR", "FIG", "GEM", "INK", "JOB", "LID",
]
WORDS_TEST = [
    "OAK", "RUG", "SKY", "TOY", "WAX", "ZIP", "ARM", "BOW", "DIG", "ELF",
    "FOG", "GUM", "ICE", "JAR", "LAW", "MUD",
]


def format_reply(facts: str, goal: str, model: str, steps: str, check: str, ans: str) -> str:
    return (
        f"FACTS: {facts}\nGOAL: {goal}\nMODEL: {model}\n"
        f"STEPS: {steps}\nCHECK: {check}\nANSWER: {ans}"
    )


def chat_row(puzzle_type: str, template_id: str, key: str, q: str, gold: str, a: str) -> dict:
    return {
        "type": puzzle_type,
        "template_id": template_id,
        "key": key,
        "question": q,
        "gold": gold,
        "messages": [
            {"role": "system", "content": SYSTEM},
            {"role": "user", "content": q},
            {"role": "assistant", "content": a},
        ],
    }


def _shift_word(word: str, k: int) -> str:
    return "".join(chr((ord(ch) - 65 + k) % 26 + 65) for ch in word)


# ---------------------------------------------------------------------------
# 1. SERIES
# ---------------------------------------------------------------------------

def gen_series(rng: random.Random, split: str) -> tuple[str, str, str, str, str]:
    sub = rng.choice(["arith_inc", "arith_dec", "geom", "inc_diff", "fib", "alternating"])
    if sub == "arith_inc":
        a, d = rng.randint(2, 180), rng.randint(2, 16)
        s = [a + d * k for k in range(6)]
        shown = ", ".join(map(str, s[:5]))
        diffs = ", ".join(f"+{d}" for _ in range(4))
        rule = f"Each term increases by {d}."
        steps = f"Differences between consecutive terms: {diffs}. Adding {d} to {s[4]} gives {s[4]} + {d} = {s[5]}."
        gold = str(s[5])
        assert all(s[i + 1] - s[i] == d for i in range(5))
    elif sub == "arith_dec":
        a, d = rng.randint(250, 900), rng.randint(3, 19)
        s = [a - d * k for k in range(6)]
        shown = ", ".join(map(str, s[:5]))
        diffs = ", ".join(f"-{d}" for _ in range(4))
        rule = f"Each term decreases by {d}."
        steps = f"Differences between consecutive terms: {diffs}. Subtracting {d} from {s[4]} gives {s[4]} - {d} = {s[5]}."
        gold = str(s[5])
        assert all(s[i] - s[i + 1] == d for i in range(5))
    elif sub == "geom":
        a, r = rng.randint(2, 20), rng.choice([2, 3, 4])
        s = [a * (r ** k) for k in range(6)]
        shown = ", ".join(map(str, s[:5]))
        rule = f"Each term is multiplied by {r}."
        steps = f"Ratios: {s[1]}/{s[0]} = {r} throughout. Multiplying {s[4]} by {r} gives {s[4]} * {r} = {s[5]}."
        gold = str(s[5])
        assert all(s[i + 1] == s[i] * r for i in range(5))
    elif sub == "inc_diff":
        a, d = rng.randint(2, 80), rng.randint(2, 12)
        s = [a + d * k * (k + 1) // 2 for k in range(6)]
        shown = ", ".join(map(str, s[:5]))
        ds = [s[i + 1] - s[i] for i in range(4)]
        next_d = d * 5
        rule = f"Differences increase by {d} each step."
        steps = (
            f"Differences: {', '.join(map(str, ds))}. "
            f"Next difference is {ds[-1]} + {d} = {next_d}. "
            f"So {s[4]} + {next_d} = {s[5]}."
        )
        gold = str(s[5])
        assert s[5] == s[4] + next_d
    elif sub == "fib":
        a, b = rng.randint(2, 30), rng.randint(3, 35)
        s = [a, b]
        while len(s) < 6:
            s.append(s[-1] + s[-2])
        shown = ", ".join(map(str, s[:5]))
        rule = "Each term is the sum of the two previous terms."
        steps = (
            f"{s[0]} + {s[1]} = {s[2]}, {s[1]} + {s[2]} = {s[3]}, "
            f"{s[2]} + {s[3]} = {s[4]}. So {s[3]} + {s[4]} = {s[5]}."
        )
        gold = str(s[5])
        assert all(s[i] == s[i - 1] + s[i - 2] for i in range(2, 6))
    else:  # alternating (two interleaved arithmetic progressions)
        a, b = rng.randint(2, 35), rng.randint(40, 95)
        d, e = rng.randint(2, 9), rng.randint(2, 9)
        s = [x for i in range(4) for x in (a + d * i, b + e * i)]
        shown = ", ".join(map(str, s[:7]))
        odd = s[0:7:2]
        even = s[1:7:2]
        rule = "Two interleaved arithmetic series (odd positions and even positions)."
        steps = (
            f"Odd positions (1,3,5,7): {', '.join(map(str, odd))} (+{d} each). "
            f"Even positions (2,4,6): {', '.join(map(str, even))} (+{e} each). "
            f"Term 8 is in the even series: {even[-1]} + {e} = {s[7]}."
        )
        gold = str(s[7])
        assert s[7] == b + 3 * e

    if split == "test_final":
        t_idx = rng.randrange(2)
        if t_idx == 0:
            q = f"Determine the missing term continuing the pattern: {shown}, ___"
            tid = f"series_test_0_{sub}"
        else:
            q = f"Given the number sequence [{shown}], state the next number."
            tid = f"series_test_1_{sub}"
    else:
        t_idx = rng.randrange(3)
        if t_idx == 0:
            q = f"Find the next number: {shown}, ?"
        elif t_idx == 1:
            q = f"What comes next in this sequence? {shown}, ?"
        else:
            q = f"Complete the series: {shown}, ?"
        tid = f"series_tv_{t_idx}_{sub}"

    key = f"series:{sub}:{','.join(map(str, s))}"
    ans = format_reply(
        f"The given terms are {shown}.",
        "Find the next term in the series.",
        rule,
        steps,
        f"The rule fits all given terms and yields {gold}.",
        gold,
    )
    return tid, key, q, gold, ans


# ---------------------------------------------------------------------------
# 2. SEATING
# ---------------------------------------------------------------------------

def gen_seating(rng: random.Random, split: str) -> tuple[str, str, str, str, str]:
    n = rng.choice([5, 6])
    names_pool = NAMES_TEST if split == "test_final" else NAMES_TRAIN
    row = rng.sample(names_pool, n)
    from_end = rng.choice(["left", "right"])
    k = rng.randrange(n)
    gold = row[k] if from_end == "left" else row[::-1][k]

    if split == "test_final":
        t_idx = rng.randrange(2)
        if t_idx == 0:
            clues = [f"{row[i]} is placed right before {row[i + 1]} (facing north)." for i in range(n - 1)]
            rng.shuffle(clues)
            q = (
                f"{n} colleagues sit on a bench facing north. {' '.join(clues)} "
                f"Counting from the {from_end} end, who is at seat {k + 1}?"
            )
            tid = f"seating_test_0_{n}_{from_end}"
        else:
            clues = [f"{row[i + 1]} occupies the seat directly to the right of {row[i]}." for i in range(n - 1)]
            rng.shuffle(clues)
            q = (
                f"{n} friends stand shoulder to shoulder facing north. {' '.join(clues)} "
                f"Which friend stands {ORD[k]} from the {from_end}?"
            )
            tid = f"seating_test_1_{n}_{from_end}"
    else:
        clue_mode = rng.choice(["right", "left"])
        if clue_mode == "right":
            clues = [f"{row[i + 1]} sits immediately to the right of {row[i]}." for i in range(n - 1)]
        else:
            clues = [f"{row[i]} is just to the left of {row[i + 1]}." for i in range(n - 1)]
        rng.shuffle(clues)
        opener = rng.choice([
            f"{n} people sit in a row facing north.",
            f"{n} friends stand in a line facing north.",
        ])
        q = f"{opener} {' '.join(clues)} Who is {ORD[k]} from the {from_end} end?"
        tid = f"seating_tv_{clue_mode}_{n}_{from_end}"

    # Verify seating answer deterministically
    check_row = row if from_end == "left" else list(reversed(row))
    assert check_row[k] == gold
    assert len(set(row)) == n

    chain = f"{row[0]} is leftmost (seat 1). " + " ".join(
        f"Next is {row[i + 1]} (seat {i + 2})." for i in range(n - 1)
    )
    end_note = (
        f"From the left, position {k + 1} is {gold}."
        if from_end == "left"
        else f"Reversed (from the right): {', '.join(reversed(row))}. Position {k + 1} from the right is {gold}."
    )
    key = f"seating:{n}:{from_end}:{k}:{'-'.join(row)}"
    ans = format_reply(
        " ".join(clues),
        f"Find who is {ORD[k]} from the {from_end} end.",
        "Chain the adjacent left/right clues from the leftmost person to the rightmost person.",
        f"{chain} {end_note}",
        f"Full row (left to right): {', '.join(row)}. All {n} names appear once and every clue holds.",
        gold,
    )
    return tid, key, q, gold, ans


# ---------------------------------------------------------------------------
# 3. DIRECTION
# ---------------------------------------------------------------------------

def _dir_delta(d: str, dist: int) -> tuple[int, int]:
    if d == "north":
        return (0, dist)
    if d == "south":
        return (0, -dist)
    if d == "east":
        return (dist, 0)
    return (-dist, 0)


def gen_direction(rng: random.Random, split: str) -> tuple[str, str, str, str, str]:
    d1 = rng.choice(["north", "south", "east", "west"])
    perp = ["east", "west"] if d1 in ("north", "south") else ["north", "south"]
    d2 = rng.choice(perp)
    dist1 = rng.randint(2, 15)
    dist2 = rng.randint(2, 15)

    dx1, dy1 = _dir_delta(d1, dist1)
    dx2, dy2 = _dir_delta(d2, dist2)
    dx, dy = dx1 + dx2, dy1 + dy2
    assert dx != 0 and dy != 0
    ns = "north" if dy > 0 else "south"
    ew = "east" if dx > 0 else "west"
    gold = f"{ns}-{ew}"

    if split == "test_final":
        t_idx = rng.randrange(2)
        if t_idx == 0:
            q = (
                f"Starting at the origin, a cyclist rides {dist1} km due {d1}, "
                f"then heads {dist2} km due {d2}. "
                "Relative to the starting point, what compass direction is the cyclist in?"
            )
            tid = "dir_test_0"
        else:
            q = (
                f"A hiker moves {dist1} km toward the {d1} and afterwards {dist2} km toward the {d2}. "
                "Which direction is the hiker from the start (format: north-east / north-west / south-east / south-west)?"
            )
            tid = "dir_test_1"
    else:
        t_idx = rng.randrange(3)
        if t_idx == 0:
            q = (
                f"A student walks {dist1} km {d1}, then turns and walks {dist2} km {d2}. "
                "In which direction is the student from the starting point (e.g. north-east)?"
            )
        elif t_idx == 1:
            q = (
                f"From home, someone travels {dist1} km {d1} and then {dist2} km {d2}. "
                "What direction are they from home?"
            )
        else:
            q = (
                f"A runner goes {dist1} km {d1}, followed by {dist2} km {d2}. "
                "In which compass direction is the runner relative to the start?"
            )
        tid = f"dir_tv_{t_idx}"

    key = f"direction:{d1}:{dist1}:{d2}:{dist2}"
    steps = (
        f"Start at (0, 0). After {dist1} km {d1}: ({dx1}, {dy1}). "
        f"After {dist2} km {d2}: ({dx}, {dy}). "
        f"Since y = {dy} ({ns}) and x = {dx} ({ew}), the final direction is {gold}."
    )
    ans = format_reply(
        f"First leg: {dist1} km {d1}. Second leg: {dist2} km {d2}.",
        "Find the final compass direction from the starting point.",
        "Track coordinates with north=+y, south=-y, east=+x, west=-x.",
        steps,
        f"Sign of y gives {ns}, sign of x gives {ew} -> {gold}.",
        gold,
    )
    return tid, key, q, gold, ans


# ---------------------------------------------------------------------------
# 4. SCHEDULING
# ---------------------------------------------------------------------------

def gen_scheduling(rng: random.Random, split: str) -> tuple[str, str, str, str, str]:
    start_idx = rng.randrange(7)
    direction = rng.choice(["later", "earlier"])
    offset = rng.randint(2, 18)
    delta = offset if direction == "later" else -offset
    end_idx = (start_idx + delta) % 7
    gold = DAYS[end_idx]
    rem = offset % 7

    if split == "test_final":
        t_idx = rng.randrange(2)
        if t_idx == 0:
            rel = "after that day" if direction == "later" else "before that day"
            q = (
                f"Suppose an exam takes place on {DAYS[start_idx]}. "
                f"Results are announced exactly {offset} days {rel}. "
                "What weekday will results be announced?"
            )
            tid = f"sched_test_0_{direction}"
        else:
            rel = "following" if direction == "later" else "preceding"
            q = (
                f"If the workshop falls on {DAYS[start_idx]}, what day of the week is "
                f"{offset} days {rel} the workshop?"
            )
            tid = f"sched_test_1_{direction}"
    else:
        t_idx = rng.randrange(2)
        if t_idx == 0:
            q = (
                f"A project review is scheduled on {DAYS[start_idx]}. "
                f"The follow-up meeting is exactly {offset} days {direction}. "
                "On which day of the week is the follow-up meeting?"
            )
        else:
            q = (
                f"An event happens on {DAYS[start_idx]}. "
                f"Another session is {offset} days {direction}. "
                "Which day of the week is the other session?"
            )
        tid = f"sched_tv_{t_idx}_{direction}"

    assert DAYS[(start_idx + (offset if direction == "later" else -offset)) % 7] == gold
    op = "+" if direction == "later" else "-"
    key = f"scheduling:{start_idx}:{direction}:{offset}"
    steps = (
        f"Index {DAYS[start_idx]} = {start_idx} (Mon=0..Sun=6). "
        f"{offset} mod 7 = {rem}. "
        f"Compute ({start_idx} {op} {rem}) mod 7 = {end_idx}, which is {gold}."
    )
    ans = format_reply(
        f"Reference day is {DAYS[start_idx]}; offset is {offset} days {direction}.",
        "Find the target day of the week.",
        "Use modulo-7 arithmetic on weekday indices (Mon=0 to Sun=6).",
        steps,
        f"Adding/subtracting multiples of 7 leaves the weekday unchanged; result is {gold}.",
        gold,
    )
    return tid, key, q, gold, ans


# ---------------------------------------------------------------------------
# 5. CODING (CAESAR LETTER SHIFT)
# ---------------------------------------------------------------------------

def gen_coding(rng: random.Random, split: str) -> tuple[str, str, str, str, str]:
    shift = rng.randint(1, 5)
    pool = WORDS_TEST if split == "test_final" else WORDS_TRAIN
    w1, w2 = rng.sample(pool, 2)
    c1 = _shift_word(w1, shift)
    gold = _shift_word(w2, shift)

    # Independent verification: every letter shifts identically
    assert all((ord(b) - ord(a)) % 26 == shift for a, b in zip(w1, c1))
    assert all((ord(b) - ord(a)) % 26 == shift for a, b in zip(w2, gold))

    if split == "test_final":
        t_idx = rng.randrange(2)
        if t_idx == 0:
            q = f"A cipher converts {w1} into {c1}. Using the same cipher, encode {w2}."
            tid = "coding_test_0"
        else:
            q = f"Under a fixed letter-shift rule, {w1} becomes {c1}. What does {w2} become?"
            tid = "coding_test_1"
    else:
        t_idx = rng.randrange(2)
        if t_idx == 0:
            q = f"In a certain code, {w1} is written as {c1}. How is {w2} written in that code?"
        else:
            q = f"If {w1} is coded as {c1}, what is the code for {w2}?"
        tid = f"coding_tv_{t_idx}"

    pairs1 = ", ".join(f"{a}->{b} (+{shift})" for a, b in zip(w1, c1))
    pairs2 = ", ".join(f"{a}->{b}" for a, b in zip(w2, gold))
    key = f"coding:{shift}:{w1}:{w2}"
    steps = (
        f"Compare example letters: {pairs1}. "
        f"Apply +{shift} to each letter of {w2}: {pairs2}. "
        f"Result: {gold}."
    )
    ans = format_reply(
        f"{w1} is coded as {c1}. Target word: {w2}.",
        f"Find the encoded form of {w2}.",
        f"Each letter shifts forward by {shift} in the alphabet (wrapping Z to A).",
        steps,
        f"Every letter in {w2} shifted by +{shift} gives {gold}.",
        gold,
    )
    return tid, key, q, gold, ans


GENERATORS: list[tuple[str, Callable[[random.Random, str], tuple[str, str, str, str, str]]]] = [
    ("Series", gen_series),
    ("Seating", gen_seating),
    ("Direction", gen_direction),
    ("Scheduling", gen_scheduling),
    ("Coding", gen_coding),
]


def build_split(
    split: str,
    per_type: int,
    seed: int,
    globally_used: set[str],
) -> list[dict]:
    rng = random.Random(seed)
    rows: list[dict] = []
    for ptype, fn in GENERATORS:
        count = 0
        attempts = 0
        while count < per_type:
            attempts += 1
            if attempts > per_type * 50:
                raise RuntimeError(f"Could not generate {per_type} unique {ptype} items for {split}")
            tid, key, q, gold, ans = fn(rng, split)
            if key in globally_used:
                continue
            globally_used.add(key)
            rows.append(chat_row(ptype, tid, key, q, gold, ans))
            count += 1
    rng.shuffle(rows)
    return rows


def verify_no_leakage(train: list[dict], val: list[dict], test_final: list[dict]) -> None:
    k_tr = {r["key"] for r in train}
    k_va = {r["key"] for r in val}
    k_te = {r["key"] for r in test_final}

    if (k_tr & k_va) or (k_tr & k_te) or (k_va & k_te):
        raise SystemExit(
            f"DATA LEAKAGE DETECTED: "
            f"train&val={len(k_tr & k_va)}, train&test={len(k_tr & k_te)}, val&test={len(k_va & k_te)}"
        )

    t_tv = {r["template_id"] for r in train + val}
    t_te = {r["template_id"] for r in test_final}
    if t_tv & t_te:
        raise SystemExit(f"TEMPLATE LEAKAGE DETECTED: {sorted(t_tv & t_te)}")


def write_jsonl(path: Path, rows: list[dict]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8") as f:
        for r in rows:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")


def main() -> None:
    parser = argparse.ArgumentParser(description="Generate ClueLens v3 datasets with strict splits.")
    parser.add_argument("--out-dir", default="data")
    parser.add_argument("--train-per-type", type=int, default=400)
    parser.add_argument("--val-per-type", type=int, default=40)
    parser.add_argument("--test-per-type", type=int, default=40)
    parser.add_argument("--seed", type=int, default=2026)
    args = parser.parse_args()

    out_dir = Path(args.out_dir)
    used: set[str] = set()

    train = build_split("train", args.train_per_type, args.seed, used)
    val = build_split("val", args.val_per_type, args.seed + 1, used)
    test_final = build_split("test_final", args.test_per_type, args.seed + 2, used)

    verify_no_leakage(train, val, test_final)

    write_jsonl(out_dir / "train.jsonl", train)
    write_jsonl(out_dir / "val.jsonl", val)
    write_jsonl(out_dir / "test_final.jsonl", test_final)

    print(
        f"Generated splits in {out_dir}: "
        f"train={len(train)}, val={len(val)}, test_final={len(test_final)}"
    )
    print("Leakage check PASSED (0 overlapping puzzle keys, 0 overlapping test templates).")


if __name__ == "__main__":
    main()
