import html
import os
import re
from pathlib import Path

import gradio as gr
import torch
from transformers import AutoModelForCausalLM, AutoTokenizer

BASE = "Qwen/Qwen3-1.7B"
DISALLOWED_CONTROL_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]")
HF_REPO_ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]*/[A-Za-z0-9][A-Za-z0-9._-]*$")
THINK_BLOCK_RE = re.compile(r"<think\b[^>]*>[\s\S]*?</think>", re.IGNORECASE)
STYLE_BLOCK_RE = re.compile(r"<style\b[^>]*>[\s\S]*?</style>", re.IGNORECASE)
HTML_TAG_RE = re.compile(
    r"</?(?:div|span|p|br|hr|h[1-6]|section|article|header|footer|main|aside|nav|"
    r"table|thead|tbody|tr|td|th|ul|ol|li|b|strong|i|em|u|s|code|pre|font|a|blockquote)"
    r"(?:\s+[\w-]+\s*=[^<>]*)?\s*/?>",
    re.IGNORECASE,
)

SYSTEM = (
    "Solve the exam reasoning puzzle. Reply with exactly these headings, "
    "each on its own line: FACTS:, GOAL:, MODEL:, STEPS:, CHECK:, ANSWER:"
)


def clean_plain_text(raw: str) -> str:
    """Return plain text only; keep raw text when headings are missing (never fill 'Not Specified')."""
    if not isinstance(raw, str):
        return ""
    text = raw.replace("\r\n", "\n").replace("\r", "\n")
    text = THINK_BLOCK_RE.sub("", text)
    text = STYLE_BLOCK_RE.sub("", text)
    text = re.sub(r"<br\s*/?>", "\n", text, flags=re.IGNORECASE)
    text = re.sub(
        r"</(?:div|p|li|tr|h[1-6]|section|article|blockquote)>",
        "\n",
        text,
        flags=re.IGNORECASE,
    )
    text = HTML_TAG_RE.sub("", text)
    text = html.unescape(text)
    text = DISALLOWED_CONTROL_RE.sub("", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def require_env_config():
    """Read required credentials and fine-tuned model path from environment variables."""
    finetuned = (os.getenv("FINETUNED_MODEL") or "").strip()
    user = (os.getenv("GRADIO_USER") or os.getenv("APP_USER") or "").strip()
    password = (os.getenv("GRADIO_PASS") or os.getenv("APP_PASS") or "").strip()
    user_adapter = (os.getenv("USER_ADAPTER") or "").strip() or None

    missing = []
    if not finetuned:
        missing.append("FINETUNED_MODEL")
    if not user:
        missing.append("GRADIO_USER")
    if not password:
        missing.append("GRADIO_PASS")

    if missing:
        raise SystemExit(
            f"Missing required environment variables: {', '.join(missing)}. "
            "Set FINETUNED_MODEL, GRADIO_USER, and GRADIO_PASS before launching "
            "(legacy APP_USER and APP_PASS aliases are also supported)."
        )
    return finetuned, (user, password), user_adapter


def validate_puzzle(puzzle: str) -> str:
    if not isinstance(puzzle, str):
        raise gr.Error("Puzzle must be plain text.")
    if DISALLOWED_CONTROL_RE.search(puzzle):
        raise gr.Error("Puzzle contains unsupported control characters.")
    cleaned = puzzle.strip()
    if not 1 <= len(cleaned) <= 2000:
        raise gr.Error("Puzzle must be 1 to 2000 characters.")
    return cleaned


def resolve_user_adapter(raw_adapter: str) -> str:
    """Validate USER_ADAPTER as either a safe local adapter folder or HF repo ID."""
    repo_root = Path(__file__).resolve().parent
    adapters_root = (repo_root / "adapters").resolve()
    candidate = Path(raw_adapter)
    normalized_posix = raw_adapter.replace("\\", "/")

    is_explicit_local = (
        candidate.is_absolute()
        or normalized_posix.startswith(("adapters/", "./", "../"))
        or normalized_posix in (".", "..", "adapters")
        or (repo_root / candidate).exists()
    )

    if not is_explicit_local and HF_REPO_ID_RE.match(raw_adapter) and ".." not in raw_adapter:
        return raw_adapter

    resolved = (
        candidate.resolve()
        if candidate.is_absolute()
        else (repo_root / candidate).resolve()
    )

    # Relative paths must remain inside adapters/ to prevent arbitrary path traversal
    if not candidate.is_absolute():
        try:
            resolved.relative_to(adapters_root)
        except ValueError as exc:
            raise SystemExit(
                "Relative USER_ADAPTER paths must point inside adapters/<name>/."
            ) from exc

    if not resolved.is_dir():
        raise SystemExit(f"USER_ADAPTER directory not found: {raw_adapter}")

    if not (resolved / "adapter_config.json").is_file():
        raise SystemExit(
            f"USER_ADAPTER '{raw_adapter}' is missing adapter_config.json."
        )
    return str(resolved)


def attach_lora_adapter(model, adapter_ref: str):
    """
    Attach a compact PEFT LoRA adapter on top of the model.
    This adapts model behaviour without growing the base model's parameter count.
    """
    try:
        from peft import PeftModel
    except ImportError as exc:
        raise SystemExit(
            "USER_ADAPTER is set, but 'peft' is not installed. Run: pip install peft"
        ) from exc

    validated_ref = resolve_user_adapter(adapter_ref)
    print(f"Loading optional LoRA adapter from USER_ADAPTER={validated_ref}")
    return PeftModel.from_pretrained(model, validated_ref).eval()


def build_demo(finetuned_model: str, user_adapter: str | None = None):
    device = "cuda" if torch.cuda.is_available() else "cpu"
    dtype = torch.float16 if device == "cuda" else torch.float32
    tokenizer = AutoTokenizer.from_pretrained(BASE)

    def load(name: str):
        return AutoModelForCausalLM.from_pretrained(name, torch_dtype=dtype).to(device).eval()

    base_model = load(BASE)
    if finetuned_model == BASE and not user_adapter:
        finetuned = base_model
    else:
        finetuned = load(finetuned_model)
        if user_adapter:
            finetuned = attach_lora_adapter(finetuned, user_adapter).to(device).eval()

    models = [base_model, finetuned]

    def answer(model, puzzle: str) -> str:
        text = tokenizer.apply_chat_template(
            [{"role": "system", "content": SYSTEM}, {"role": "user", "content": puzzle}],
            tokenize=False,
            add_generation_prompt=True,
            enable_thinking=False,
        )
        inputs = tokenizer(text, return_tensors="pt").to(device)
        with torch.inference_mode():
            # Greedy decoding so a changed answer comes from the changed puzzle, not chance.
            output = model.generate(
                **inputs,
                max_new_tokens=600,
                do_sample=False,
                max_time=25,
            )
        decoded = tokenizer.decode(
            output[0][inputs.input_ids.shape[1] :],
            skip_special_tokens=True,
        )
        return clean_plain_text(decoded)

    def predict(puzzle: str):
        cleaned = validate_puzzle(puzzle)
        return tuple(answer(m, cleaned) for m in models)

    return gr.Interface(
        predict,
        gr.Textbox(label="Puzzle", lines=4, max_length=2000),
        [gr.Textbox(label="Base"), gr.Textbox(label="Fine-tuned")],
        title="ClueLens Model Server",
        api_name="predict",
    )


if __name__ == "__main__":
    finetuned_repo, auth_pair, optional_adapter = require_env_config()
    demo = build_demo(finetuned_repo, optional_adapter)
    demo.queue(max_size=6).launch(
        auth=auth_pair,
        auth_message="Sign in with GRADIO_USER and GRADIO_PASS.",
        server_name=os.getenv("GRADIO_SERVER_NAME", "127.0.0.1"),
        server_port=int(os.getenv("GRADIO_SERVER_PORT", "7860")),
        share=os.getenv("GRADIO_SHARE", "").strip().lower() == "true",
    )
