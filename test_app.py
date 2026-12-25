"""Lightweight syntax and env-validation checks for app.py without loading model weights."""
import ast
import pathlib

source = pathlib.Path("app.py").read_text(encoding="utf-8")
tree = ast.parse(source, filename="app.py")

func_names = {
    node.name for node in ast.walk(tree) if isinstance(node, ast.FunctionDef)
}
assert "require_env_config" in func_names, "Missing require_env_config"
assert "validate_puzzle" in func_names, "Missing validate_puzzle"
assert "build_demo" in func_names, "Missing build_demo"
assert 'api_name="predict"' in source, "Missing Gradio api_name='predict'"
assert "auth=auth_pair" in source, "Missing auth=auth_pair in launch()"
assert "GRADIO_USER" in source and "GRADIO_PASS" in source, "Missing GRADIO_USER/GRADIO_PASS"
assert "APP_USER" in source and "APP_PASS" in source, "Missing legacy APP_USER/APP_PASS fallback"
assert "is_explicit_local" in source, "resolve_user_adapter should check local adapters/ paths before HF_REPO_ID_RE"
assert "Sign in with GRADIO_USER and GRADIO_PASS." in source, "auth_message should reference GRADIO_USER and GRADIO_PASS"

# Execute resolve_user_adapter and clean_plain_text in an isolated namespace (no torch/gradio needed)
import html
import re
from pathlib import Path

ns = {"Path": Path, "re": re, "html": html, "__file__": str(Path("app.py").resolve())}
keep_assigns = {
    "DISALLOWED_CONTROL_RE",
    "HF_REPO_ID_RE",
    "THINK_BLOCK_RE",
    "STYLE_BLOCK_RE",
    "HTML_TAG_RE",
    "SYSTEM",
}
keep_funcs = {"resolve_user_adapter", "clean_plain_text"}
for node in tree.body:
    if isinstance(node, ast.Assign):
        for target in node.targets:
            if isinstance(target, ast.Name) and target.id in keep_assigns:
                exec(compile(ast.Module(body=[node], type_ignores=[]), "app.py", "exec"), ns)
    elif isinstance(node, ast.FunctionDef) and node.name in keep_funcs:
        exec(compile(ast.Module(body=[node], type_ignores=[]), "app.py", "exec"), ns)

assert ns["SYSTEM"] == (
    "Solve the exam reasoning puzzle. Reply with exactly these headings, "
    "each on its own line: FACTS:, GOAL:, MODEL:, STEPS:, CHECK:, ANSWER:"
), "SYSTEM prompt must remain unchanged"

resolve_user_adapter = ns["resolve_user_adapter"]
assert resolve_user_adapter("myorg/qwen3-reasoning-lora") == "myorg/qwen3-reasoning-lora"

for bad_local in ("adapters/does-not-exist", "../etc/passwd"):
    try:
        resolve_user_adapter(bad_local)
    except SystemExit:
        pass
    else:
        raise AssertionError(f"Expected SystemExit for invalid local adapter: {bad_local}")

clean_plain_text = ns["clean_plain_text"]
assert clean_plain_text("Just a raw answer: 42 because A < B.") == "Just a raw answer: 42 because A < B."
assert "Not Specified" not in clean_plain_text("Raw unstructured output 42")
cleaned_html = clean_plain_text(
    '<style>.x{color:red}</style><div style="color:blue"><b>ANSWER:</b> 42 &amp; A &lt; B</div>'
)
assert cleaned_html == "ANSWER: 42 & A < B", f"Unexpected cleaned_html: {cleaned_html!r}"
assert clean_plain_text("<think>internal</think>FACTS: x\nANSWER: 7") == "FACTS: x\nANSWER: 7"

print("app.py static, plain-text, and adapter checks OK")
