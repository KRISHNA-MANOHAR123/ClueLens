"""Unit tests for competition/scorer.py (Appendix A normalization)."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from scorer import normalize_answer, score  # noqa: E402


def test_appendix_a_normalization():
    assert normalize_answer("ANSWER: **Tuesday.**") == "tuesday"
    assert normalize_answer("Tue") == "tuesday"
    assert normalize_answer("ANSWER: 'NE'") == "north-east"
    assert normalize_answer("North-East") == "north-east"
    assert normalize_answer("ANSWER: the 1,200 km.") == "1200"
    assert normalize_answer("ANSWER: `42 km`") == "42"
    assert normalize_answer("ANSWER: 9:05") == "09:05"
    assert normalize_answer("ANSWER: 3.14159") == "3.14"
    # Uses the LAST ANSWER: line
    assert normalize_answer("ANSWER: wrong\nWait check again.\nANSWER: Leela.") == "leela"


def test_objective_formula():
    gold = [
        {"id": "1", "bucket": "seen", "family": "a", "answer": "10"},
        {"id": "2", "bucket": "harder", "family": "a", "answer": "20"},
        {"id": "3", "bucket": "unseen", "family": "b", "answer": "30"},
    ]
    preds = {"1": "10", "2": "20", "3": "30"}
    res = score(gold, preds)
    assert res["contest_objective"] == 1.0

    preds_partial = {"1": "10", "2": "wrong", "3": "30"}
    res2 = score(gold, preds_partial)
    assert res2["contest_objective"] == 0.0


if __name__ == "__main__":
    test_appendix_a_normalization()
    test_objective_formula()
    print("competition/tests/test_scorer.py PASSED")
