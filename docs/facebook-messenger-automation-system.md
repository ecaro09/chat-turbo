# Facebook Messenger + Comment Automation System
### A Botcake-style blueprint for OBRA Office Furniture — no-code first, Meta-policy compliant

This guide designs a complete inbox + comment automation system that replicates what
paid tools like Botcake AI, ManyChat, or SendPulse offer, built from Meta's own
Graph API plus no-code orchestration (Make.com/Zapier) or n8n. It does **not** clone
any vendor's code — everything here is standard Meta Platform capability wired
together yourself, which also means no per-seat subscription and no vendor lock-in.

It's written against the real business already in this repo — **OBRA Office
Furniture** (Page ID `291919391185010`, Bagbag/Novaliches, Quezon City, PH) — so
every example is concrete, not a placeholder. Swap the business details for your
own and the architecture holds.

> **Relationship to the code already in this repo:** `files.zip` (`webhook.js`,
> deployed on Vercel, Claude-powered) and the uploaded `obra-messenger-bot`
> (`server.js`, Gemini-powered, adds human-takeover + follow-up) already cover
> **Feature 1** (inbox auto-reply) and half of **Feature 3** (AI chatbot on a
> knowledge base). This guide's Sections 2–5 extend that same webhook to also
> cover **Feature 2** (comments), **Feature 4** (lead capture to Sheets), and
> **Feature 5** (compliant re-engagement) — either by adding modules in Make.com
> in front of/alongside the existing webhook, or by porting the equivalent Graph
> API calls into `webhook.js`/`server.js` directly. Both paths are shown below.

---

## 1. Architecture, in simple terms

```mermaid
flowchart LR
    subgraph Facebook
        M[New Messenger message]
        C[New comment on a post]
    end

    subgraph Meta Graph API
        WH[Webhooks: messages, feed]
    end

    subgraph Automation Engine
        MK[Make.com / Zapier scenario]
        RT{Router:
        message vs comment}
    end

    subgraph AI Layer
        AI[Claude / GPT-4o / Gemini
        + Knowledge Base]
    end

    subgraph Actions
        SEND[Send API: Messenger reply]
        PRIV[Send API: Private reply to commenter]
        CMT[Graph API: public comment reply]
        HIDE[Graph API: like / hide comment]
    end

    subgraph CRM
        SHEET[Google Sheets / Airtable
        lead row]
    end

    M --> WH --> MK --> RT
    C --> WH
    RT -->|message| AI --> SEND
    RT -->|comment| CMT
    RT -->|comment| PRIV
    RT -->|comment| HIDE
    AI --> SHEET
    PRIV --> AI
```

**Plain-language flow:**

1. A customer messages the Page, or comments on a post.
2. Meta fires a **webhook** (a POST request) to your automation engine — either
   the Make.com scenario's webhook URL, or (as already built here) the Vercel
   endpoint `/webhook` directly.
3. A **router** step branches on the event type: `messaging` (inbox) vs.
   `feed`/comment.
