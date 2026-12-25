# Deploying ClueLens

ClueLens runs as a single Node 22 container serving both the built React SPA (`dist/`) and the hardened Express API proxy (`/api/*`). The Python Qwen3-1.7B Gradio server (`app.py`) runs separately on a GPU host (for example Hugging Face Spaces or Google Colab) and is connected via the server-side `GRADIO_URL`, `GRADIO_USER`, and `GRADIO_PASS` environment variables.

## Security & CSP notes

- **Strict production CSP**: When `NODE_ENV=production`, Helmet enforces `script-src 'self'` and `style-src 'self' https://fonts.googleapis.com` with **no** `'unsafe-inline'` and **no** `'unsafe-eval'`.
- **Never commit `.env`**: Configure secrets only in your hosting provider's dashboard or CLI secrets store.
- **Behind a reverse proxy**: Set `TRUST_PROXY=1` on Render or Fly.io so per-IP rate limiting (`10 req/min`) and HTTPS redirect checks read `X-Forwarded-For` and `X-Forwarded-Proto` accurately.

## Required & optional environment variables

| Variable | Required | Notes |
| --- | --- | --- |
| `NODE_ENV` | Yes | Set to `production` (already set in `Dockerfile`). |
| `PORT` | Optional | Defaults to `3000`; Render and Fly.io inject this automatically. |
| `TRUST_PROXY` | Yes (hosted) | Set to `1` behind Render / Fly.io load balancers. |
| `GRADIO_URL` | Optional | Public HTTPS URL of your running Gradio `app.py` server (legacy alias: `MODEL_URL`). Leave unset to run Sample Mode only. |
| `GRADIO_USER` / `GRADIO_PASS` | Required if `GRADIO_URL` is set | Gradio login credentials for your `app.py` server (legacy aliases: `APP_USER` / `APP_PASS`). |
| `HF_TOKEN` | Optional | Hugging Face token (`hf_...`) if your Gradio Space is private. |

---

## Option A: Deploy on Render

1. Push this repository to GitHub (confirm `.env` is untracked).
2. In Render, click **New → Web Service** and connect the repository.
3. Choose **Runtime: Docker** (Render detects `Dockerfile` automatically).
4. Set **Health Check Path** to `/api/health`.
5. Under **Environment**, add `TRUST_PROXY=1` and (for Live Mode) `GRADIO_URL`, `GRADIO_USER`, `GRADIO_PASS` (and optional `HF_TOKEN`).
6. Click **Create Web Service**. Render builds the multi-stage image and serves HTTPS traffic on port `3000`.

---

## Option B: Deploy on Fly.io

1. Install `flyctl` and sign in:
   ```bash
   fly auth login
   ```
2. Initialise the app without deploying yet:
   ```bash
   fly launch --no-deploy --dockerfile Dockerfile --internal-port 3000
   ```
3. Set server-side secrets (never check them into `fly.toml`):
   ```bash
   fly secrets set TRUST_PROXY=1 GRADIO_URL="https://your-space-or-gradio-url"
   fly secrets set GRADIO_USER="your-user" GRADIO_PASS="your-pass"
   # Optional if your Hugging Face Space is private:
   fly secrets set HF_TOKEN="hf_your_token"
   ```
4. Deploy and verify:
   ```bash
   fly deploy
   curl -i https://<your-app>.fly.dev/api/health
   ```

## Local Docker verification

```bash
docker build -t cluelens .
docker run --rm -p 3000:3000 -e TRUST_PROXY=0 cluelens
curl -i http://localhost:3000/api/health
```
