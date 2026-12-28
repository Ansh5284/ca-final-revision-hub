# Free-Tier AI Proxy for GitHub Pages (Cloudflare Workers — $0, No Credit Card)

GitHub Pages only serves static files, so it cannot run the Node/Express server or hold your `GEMINI_API_KEY`. Deploying `worker.js` to **Cloudflare Workers Free Tier** takes ~5 minutes in your browser, requires **no credit card**, allows **100,000 requests/day**, and supports PDF uploads up to 7.5 MB.

---

## Step 1: Get a Free Gemini API Key
1. Go to [Google AI Studio API Keys](https://aistudio.google.com/apikey).
2. Click **Create API key** on a free-tier project and copy the key.

## Step 2: Deploy `worker.js` on Cloudflare Workers
1. Sign up or log in at [dash.cloudflare.com](https://dash.cloudflare.com) (free plan — no card needed).
2. In the left sidebar, open **Compute (Workers) → Workers & Pages**.
3. Click **Create** → **Start with Hello World!** → name it something like `ca-final-ai-proxy` → click **Deploy**.
4. Click **Edit code**, delete the sample code, paste the full contents of `cloudflare-worker/worker.js`, and click **Deploy** (top right).
5. Copy your live Worker URL (it looks like `https://ca-final-ai-proxy.<your-subdomain>.workers.dev`).

## Step 3: Add Your Encrypted Gemini API Key Secret in Cloudflare
1. In your Worker page, open **Settings → Variables and Secrets**.
2. Click **Add** and create one **Secret** entry (type = **Secret**, not Plain text):
   - **`GEMINI_API_KEY`** → paste the free Gemini API key from Step 1.
   *(Firebase student sign-in tokens are verified cryptographically against Google's public Firebase keys for project `boxwood-victor-466510-f0`, so Browser API Key website restrictions will never block verification.)*
3. *(Optional)* If you use a custom domain instead of `*.github.io`, add a plain-text variable **`ALLOWED_ORIGIN`** set to `https://your-custom-domain.com`.
4. *(Optional)* The worker uses `gemini-helium` as the primary model and automatically falls back to `gemini-3.5-flash-lite` on free-tier rate limits (`429 RESOURCE_EXHAUSTED`). You can override either via plain-text variables **`GEMINI_MODEL`** and **`GEMINI_FALLBACK_MODEL`**.
5. Click **Deploy** / **Save**.
6. Quick check: open `https://<your-worker-url>/api/health` in your browser — you should see `{"ok":true,"service":"ca-final-descriptive-proxy"}`.

## Step 4: Connect GitHub Pages to Your Worker
1. Open your GitHub repository → **Settings → Secrets and variables → Actions**.
2. Click **New repository secret**:
   - Name: `VITE_API_BASE_URL`
   - Value: `https://ca-final-ai-proxy.<your-subdomain>.workers.dev` *(no trailing slash)*
3. Go to the **Actions** tab → select **Deploy CA Final Revision Vault to GitHub Pages** → click **Run workflow** (or push a commit to `main`).

Once deployed, both single-question (`/api/descriptive/analyze`) and multi-question batch (`/api/descriptive/analyze-batch`, up to 10 questions / 14 MB combined PDF in 1 request) evaluations work on GitHub Pages with automatic Flash-Lite fallback.
