# OBRA Messenger Auto-Reply Bot

Free, single-file Facebook Messenger bot for the OBRA Office Furniture Page inbox.
Auto-replies using AI, grounded only in the knowledge base you edit in `server.js` —
it won't invent prices or stock.

## 1. What you need (all free)

- A Meta Developer account: https://developers.facebook.com
- Your OBRA Facebook Page (Page ID: `291919391185010`)
- A free Gemini API key: https://aistudio.google.com/apikey
- A place to host the bot 24/7 — free tier works fine:
  - Render.com (recommended, easiest free tier for a Node server)
  - Railway.app
  - Or run locally with `ngrok` for testing

> **Not for Vercel.** This bot runs as a persistent Express server
> (`app.listen()`), not a Vercel serverless function, so it won't work if
> deployed there — use Render/Railway/etc. above instead. If this GitHub repo
> is connected to a Vercel project (Vercel → Project → Settings → Git →
> Disconnect), you can unplug that integration so pushes stop triggering
> deployments that don't actually serve the bot.

## 2. Create the Meta App

1. Go to https://developers.facebook.com/apps → **Create App** → type: *Business*.
2. In the app dashboard, **Add Product** → **Messenger** → Set Up.
3. Under **Access Tokens**, generate a Page Access Token for your OBRA Page.
   Copy it into `.env` as `PAGE_ACCESS_TOKEN`.

## 3. Deploy the bot

**Option A — Render.com (free, recommended)**

This repo includes a `render.yaml` Blueprint, so Render can configure
everything (build command, start command, health check) automatically:

1. Push this repo to GitHub (already done if you're reading this on GitHub).
2. On Render: **New** → **Blueprint** → connect this repo → Render detects
   `render.yaml` and proposes the `obra-messenger-bot` web service.
3. On the "Environment Variables" step, fill in the three required secrets
   (they're intentionally left blank in the blueprint, never committed):
   - `VERIFY_TOKEN` — any string you make up (must match the Meta webhook setup)
   - `PAGE_ACCESS_TOKEN` — from Meta App → Messenger → Access Tokens
   - `GEMINI_API_KEY` — from https://aistudio.google.com/apikey
4. Click **Apply**/**Deploy**. Render gives you a URL like
   `https://obra-messenger-bot.onrender.com`.

Don't have `render.yaml` picked up, or prefer manual setup? Use **New → Web
Service** instead, connect the repo, and set Build command `npm install` /
Start command `npm start` / Health Check Path `/`, then add the same three
environment variables by hand.

**Option B — test locally first**
```bash
npm install
cp .env.example .env   # then fill in your real values
npm start
```
In another terminal: `npx ngrok http 3000` — copy the `https://...ngrok...` URL it gives you.

## 4. Connect the webhook

1. In Meta App → Messenger → **Webhooks** → Add Callback URL:
   - Callback URL: `https://YOUR-DEPLOYED-URL/webhook`
   - Verify Token: same string you set as `VERIFY_TOKEN` in `.env`
2. Subscribe to field: `messages` (and `messaging_postbacks` if you want).
3. Under **Webhooks**, select your OBRA Page and click **Subscribe**.

## 5. Test it

Message your OBRA Page from a personal Facebook account. You should get:
1. A one-time greeting from Anna.
2. An AI-generated reply based on your `KNOWLEDGE_BASE`.

## 6. Editing the bot

Everything you'll want to change lives at the top of `server.js` in the `CONFIG` object:

| Setting | What it does |
|---|---|
| `AUTO_SEND` | `false` = safe testing mode, bot only logs replies instead of sending |
| `KNOWLEDGE_BASE` | Paste your real product/pricing/policy info here |
| `HANDOFF_KEYWORDS` | Words that trigger "connect to a human" instead of AI |
| `GREETING` | First message a new customer sees |
| `FOLLOW_UP_ENABLED` / `FOLLOW_UP_DELAY_MINUTES` / `FOLLOW_UP_MESSAGE` | Auto nudge if a customer goes quiet after the bot replies |
| `STOP_ON_HUMAN_TAKEOVER` | If an OBRA agent replies manually in the inbox, the bot pauses itself for that customer so it never talks over a real person |
| `RESUME_COMMAND` / `PAUSE_COMMAND` | Type these directly in a Messenger thread (as the Page) to manually turn the bot back on/off for that one conversation |

## This is the free equivalent of paid tools like Botcake AI

Same core idea as those "AI Chatbot for FB/Messenger" tutorials (connect Page →
create an agent → write instructions → automation settings → go live) — except:
- No per-message billing, no wallet top-ups — Gemini's free tier handles the AI.
- No "AI priority" toggle needed — this bot *is* the only thing replying, so it's
  always priority. Just make sure **Page Settings → Advanced Messaging** is ON,
  same troubleshooting step those tutorials mention.
- "Human takeover" and "auto follow-up" — the two most useful automation
  settings those tools charge for — are built in above.

## Honest limitation to know about

State (who's paused, pending follow-ups) is kept in memory, not a database.
On Render's free tier the server can sleep after ~15 min idle and loses that
state on restart — fine for a first working version, but if you want it to
survive restarts reliably (recommended once this is handling real customers),
say the word and I'll add a small free database (Supabase, which you already
use) to persist it.

## Notes

- Keep `AUTO_SEND: false` for your first day live so you can watch the console
  logs and confirm replies sound right before it starts sending automatically.
- Facebook Page Access Tokens don't expire, but re-generate one if you ever
  see 401 errors in the logs.
- This uses Gemini's free tier — generous limits, no credit card required, but
  if you outgrow it later you can swap the `GEMINI_*` config for OpenAI/Claude.
