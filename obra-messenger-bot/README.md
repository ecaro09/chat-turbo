# OBRA Messenger + Comment Automation Bot

Free, self-hosted Facebook Page automation for **OBRA Office Furniture** — the
ready-to-deploy implementation of the design in
[`../docs/facebook-messenger-automation-system.md`](../docs/facebook-messenger-automation-system.md).

**What's included:**
- ✅ Messenger inbox auto-reply, within Meta's 24-hour messaging window
- ✅ Comment-to-inbox automation: like the comment, post a public reply, and
  send a private AI-generated offer to the commenter's inbox
- ✅ AI replies (free Gemini tier) grounded only in your knowledge base —
  never invents prices or stock
- ✅ Lead qualification + capture to Google Sheets
- ✅ Human takeover detection, manual pause/resume, and auto follow-up —
  the automation-settings Botcake charges extra for

## 1. What you need (all free)

- A Meta Developer account: https://developers.facebook.com
- Your OBRA Facebook Page (Page ID: `291919391185010`)
- A free Gemini API key: https://aistudio.google.com/apikey
- A Google account (for the Sheets lead capture — Apps Script, no billing needed)
- A place to host the bot 24/7:
  - **Render.com** (recommended — easiest free tier for a Node server)
  - Railway.app
  - Or run locally with `ngrok` for testing

## 2. Create the Meta App

1. Go to https://developers.facebook.com/apps → **Create App** → type: *Business*.
2. **Add Product** → **Messenger** → Set Up.
3. Also add the **Webhooks** product (needed for comment/`feed` events).
4. Under **Messenger → Access Tokens**, generate a Page Access Token for your
   OBRA Page. Copy it into `.env` as `PAGE_ACCESS_TOKEN`.
5. Request these permissions in **App Review** before going live with real
   customers (not just yourself as a tester):
   `pages_messaging`, `pages_manage_metadata`, `pages_manage_engagement`,
   `pages_read_engagement`, `pages_show_list`.

## 3. Deploy the bot

**Option A — Render.com (free, recommended)**
1. Push this folder to a GitHub repo (or use this repo directly).
2. On Render: **New → Web Service** → connect the repo, root directory
   `obra-messenger-bot`.
3. Build command: `npm install` — Start command: `npm start`.
4. Add environment variables (from your `.env`) in Render's dashboard.
5. Deploy. Render gives you a URL like `https://obra-bot.onrender.com`.

**Option B — test locally first**
```bash
cd obra-messenger-bot
npm install
cp .env.example .env   # then fill in your real values
npm start
```
In another terminal: `npx ngrok http 3000` — copy the `https://...ngrok...` URL it gives you.

