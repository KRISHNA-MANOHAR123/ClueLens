"""Upload a saved ClueLens LoRA adapter folder (e.g. reasoning_v2) to Hugging Face Hub.

Example (Colab or local):
  pip install huggingface_hub
  huggingface-cli login
  python scripts/upload_to_hf.py \
      --adapter /content/drive/MyDrive/cluelens_project/reasoning_v2 \
      --repo <your-hf-username>/cluelens-qwen3-1.7b-reasoning-v2
"""

import argparse
from pathlib import Path


def main() -> None:
    parser = argparse.ArgumentParser(description="Upload LoRA adapter weights to Hugging Face Hub.")
    parser.add_argument(
        "--adapter",
        required=True,
        help="Path to the local adapter directory containing adapter_config.json and adapter_model.safetensors.",
    )
    parser.add_argument(
        "--repo",
        required=True,
        help="Target Hugging Face repo ID, e.g. username/cluelens-qwen3-1.7b-reasoning-v2",
    )
    parser.add_argument(
        "--private",
        action="store_true",
        help="Create the repo as private instead of public.",
    )
    args = parser.parse_args()

    adapter_dir = Path(args.adapter).resolve()
    if not (adapter_dir / "adapter_config.json").is_file():
        raise SystemExit(f"Missing adapter_config.json in {adapter_dir}")
    if not (adapter_dir / "adapter_model.safetensors").is_file():
        raise SystemExit(f"Missing adapter_model.safetensors in {adapter_dir}")

    from huggingface_hub import HfApi

    api = HfApi()
    api.create_repo(repo_id=args.repo, repo_type="model", private=args.private, exist_ok=True)
    api.upload_folder(
        folder_path=str(adapter_dir),
        repo_id=args.repo,
        repo_type="model",
        commit_message="Upload ClueLens reasoning_v2 LoRA adapter",
        ignore_patterns=["old/**", "*.ckpt", "train_ckpt/**"],
    )
    print(f"Uploaded {adapter_dir} -> https://huggingface.co/{args.repo}")


if __name__ == "__main__":
    main()