4. For messages: the text goes to the **AI layer**, which is instructed to only
   answer from the **knowledge base** (product catalog, prices, policies —
   see `webhook.js`'s `OBRA_KNOWLEDGE` constant). The AI reply is qualified for
   lead intent, then sent back via the **Send API**.
5. For comments: the system (a) posts a public reply so social proof is visible
   to other browsers, and (b) sends a **private reply** to the commenter's inbox
   with a personalized offer — this is what turns "5 people commented 'price?'"
   into 5 warm DM conversations instead of 5 ignored comments.
6. Any qualified lead (name + contact + intent) is written as a row to
   **Google Sheets**, tagged by intent (`hot`, `warm`, `cold`) for the sales
   team to follow up.
7. Re-engagement / broadcast only ever targets people **inside an active
   messaging window** (see below) — never a cold blast to your full contact
   list.

### The 24-hour rule, and how this system respects it

Meta's Messenger Platform lets a Page send **free-form messages** to a user only
within **24 hours of that user's last message to the Page** (the "24-hour
standard messaging window"). Outside that window, free-form sends are rejected
by the API — this is enforced by Meta, not optional.

This system stays compliant by construction:

- **Inbox replies** always happen inside the window, because they're triggered
  by an inbound message that just re-opened it.
- **Comment → private reply** uses a separate, purpose-built endpoint (Meta's
  *Private Replies* feature — recipient `{ "comment_id": "..." }`) which has its
  **own 7-day eligibility window** tied to the comment, independent of the
  24-hour messaging window, and is limited to **one private reply per comment**.
- **Follow-ups** (e.g. `server.js`'s `FOLLOW_UP_ENABLED` nudge) are scheduled
  *inside* the same 24-hour window that's already open, not used to reopen an
  expired one.
- **Broadcast / re-engagement** to people outside the window is *not* done as a
  free-form blast. Use one of:
  - **Recurring Notifications** — the user explicitly opts in (e.g. taps a
    "Notify me about new stock" button); Meta then allows scheduled sends
    against that specific opt-in topic, independent of the 24h window.
  - **One-Time Notification (OTN)** — the user taps a one-time "notify me"
    button; you get exactly one free-form send whenever you choose, once.
  - **Message Tags** — Meta allows a small, Meta-defined set of tags (e.g.
    post-purchase updates, confirmed-event updates, account updates) for
    specific non-promotional purposes outside the window. Tags are
    **not** a general-purpose broadcast mechanism, and Meta has narrowed this
    list over time — check the current
    [Message Tags](https://developers.facebook.com/docs/messenger-platform/send-messages/message-tags)
    page before relying on one, since misuse is a common cause of app
    restriction.
  - Otherwise: simply re-send to whoever messaged/commented in the **last 24
    hours** — this is what "broadcast to people who have interacted with the
    page, within Meta policy windows" safely means in practice.

---

## 2. Step-by-step setup guide

### A. Facebook Page settings

1. Page → **Settings → Privacy → Advanced Messaging**: turn **ON**. Without
   this, no external tool (Make.com, ManyChat, or your own webhook) can be the
   thing replying — Facebook's built-in Page Inbox AI/Away-message will
   compete with it.
2. Page → **Settings → General → Messaging**: keep the default "Show a
   greeting" off if your bot sends its own greeting (avoid double greetings —
   see `CONFIG.GREETING` in `server.js`).
3. Confirm you (or the automation account) are an **Admin** or **Full control**
   Page role — comment moderation (hide/like) and message-tag sends require
   `pages_manage_engagement` and `pages_messaging`, which Meta will only grant
   to an app connected by an admin.

### B. App creation in Meta Developer Console

1. [developers.facebook.com/apps](https://developers.facebook.com/apps) →
   **Create App** → type **Business**.
2. **Add Product → Messenger** and, separately, **Webhooks** (for comment/feed
   events you also need the **Facebook Login for Business** or plain **Page**
   product enabled so `feed` subscriptions are available).
3. **Generate a Page Access Token** (Messenger → Access Tokens) for the OBRA
   Page. For production, generate a **long-lived token** via the
   [token debug tool](https://developers.facebook.com/tools/debug/accesstoken/)
   or exchange it server-side — Page tokens don't expire on their own but can
   be invalidated if the linked user token expires, so long-lived exchange is
   the safer default.
4. **Permissions to request** (via App Review before going live with real
   users beyond you/testers):
   | Permission | Used for |
   |---|---|
   | `pages_messaging` | Send/receive Messenger messages |
   | `pages_manage_metadata` | Subscribe the Page to webhook fields |
   | `pages_manage_engagement` | Reply to / like / hide comments |
   | `pages_read_engagement` | Read comment content on webhook events |
   | `pages_show_list` | List Pages the token can manage |
5. **Webhooks → Subscribe fields**:
   - `messages` — inbound Messenger text
   - `messaging_postbacks` — button/menu taps (for structured flows)
   - `feed` — new comments, likes, post edits on the Page's posts
6. **Callback URL** = your deployed endpoint, e.g.
   `https://obra-bot.onrender.com/webhook` (matches this repo's existing
   `webhook.js`) or the Make.com custom-webhook URL if you're building the
   comment/CRM layer no-code. **Verify Token** = any string you choose,
   matching `VERIFY_TOKEN` in `.env`.
7. Click **Verify and Save**, then explicitly **Subscribe** the OBRA Page under
   Webhooks (adding the field isn't enough — the Page itself must be
   subscribed).

### C. Connecting to Make.com (or Zapier)

Use this layer for the parts not yet in the custom webhook — comment
automation and the Sheets CRM — without touching `webhook.js`.

1. Make.com → **Create scenario** → first module: **Webhooks → Custom
   webhook** → copy its URL.
2. In Meta's Webhooks config (step B.6), you can point a **second** callback
   at this Make.com URL for the `feed` subscription only, while
   `messages`/`messaging_postbacks` keep going to your existing Vercel/Render
   endpoint. (Meta allows only one callback URL per app, so in practice: point
   the single callback at Make.com, and have Make.com's router call your
   existing Render/Vercel bot via an **HTTP module** for message events —
   this also lets Make orchestrate the Sheets logging Section without
   rewriting the AI logic.)
3. Add a **Router** module right after the webhook trigger, with two routes
   filtered on `field = "feed"` (comments) vs `field = "messages"`.
4. Comment route → **Facebook Pages → Get a Comment / Reply to Comment**
   modules (or raw **HTTP** modules calling the Graph API endpoints in
   Section 3 — more control, recommended once you need private replies, which
   most no-code Facebook connectors don't expose natively).
5. Add a **Google Sheets → Add a Row** module wherever a lead is qualified
   (Section 5, Flow C).

### D. Chatbot builder (optional layer)

If you want a visual conversation builder instead of hand-written webhook
code (e.g. non-developers on the team need to edit flows):

1. **ManyChat** or **SendPulse** → connect the same OBRA Page via their native
   Facebook integration (uses the same permissions as Step B).
2. Build the structured parts as flows/menus (greeting, quick-reply menu:
   "See catalog" / "Get a quote" / "Talk to a human").
3. For open-ended questions, use the builder's **External Request / API
   Action** step to call your AI endpoint (Section 4's prompt, hosted behind
   the same Render/Vercel service) instead of the builder's own limited
   AI-reply feature — this keeps one single source of truth for the knowledge
   base (`OBRA_KNOWLEDGE` / `KNOWLEDGE_BASE` in the existing code) rather than
   duplicating it inside a third-party builder's UI.
4. Use the builder's native **Comment Growth Tool** (ManyChat) or **Automation
   → Comment auto-reply** (SendPulse) if you'd rather not hand-roll the
   comment webhook — both wrap the same Private Reply API described in
   Section 3.

### E. Integrating the AI model

Already implemented two ways in this repo — either is a valid choice, pick
one as the single source of truth:

- `webhook.js` → **Claude** (`claude-sonnet-4-...`, via `api.anthropic.com`),
  keeps the last 10 turns per sender for context.
- `server.js` → **Gemini 2.0 Flash** (free tier), stateless per-message, adds
  pause/resume + follow-up automation.

Whichever you keep, treat the model call as a black box behind one function
(`callClaude()` / `getAIReply()`) so Make.com (or a chatbot builder) can call
it over HTTP without knowing which model is behind it — this is what makes
"swap GPT-4o for Claude for Gemini" a one-line change later.

### F. Google Sheets as CRM

1. Create a sheet **OBRA Leads** with columns:
   `timestamp | psid | name | email | phone | intent | product_interest | source (message/comment) | status (new/hot/warm/cold) | notes`
2. In Make.com: **Google Sheets → Add a Row**, mapped from the AI's structured
   output (Section 4 instructs the AI to emit a small JSON block with these
   fields when it detects buying intent).
3. Optional: a **Filter** before the Sheets module so only messages where the
   AI set `intent: "hot"` or `"warm"` create a row — keeps small-talk out of
   the CRM.

---

## 3. Example webhook payloads

### New Messenger message received (Meta → your webhook)

```json
{
  "object": "page",
  "entry": [
    {
      "id": "291919391185010",
      "time": 1770000000000,
      "messaging": [
        {
          "sender": { "id": "<PSID_of_customer>" },
          "recipient": { "id": "291919391185010" },
          "timestamp": 1770000000000,
          "message": {
            "mid": "m_AbCdEf...",
            "text": "Hi, magkano po yung executive table na may drawer?"
          }
        }
      ]
    }
  ]
}
```

### New comment on a post (Meta → your webhook, `field: "feed"`)

```json
{
  "object": "page",
  "entry": [
    {
      "id": "291919391185010",
      "time": 1770000001000,
      "changes": [
        {
          "field": "feed",
          "value": {
            "item": "comment",
            "verb": "add",
            "comment_id": "1234567890_9876543210",
            "post_id": "291919391185010_555555",
            "sender_id": "<commenter_user_id>",
            "sender_name": "Juan Dela Cruz",
            "message": "Price po ng conference table 240cm?"
          }
        }
      ]
    }
  ]
}
```

### Sending a Messenger reply (your webhook → Meta Send API)

```
POST https://graph.facebook.com/v21.0/me/messages?access_token=PAGE_ACCESS_TOKEN
```
```json
{
  "recipient": { "id": "<PSID_of_customer>" },
  "message": {
    "text": "Hi! Our 1812 conference table (240x120cm, 10-seater, LAN/USB/HDMI built in) is ₱15,800, VAT inclusive with a 10-year warranty. Want me to send a formal quote?"
  },
  "messaging_type": "RESPONSE"
}
```

### Public reply to a comment

```
POST https://graph.facebook.com/v21.0/1234567890_9876543210/comments?access_token=PAGE_ACCESS_TOKEN
```
```json
{
  "message": "Hi Juan! Sent you a message with the full price list 📩"
}
```

### Private reply to a commenter (opens a Messenger thread, 7-day eligibility)

```
POST https://graph.facebook.com/v21.0/me/messages?access_token=PAGE_ACCESS_TOKEN
```
```json
{
  "recipient": { "comment_id": "1234567890_9876543210" },
  "message": {
    "text": "Hi Juan! Saw your comment about the conference table 🙂 It's ₱15,800, free delivery within Metro Manila. Want the full spec sheet?"
  }
}
```

### Like / hide a comment (moderation)

```
POST https://graph.facebook.com/v21.0/1234567890_9876543210/likes?access_token=PAGE_ACCESS_TOKEN
POST https://graph.facebook.com/v21.0/1234567890_9876543210?is_hidden=true&access_token=PAGE_ACCESS_TOKEN
```

---

## 4. AI prompt template

Generic, reusable structure — the OBRA version below is what's already encoded
in `OBRA_KNOWLEDGE` (`webhook.js`) / `KNOWLEDGE_BASE` (`server.js`); this shows
the same structure explicitly so it's easy to extend or port to a new niche.

```
SYSTEM ROLE:
You are {BOT_NAME}, a warm, professional Facebook Messenger sales assistant
for {BUSINESS_NAME}. You are not a generic AI — you represent this specific
business and must never break character or mention you are an AI model.

KNOWLEDGE BASE (the ONLY source of truth — never invent facts outside this):
{paste product catalog, prices, policies, delivery fees, FAQs here}

CONVERSATION RULES:
- Tone: friendly, human, concise. 2-6 sentences per reply, never a wall of text.
- Language: mirror the customer — if they write in Taglish, reply in Taglish.
- Always end with a question or a clear next step (never a dead-end reply).
- Never invent prices, stock levels, or delivery dates not present in the
  knowledge base — if unsure, say a sales agent will confirm and offer to
  connect them.
- Lead qualification: naturally ask for what's needed to quote/close —
  quantity, delivery location, timeline, budget range — across the
  conversation, not as an interrogation in one message.
- When you have enough info to qualify a lead (name + contact + clear intent),
  append this exact block at the very end of your reply, on its own line,
  so the automation layer can parse it (never show this block's raw JSON
  reasoning to the customer — it's for the system only):
  <<LEAD>>{"name":"...","email":"...","phone":"...","intent":"hot|warm|cold","product_interest":"..."}<<END>>

HANDLING UNKNOWN QUESTIONS:
- If the question is outside the knowledge base (e.g. asks about a product you
  don't carry, or something requiring human judgment like a custom bulk-order
  discount), say so honestly and offer to connect a human agent — do not
  guess.
- If the customer asks to speak to a human, or sounds frustrated/complaining,
  immediately stop selling and hand off (trigger: {HANDOFF_KEYWORDS}).
```

**OBRA-specific fill-in (matches the live knowledge base already in the repo):**
Business = OBRA Office Furniture · Bot name = Anna/Gab · Language mix = ~65%
English / 35% Tagalog · Sales process = greet → understand (size, headcount,
budget, location) → recommend specific SKUs with real prices → compute
quote → gentle urgency ("limited slots this week") → close ("gusto mo bang
mag-send ako ng formal quotation?").

---

## 5. Example automation flows

### Flow A — First-time message → greeting → offer → lead capture

- **Trigger:** first `messages` event ever seen for a given PSID.
- **Sequence:**
  1. Bot: *"Hi! I'm Anna from OBRA Office Furniture 👋 How can I help you today?"*
  2. Customer replies with their need (e.g. "need chairs for 10 staff").
  3. AI (Section 4 prompt) recommends 2–3 matching SKUs with prices from the
     knowledge base and asks for delivery location + quantity.
  4. Once the AI's reply includes a `<<LEAD>>...<<END>>` block, Make.com (or a
     small parser in `webhook.js`) extracts it and writes a row to
     **Google Sheets** (`OBRA Leads`) with `source: "message"`.
- **AI vs static:** greeting is static (fast, consistent); everything after
  is AI, grounded in the catalog.

### Flow B — Comment on a promo post → auto reply → private message with offer

- **Trigger:** `feed` webhook event where `verb == "add"` and `item == "comment"`
  on a designated promo post (filter by `post_id`).
- **Sequence:**
  1. Graph API: **like** the comment (small social-proof signal).
  2. Graph API: **public reply** — *"Hi {first_name}! Sent you the price list
     in your inbox 📩"* (keeps other browsers from needing to ask the same
     thing, without dumping full pricing publicly).
  3. Graph API: **private reply** (via `comment_id`, see Section 3) with the
     specific product's price + a qualifying question ("Ilan po ang kailangan
     ninyo?").
  4. From here the conversation continues under normal Messenger rules
     (24-hour window now open) using the same AI flow as Flow A.
  5. Optional: if the comment contains spam-like patterns (define a keyword
     block-list), **hide** instead of reply.

### Flow C — Product Q&A → AI answers → qualification → human handoff

- **Trigger:** any inbound message from a PSID already past the greeting.
- **Sequence:**
  1. AI answers using the knowledge base (Section 4).
  2. If `HANDOFF_KEYWORDS` match (`human`, `agent`, `tao`, `kausapin`,
     `representative`, `complaint`, `reklamo`) → static handoff reply, bot
     pauses for that PSID (`STOP_ON_HUMAN_TAKEOVER` already implemented in
     `server.js`), Sheets row gets `status: "needs_human"`.
  3. Otherwise, once `<<LEAD>>` block appears with `intent: "hot"` → Sheets
     row created/updated, optionally trigger a Slack/email ping to sales so a
     hot lead gets human follow-up within minutes, not just logged.
  4. If the customer goes quiet after a reply, the existing
     `FOLLOW_UP_ENABLED` timer (30 min default) sends one gentle nudge —
     still inside the original 24-hour window, so it's compliant.

---

## 6. Starter Prompt (reusable — copy-paste into ChatGPT/Claude)

```
You are my Facebook Messenger automation copilot.

CONTEXT:
I run a no-code chatbot system that replicates Botcake-like features:
- Inbox auto-reply
- Comment-to-inbox automation
- AI-powered answers grounded in a knowledge base
- Lead capture to Google Sheets

MY NICHE: Office furniture retailer in Metro Manila, Philippines (OBRA Office
Furniture) — sells executive tables, office chairs, workstations, conference
tables, filing cabinets/storage, and full office fit-outs to corporate and
government clients. Free delivery in Metro Manila, nationwide otherwise;
10-year structural warranty on all products; VAT-inclusive pricing.

YOUR TASK:
1. Create 3 complete Messenger conversation flows for this niche:
   - Flow 1: First-time contact → greeting → offer → lead capture
   - Flow 2: Comment on a promotional post → auto comment reply → private
     message with offer
   - Flow 3: Product/service Q&A → AI answers → qualification → handoff to
     human if needed
2. For each flow, provide:
   - Trigger (message or comment pattern)
   - Step-by-step message sequence (exact text I can copy-paste)
   - Where AI should be used vs static replies
   - How to tag and store the lead (fields to save in Google Sheets)
3. Write a system prompt for the AI agent that:
   - Knows my niche, products/services, and FAQs
   - Uses a friendly, professional tone (Taglish-aware)
   - Asks qualifying questions (quantity, delivery location, timeline, budget)
   - Handles objections ("mahal", "mag-iisip muna", "malayo kayo") and
     unknown questions gracefully
4. Give me 5 example customer questions I should prepare answers for in my
   knowledge base.

OUTPUT:
- Use clear headings per flow
- Use bullet points for each step
- Provide exact message text I can paste into my chatbot builder
- End with the AI system prompt as a separate code block.
```

---

## Compliance checklist before going live

- [ ] `pages_messaging`, `pages_manage_engagement`, `pages_read_engagement`
      approved in **App Review** (required once real, non-tester users are
      involved — not just you testing).
- [ ] Only free-form sends inside the 24-hour window, or via Private Reply
      (7-day comment window), OTN, Recurring Notifications, or a currently
      valid Message Tag — never a blind broadcast.
- [ ] No scraping — all data comes from Meta's own webhooks/Graph API with a
      properly authorized Page token, never third-party scraping of profiles
      or public content outside what the Graph API exposes to you.
- [ ] `AUTO_SEND: false` (or equivalent dry-run flag) during first-day testing
      — already supported in `server.js`.
- [ ] Lead data (name/email/phone) in Google Sheets is handled per your own
      privacy policy / PH Data Privacy Act obligations — don't collect more
      than the sales process actually needs.
