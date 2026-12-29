"""TEMPORARY STAND-IN SCORER implementing Appendix A (replace with official starter-kit scorer).

Appendix A rules implemented:
  - Extract text after the LAST 'ANSWER:' up to the end of that line.
  - Ignore letter case, surrounding quotes & markdown, trailing punctuation,
    thousands separators, trailing units, and leading articles (a/an/the).
  - Canonicalize days (Tue <-> Tuesday), directions (NE <-> north-east),
    times (24-hour HH:MM), and decimals (rounded to 2 decimal places).

Computes family-averaged accuracy per split (seen, harder, unseen) and the
contest objective:
  seen^0.3 * harder^0.3 * unseen^0.4
"""

from __future__ import annotations

import argparse
import csv
import json
import re
from collections import defaultdict
from pathlib import Path

DAY_MAP = {
    "mon": "monday",
    "monday": "monday",
    "tue": "tuesday",
    "tues": "tuesday",
    "tuesday": "tuesday",
    "wed": "wednesday",
    "wednesday": "wednesday",
    "thu": "thursday",
    "thur": "thursday",
    "thurs": "thursday",
    "thursday": "thursday",
    "fri": "friday",
    "friday": "friday",
    "sat": "saturday",
    "saturday": "saturday",
    "sun": "sunday",
    "sunday": "sunday",
}

DIR_MAP = {
    "n": "north",
    "north": "north",
    "s": "south",
    "south": "south",
    "e": "east",
    "east": "east",
    "w": "west",
    "west": "west",
    "ne": "north-east",
    "northeast": "north-east",
    "north-east": "north-east",
    "nw": "north-west",
    "northwest": "north-west",
    "north-west": "north-west",
    "se": "south-east",
    "southeast": "south-east",
    "south-east": "south-east",
    "sw": "south-west",
    "southwest": "south-west",
    "south-west": "south-west",
}

UNITS_RE = re.compile(
    r"\s+(?:km|kilometers?|kilometres?|m|meters?|metres?|cm|mm|mi|miles?|degrees?|deg|hrs?|hours?|mins?|minutes?|days?|years?|rs\.?|inr|usd|units?|pencils?|notebooks?|students?)$",
    re.IGNORECASE,
)


def normalize_answer(raw: str) -> str:
    if not isinstance(raw, str):
        return ""
    s = raw.strip()
    if "ANSWER:" in s.upper():
        idx = s.upper().rfind("ANSWER:")
        s = s[idx + len("ANSWER:") :].strip()
    s = s.splitlines()[0].strip() if s else ""
    # Strip markdown & surrounding quotes
    s = re.sub(r"[`*_~]+", "", s).strip()
    s = s.strip("\"'“”‘’")
    # Strip trailing punctuation
    s = s.rstrip(" .;:!?")
    # Collapse whitespace and lowercase
    s = re.sub(r"\s+", " ", s).strip().lower()
    # Strip leading article
    s = re.sub(r"^(?:a|an|the)\s+", "", s)
    # Remove thousands separators
    s = re.sub(r"(?<=\d),(?=\d{3}\b)", "", s)
    s = s.replace(",", "")
    # Strip trailing units (e.g. "42 km")
    s = UNITS_RE.sub("", s).strip()

    # Days
    if s in DAY_MAP:
        return DAY_MAP[s]

    # Directions
    dir_key = re.sub(r"\s+", "-", s)
    if s in DIR_MAP:
        return DIR_MAP[s]
    if dir_key in DIR_MAP:
        return DIR_MAP[dir_key]

    # 24-hour HH:MM
    tm = re.match(r"^(\d{1,2}):(\d{2})$", s)
    if tm:
        return f"{int(tm.group(1)):02d}:{int(tm.group(2)):02d}"

    # Numbers / decimals rounded to 2 places
    if re.match(r"^-?\d+(?:\.\d+)?$", s):
        val = float(s)
        rounded = round(val, 2)
        if rounded == int(rounded):
            return str(int(rounded))
        return f"{rounded:.2f}".rstrip("0").rstrip(".")

    return s


def load_gold(path: Path) -> list[dict]:
    return [json.loads(l) for l in path.open("r", encoding="utf-8") if l.strip()]


def load_preds(path: Path) -> dict[str, str]:
    preds: dict[str, str] = {}
    with path.open("r", encoding="utf-8", newline="") as f:
        reader = csv.DictReader(f)
        for row in reader:
            preds[str(row["id"]).strip()] = row.get("prediction", "")
    return preds


def score(gold_rows: list[dict], preds: dict[str, str]) -> dict:
    by_bucket_family: dict[str, dict[str, list[bool]]] = defaultdict(lambda: defaultdict(list))
    for r in gold_rows:
        bucket = r.get("bucket", "seen")
        family = r.get("family", "unknown")
        pred_raw = preds.get(str(r["id"]), "")
        ok = normalize_answer(pred_raw) == normalize_answer(str(r["answer"]))
        by_bucket_family[bucket][family].append(ok)

    bucket_scores: dict[str, dict] = {}
    for bucket in ("seen", "harder", "unseen"):
        fam_map = by_bucket_family.get(bucket, {})
        fam_accs: dict[str, dict] = {}
        for fam in sorted(fam_map.keys()):
            vals = fam_map[fam]
            acc = sum(vals) / len(vals) if vals else 0.0
            fam_accs[fam] = {"correct": sum(vals), "total": len(vals), "acc": round(acc, 4)}
        mean_acc = sum(v["acc"] for v in fam_accs.values()) / len(fam_accs) if fam_accs else 0.0
        bucket_scores[bucket] = {
            "family_avg_acc": round(mean_acc, 4),
            "families": fam_accs,
        }

    s = bucket_scores["seen"]["family_avg_acc"]
    h = bucket_scores["harder"]["family_avg_acc"]
    u = bucket_scores["unseen"]["family_avg_acc"]
    objective = (s ** 0.3) * (h ** 0.3) * (u ** 0.4) if (s > 0 and h > 0 and u > 0) else 0.0

    return {
        "stand_in_scorer": True,
        "appendix_a_compliant": True,
        "buckets": bucket_scores,
        "contest_objective": round(objective, 4),
        "formula": "seen^0.3 * harder^0.3 * unseen^0.4",
    }


def main() -> None:
    p = argparse.ArgumentParser(description="Temporary stand-in contest scorer (Appendix A).")
    p.add_argument("--gold", required=True)
    p.add_argument("--preds", required=True)
    p.add_argument("--out", default=None)
    args = p.parse_args()

    result = score(load_gold(Path(args.gold)), load_preds(Path(args.preds)))
    text = json.dumps(result, indent=2)
    print(text)
    if args.out:
        Path(args.out).write_text(text, encoding="utf-8")


if __name__ == "__main__":
    main()
