# Paste into ONE Colab cell. It never retrains, so your saved adapter is safe.
from google.colab import drive
drive.mount('/content/drive')

import os, glob, shutil, getpass
os.chdir('/content')
zips = glob.glob('/content/cluelens-fixed*.zip') + glob.glob('/content/drive/MyDrive/**/cluelens-fixed*.zip', recursive=True)
assert zips, "Upload cluelens-fixed.zip first"
newest = max(zips, key=os.path.getmtime)
!unzip -oq "{newest}" -d /content/project
found = glob.glob('/content/project/**/scripts/evaluate.py', recursive=True)
assert found, "Zip has no scripts/evaluate.py"
os.chdir(os.path.dirname(os.path.dirname(found[0])))
shutil.copytree('/content/drive/MyDrive/cluelens_project/reasoning', 'adapters/reasoning', dirs_exist_ok=True)

!pip install -q transformers==4.51.3 peft==0.15.2 accelerate==1.6.0 gradio==5.23.3
!python scripts/make_puzzles.py
!python scripts/evaluate.py --adapter adapters/reasoning
!cp results.json /content/drive/MyDrive/cluelens_project/

os.environ.update(FINETUNED_MODEL="Qwen/Qwen3-1.7B", USER_ADAPTER="adapters/reasoning",
                  APP_USER="team", APP_PASS=getpass.getpass("Password for user 'team': "), GRADIO_SHARE="true")
!python app.py