**Option C — Vercel (this repo's own preview/production URL)**
This repo includes a root [`vercel.json`](../vercel.json) that runs `server.js`
as a serverless function, so the Vercel deployment this repo already
auto-builds on every push will serve the bot instead of 404ing.
1. In the Vercel project dashboard → **Settings → Environment Variables**, add
   `VERIFY_TOKEN`, `PAGE_ACCESS_TOKEN`, `GEMINI_API_KEY`, and optionally
   `LEADS_WEBHOOK_URL` (same values as `.env.example`) — Vercel deployments
   can't read your local `.env` file, this has to be set in the dashboard.
2. Redeploy (push any commit, or click **Redeploy** in Vercel).
3. Visiting the deployment URL should now show *"Anna bot for OBRA Office
   Furniture is running ✅"* instead of `404: NOT_FOUND`.
4. ⚠️ **Known limitation:** Vercel functions are serverless — every cold start
   loses in-memory state (who's paused, conversation history, scheduled
   follow-ups). Inbox auto-reply, comment automation, AI answers, and lead
   capture all still work; the follow-up nudge and multi-turn memory just
   won't be reliable. **Render (Option A) is still the recommended host** for
   the full feature set — use Vercel only if you specifically want this
   repo's own URL to work.

## 4. Connect the Google Sheets lead capture

1. Follow the setup steps at the top of
   [`apps-script/leads-webhook.gs`](apps-script/leads-webhook.gs) — create a
   sheet, paste the script, deploy as a Web App, copy the URL.
2. Put that URL in `.env` as `LEADS_WEBHOOK_URL`.
3. Every qualified lead (name + contact + product interest, whether from a
   message or a comment) will appear as a new row automatically.

## 5. Connect the webhook

1. In Meta App → Messenger (or Webhooks) → **Webhooks** → Add Callback URL:
   - Callback URL: `https://YOUR-DEPLOYED-URL/webhook`
   - Verify Token: same string you set as `VERIFY_TOKEN` in `.env`
2. Subscribe to fields: `messages`, `messaging_postbacks`, and **`feed`**
   (this last one is what enables comment automation).
3. Under **Webhooks**, select your OBRA Page and click **Subscribe**.

## 6. Test it

**Messages:** message your OBRA Page from a personal Facebook account. You should get:
1. A one-time greeting from Anna.
2. An AI-generated reply based on your `KNOWLEDGE_BASE`.
3. A new row in your Google Sheet once the AI has enough info to qualify you as a lead.

**Comments:** comment on a Page post with a keyword like "magkano" or "available". You should get:
1. A like on your comment.
2. A short public reply under the comment.
3. A private message in your inbox with a grounded, specific answer.

## 7. Editing the bot

Everything you'll want to change lives at the top of `server.js` in the `CONFIG` object:

| Setting | What it does |
|---|---|
| `AUTO_SEND` | `false` = safe testing mode, bot only logs replies instead of sending |
| `KNOWLEDGE_BASE` | Your product/pricing/policy info — the bot only answers from this |
| `HANDOFF_KEYWORDS` | Words that trigger "connect to a human" instead of AI |
| `GREETING` | First message a new customer sees |
| `FOLLOW_UP_ENABLED` / `FOLLOW_UP_DELAY_MINUTES` / `FOLLOW_UP_MESSAGE` | Auto nudge if a customer goes quiet after the bot replies |
| `STOP_ON_HUMAN_TAKEOVER` | If an OBRA agent replies manually in the inbox, the bot pauses itself for that customer |
| `RESUME_COMMAND` / `PAUSE_COMMAND` | Type these directly in a Messenger thread (as the Page) to manually control the bot for that conversation |
| `COMMENT_AUTO_REPLY_ENABLED` | Master on/off switch for comment automation |
| `PROMO_POST_IDS` | Restrict comment automation to specific posts (`[]` = react to comments on any post) |
| `COMMENT_TRIGGER_KEYWORDS` | Only auto-reply to comments containing these words (`[]` = react to every comment) |
| `COMMENT_HIDE_KEYWORDS` | Auto-hide comments containing these (spam/scam patterns) |

## Honest limitations to know about

- **In-memory state.** Who's paused, conversation history, and pending
  follow-ups reset if the server restarts (e.g. Render's free tier sleeps
  after ~15 min idle). Fine for a first working version — say the word if you
  want a small database (Supabase) added for persistence.
- **Comment private replies have a 7-day eligibility window** tied to the
  comment (separate from the 24-hour Messenger window) — see the compliance
  section in `../docs/facebook-messenger-automation-system.md`.
- **Facebook Page Access Tokens** don't expire on their own, but re-generate
  one if you see 401 errors in the logs.
- Uses Gemini's free tier — generous limits, no credit card required. Swap
  `GEMINI_*` config for OpenAI/Claude later if you outgrow it.

## This is the free equivalent of paid tools like Botcake AI

Same core idea as those "AI Chatbot for FB/Messenger" tutorials (connect Page
→ create an agent → write instructions → automation settings → go live) —
except:
- No per-message billing, no wallet top-ups — Gemini's free tier handles the AI.
- No "AI priority" toggle needed — this bot *is* the only thing replying, so
  it's always priority. Just make sure **Page Settings → Advanced Messaging**
  is ON.
- Comment-to-inbox automation, human takeover, and auto follow-up — usually
  premium tiers on paid tools — are built in above, at no cost beyond hosting.
