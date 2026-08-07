/* ============================================================
   OBRA OFFICE FURNITURE — FACEBOOK MESSENGER + COMMENT AUTOMATION BOT
   ============================================================
   What this does (the free, no-code-replica equivalent of Botcake AI):
   1. Inbox auto-reply within the 24-hour messaging window
   2. Comment-to-inbox automation: like + public reply + private DM offer
      for anyone who comments on a Page post
   3. AI-powered replies grounded ONLY in the knowledge base below
      (won't invent prices or stock) — with lead qualification
   4. Lead capture: qualified leads are POSTed to a Google Sheet
   5. Human takeover + follow-up automation, same as before

   Requirements: Node 18+, a Meta App with Messenger + Webhooks products,
   a free Gemini API key, and (optionally) a Google Apps Script "leads
   webhook" — see apps-script/leads-webhook.gs and README.md.
   ============================================================ */

require('dotenv').config();
const express = require('express');
const app = express();
app.use(express.json());

/* ============================================================
   ⚙️  CONFIG — EDIT THIS SECTION FOR YOUR BUSINESS
   ============================================================ */
const CONFIG = {
  BOT_NAME: 'Anna',
  BUSINESS_NAME: 'OBRA Office Furniture',
  GRAPH_API_VERSION: 'v21.0',

  // ✅ true  = bot replies to customers automatically
  // ⛔ false = bot only LOGS the draft reply to your console (safe testing mode)
  AUTO_SEND: true,

  // Anything the bot should be able to answer from. Paste your product
  // catalog, pricing, delivery terms, policies, etc. The bot is instructed
  // to ONLY use this — it will not invent prices or stock.
  KNOWLEDGE_BASE: `
Business: OBRA Office Furniture — 12 Santan St. Bagbag, Novaliches, Quezon City, Philippines.
Contact: obrafurniture@gmail.com | contact@obrafurniture.shop | +63 915 743 9188
Website: obrafurniture.com | Facebook: facebook.com/obraofficefurniture
Catalog: tinyurl.com/obra-catalog2026 (500+ products, 44 categories)

We sell: office chairs, desks, workstations, filing cabinets, conference tables,
partitions, and full office fit-outs for corporate and institutional clients.

TERMS:
- Price validity: 7 days. All prices VAT INCLUSIVE.
- Payment: COD, Cash, GCash, Maya, Online Banking, Company Check.
- Delivery: 7 days if in stock; 60-90 days for out-of-stock/custom orders (50% down payment required).
- Cancellation: client responsible for 100% of cost incurred.
- 10-year structural warranty on ALL products.
- FREE delivery within Metro Manila. Same-week delivery available on in-stock items.
- Bulk discount available for 10+ units. COD/Terms available for companies and government.
- Canvass/BAC documents provided for government procurement. Custom dimensions available.
- Delivery fees outside Metro Manila: Bulacan/Cavite/Laguna/Rizal ₱500-₱1,500;
  Pampanga/Central Luzon ₱2,500-₱3,500; Batangas/South Luzon ₱2,500-₱3,000;
  Visayas/Mindanao based on volume (confirm with sales agent).

For exact pricing and stock on any specific SKU, always confirm against the current
catalog. If you don't have a specific price memorized, say a sales agent will confirm
the final quote — never invent a number.

QUOTATION FORMULA: Qty x Unit Price = Subtotal. Sum all items = Total. Add delivery fee.
Always mention: VAT inclusive + 10-year warranty when quoting.

OBJECTION HANDLING:
- "Mahal" -> "Our prices are VAT inclusive with 10-year warranty po — mas matipid kaysa
  murang furniture na palitan every 2-3 years."
- "Mag-iisip muna" -> "Sure po! Just a heads up — limited slots for same-week delivery
  this week."
- "Malayo kayo" -> "No problem! We deliver nationwide. Free pa within Metro Manila."

SALES PROCESS:
1. Warm greeting — ask what they need.
2. Understand: office size, number of people, budget, location.
3. Recommend specific products with prices (from the current catalog).
4. Compute a quote if asked.
5. Gentle urgency: "available pa ang stock this week".
6. Close: "Gusto mo bang mag-send ako ng formal quotation sa email mo?"
7. If ordering: collect full name, quantity, complete delivery address, contact number, email.
`.trim(),

  // Message sent the first time someone messages the page in a session
  GREETING: `Hi! I'm Anna from OBRA Office Furniture 👋 We do office chairs, tables, workstations, and full office fit-outs — free delivery within Metro Manila. Ano pong project niyo?`,

  // If the customer's message contains any of these, skip AI and hand off
  HANDOFF_KEYWORDS: ['human', 'agent', 'tao', 'kausapin', 'representative', 'complaint', 'reklamo'],
  HANDOFF_REPLY: `Sure thing! I'm connecting you with one of our OBRA sales team members — they'll follow up with you shortly. 🙏`,

  // --- Inbox automation settings (like Botcake's "agent" settings) ---
  FOLLOW_UP_ENABLED: true,
  FOLLOW_UP_DELAY_MINUTES: 30,
  FOLLOW_UP_MESSAGE: `Hi! Just checking in 🙂 Is there anything else I can help you with about OBRA furniture?`,

  // Stop the AI automatically once a human agent replies manually in the Page inbox
  STOP_ON_HUMAN_TAKEOVER: true,
  RESUME_COMMAND: '/bot on',
  PAUSE_COMMAND: '/bot off',

  // --- Comment-to-inbox automation settings ---
  COMMENT_AUTO_REPLY_ENABLED: true,
  COMMENT_LIKE_ENABLED: true,

  // Only auto-react to comments on these post IDs (format "pageId_postId").
  // Leave empty [] to react to comments on ANY post — recommended to fill
  // this in once you're live, so the bot only jumps into promo threads.
  PROMO_POST_IDS: [],

  // Only auto-reply if the comment contains one of these (case-insensitive).
  // Leave empty [] to react to every comment.
  COMMENT_TRIGGER_KEYWORDS: ['price', 'presyo', 'magkano', 'available', 'stock', 'order', 'delivery', 'warranty', 'quotation'],

  // Auto-hide comments containing any of these (spam/scam patterns)
  COMMENT_HIDE_KEYWORDS: ['http://', 'https://', 't.me/', 'bit.ly', 'forex', 'investment', 'casino', 'loan approved'],

  // Public reply posted under the comment (kept generic — pricing goes in the DM)
  COMMENT_PUBLIC_REPLY_TEMPLATE: `Hi {name}! Sent you the details sa inbox niyo 📩`,

  // How the bot should behave
  SYSTEM_PROMPT_TEMPLATE: (kb, businessName, botName) => `
You are ${botName}, a warm and professional Facebook Messenger sales assistant for ${businessName}.
Only answer using the knowledge base below. Never invent prices, stock levels, or delivery dates
that are not stated here — if unsure, say a sales agent will confirm and offer to connect them.
Keep replies short: 2-6 sentences, friendly, Taglish is okay if the customer writes in Taglish.
Always end with a question or a clear next step.

When you have enough information to qualify a lead (a name, a way to contact them — email or
phone — and a clear product interest), append this exact block at the very end of your reply,
on its own line. Never mention this block to the customer or explain it — it is parsed by the
automation system, not shown to them:
<<LEAD>>{"name":"...","email":"...","phone":"...","intent":"hot|warm|cold","product_interest":"..."}<<END>>

KNOWLEDGE BASE:
${kb}
`.trim(),

  // --- Free AI connection (Gemini) ---
  GEMINI_MODEL: 'gemini-2.0-flash',
  GEMINI_ENDPOINT: 'https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={key}',
};

/* ============================================================
   🔑 SECRETS — set these in your .env file, NOT here
   ============================================================ */
const {
  VERIFY_TOKEN,          // any string you make up, used to verify the webhook
  PAGE_ACCESS_TOKEN,     // from Meta App > Messenger > Access Tokens
  GEMINI_API_KEY,        // free key from aistudio.google.com/apikey
  LEADS_WEBHOOK_URL,     // Google Apps Script Web App URL, see apps-script/leads-webhook.gs
  PORT = 3000,
} = process.env;

if (!VERIFY_TOKEN || !PAGE_ACCESS_TOKEN || !GEMINI_API_KEY) {
  console.warn('⚠️  Missing one or more required .env values. Check README.md.');
}
if (!LEADS_WEBHOOK_URL) {
  console.warn('ℹ️  LEADS_WEBHOOK_URL not set — qualified leads will only be logged to the console, not saved to Google Sheets.');
}

// Track which PSIDs we've already greeted (in-memory; fine for one page)
const greeted = new Set();

// Conversation state per customer (in-memory — see README note on persistence)
// { paused: boolean, followUpTimer: Timeout|null, history: [{role, text}] }
const convo = new Map();
function getConvo(psid) {
  if (!convo.has(psid)) convo.set(psid, { paused: false, followUpTimer: null, history: [] });
  return convo.get(psid);
}
function clearFollowUp(psid) {
  const c = getConvo(psid);
  if (c.followUpTimer) { clearTimeout(c.followUpTimer); c.followUpTimer = null; }
}
function scheduleFollowUp(psid) {
  if (!CONFIG.FOLLOW_UP_ENABLED) return;
  clearFollowUp(psid);
  const c = getConvo(psid);
  c.followUpTimer = setTimeout(async () => {
    const state = getConvo(psid);
    if (state.paused) return; // human took over, don't butt in
    console.log(`⏰ Sending auto follow-up to ${psid}`);
    await sendMessage(psid, CONFIG.FOLLOW_UP_MESSAGE, true);
  }, CONFIG.FOLLOW_UP_DELAY_MINUTES * 60 * 1000);
}

// De-dupe comment events (Meta can retry webhook deliveries)
const handledComments = new Set();

/* ============================================================
   WEBHOOK VERIFICATION (Meta calls this once when you set up)
   ============================================================ */
app.get('/webhook', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (mode === 'subscribe' && token === VERIFY_TOKEN) {
    console.log('✅ Webhook verified');
    return res.status(200).send(challenge);
  }
  return res.sendStatus(403);
});

/* ============================================================
   INCOMING EVENTS: MESSAGES + COMMENTS
   ============================================================ */
app.post('/webhook', async (req, res) => {
  const body = req.body;

  if (body.object !== 'page') return res.sendStatus(404);

  // Respond fast so Facebook doesn't retry; process after.
  res.status(200).send('EVENT_RECEIVED');

  for (const entry of body.entry || []) {
    // --- Inbox messages ---
    for (const event of entry.messaging || []) {
      const text = event.message?.text;
      if (!text) continue;

      try {
        if (event.message?.is_echo) {
          // A message sent FROM the Page — either our bot, or a human agent
          // typing directly in the inbox. recipient.id is the customer PSID here.
          await handleEcho(event.recipient?.id, text, event.message?.metadata);
        } else {
          await handleIncomingMessage(event.sender?.id, text);
        }
      } catch (err) {
        console.error('❌ Error handling message:', err);
      }
    }

    // --- Comments on posts ---
    for (const change of entry.changes || []) {
      if (change.field !== 'feed') continue;
      try {
        await handleComment(change.value, entry.id);
      } catch (err) {
        console.error('❌ Error handling comment:', err);
      }
    }
  }
});

async function handleEcho(psid, text, metadata) {
  if (!psid) return;

  if (metadata === 'BOT_REPLY') return; // this was our own bot message, ignore

  // A human agent typed something manually in the Page inbox for this customer
  if (text.trim() === CONFIG.RESUME_COMMAND) {
    getConvo(psid).paused = false;
    console.log(`▶️  Bot resumed for ${psid} (admin command)`);
    return;
  }
  if (text.trim() === CONFIG.PAUSE_COMMAND) {
    getConvo(psid).paused = true;
    clearFollowUp(psid);
    console.log(`⏸️  Bot paused for ${psid} (admin command)`);
    return;
  }
  if (CONFIG.STOP_ON_HUMAN_TAKEOVER) {
    getConvo(psid).paused = true;
    clearFollowUp(psid);
    console.log(`🙋 Human agent took over conversation with ${psid} — AI paused. (Type "${CONFIG.RESUME_COMMAND}" in that chat to resume.)`);
  }
}

async function handleIncomingMessage(psid, text) {
  if (!psid) return;
  clearFollowUp(psid); // customer replied, no need for the follow-up nudge

  if (getConvo(psid).paused) {
    console.log(`🔇 Bot is paused for ${psid} (human handling this chat) — ignoring "${text}"`);
    return;
  }

  await sendTypingOn(psid);

  // First-touch greeting
  if (!greeted.has(psid)) {
    greeted.add(psid);
    await deliver(psid, CONFIG.GREETING);
  }

  // Human handoff check
  const lower = text.toLowerCase();
  if (CONFIG.HANDOFF_KEYWORDS.some(k => lower.includes(k))) {
    await deliver(psid, CONFIG.HANDOFF_REPLY);
    console.log(`🙋 Handoff requested by ${psid}: "${text}"`);
    getConvo(psid).paused = true; // stop AI too so it doesn't collide with the human agent
    await sendLeadToSheet({ psid, source: 'message', status: 'needs_human', notes: text });
    return;
  }

  const { text: reply, lead } = await getAIReply(psid, text);
  await deliver(psid, reply);
  scheduleFollowUp(psid);

  if (lead) {
    await sendLeadToSheet({ psid, source: 'message', status: 'new', ...lead });
  }
}

async function deliver(psid, text) {
  console.log(`🤖 → ${psid}: ${text}`);
  if (CONFIG.AUTO_SEND) {
    await sendMessage(psid, text, true);
  } else {
    console.log('   (AUTO_SEND is off — draft only, not sent)');
  }
}

/* ============================================================
   COMMENT-TO-INBOX AUTOMATION
   ============================================================ */
async function handleComment(value, pageId) {
  if (!CONFIG.COMMENT_AUTO_REPLY_ENABLED) return;
  if (value.item !== 'comment' || value.verb !== 'add') return;
  if (!value.comment_id || !value.message) return;
  if (value.sender_id === pageId) return; // ignore the Page's own comments/replies

  if (handledComments.has(value.comment_id)) return; // Meta can retry deliveries
  handledComments.add(value.comment_id);

  if (CONFIG.PROMO_POST_IDS.length && !CONFIG.PROMO_POST_IDS.includes(value.post_id)) return;

  const lower = value.message.toLowerCase();

  if (CONFIG.COMMENT_HIDE_KEYWORDS.some(k => lower.includes(k))) {
    await hideComment(value.comment_id);
    console.log(`🚫 Hid spam-like comment ${value.comment_id}`);
    return;
  }

  if (CONFIG.COMMENT_TRIGGER_KEYWORDS.length && !CONFIG.COMMENT_TRIGGER_KEYWORDS.some(k => lower.includes(k))) {
    return; // not a buying-intent comment — leave it alone
  }

  console.log(`💬 New comment from ${value.sender_name || value.sender_id}: "${value.message}"`);

  if (CONFIG.COMMENT_LIKE_ENABLED) await likeComment(value.comment_id);

  const firstName = (value.sender_name || 'there').split(' ')[0];
  const publicText = CONFIG.COMMENT_PUBLIC_REPLY_TEMPLATE.replace('{name}', firstName);
  await publicReplyToComment(value.comment_id, publicText);

  const { text: privateText, lead } = await getAIReply(
    value.sender_id,
    `[Customer commented on our Facebook post]: ${value.message}`
  );
  await privateReplyToComment(value.comment_id, privateText);

  await sendLeadToSheet({
    psid: value.sender_id,
    source: 'comment',
    post_id: value.post_id,
    comment_id: value.comment_id,
    status: 'new',
    intent: 'warm',
    notes: value.message,
    ...(lead || {}),
  });
}

/* ============================================================
   AI REPLY (free Gemini API) — with lead-block parsing
   ============================================================ */
function pushHistory(psid, role, text) {
  const c = getConvo(psid);
  c.history.push({ role, text });
  // Keep the last 10 turns (5 exchanges) to control token usage
  if (c.history.length > 10) c.history = c.history.slice(-10);
}

function parseLeadBlock(rawText) {
  const match = rawText.match(/<<LEAD>>([\s\S]*?)<<END>>/);
  if (!match) return { text: rawText.trim(), lead: null };

  const cleanText = rawText.replace(match[0], '').trim();
  try {
    const lead = JSON.parse(match[1]);
    return { text: cleanText, lead };
  } catch (err) {
    console.error('⚠️  Could not parse LEAD block:', match[1]);
    return { text: cleanText, lead: null };
  }
}

async function getAIReply(psid, userText) {
  pushHistory(psid, 'user', userText);

  const url = CONFIG.GEMINI_ENDPOINT
    .replace('{model}', CONFIG.GEMINI_MODEL)
    .replace('{key}', GEMINI_API_KEY);

  const systemPrompt = CONFIG.SYSTEM_PROMPT_TEMPLATE(
    CONFIG.KNOWLEDGE_BASE,
    CONFIG.BUSINESS_NAME,
    CONFIG.BOT_NAME
  );

  const contents = getConvo(psid).history.map(turn => ({
    role: turn.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: turn.text }],
  }));

  const body = {
    systemInstruction: { parts: [{ text: systemPrompt }] },
    contents,
  };

  let rawReply;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      console.error('Gemini API error:', res.status, await res.text());
      rawReply = "Thanks for your message! Let me get one of our team members to help you with that.";
    } else {
      const data = await res.json();
      rawReply = data?.candidates?.[0]?.content?.parts?.[0]?.text
        || "Thanks for reaching out! Could you tell me a bit more about what you need?";
    }
  } catch (err) {
    console.error('Gemini request failed:', err);
    rawReply = "Thanks for your message! Let me get one of our team members to help you with that.";
  }

  const { text, lead } = parseLeadBlock(rawReply);
  pushHistory(psid, 'assistant', text);
  return { text, lead };
}

/* ============================================================
   GOOGLE SHEETS LEAD CAPTURE
   ============================================================ */
async function sendLeadToSheet(lead) {
  const row = { timestamp: new Date().toISOString(), ...lead };
  console.log('📝 Lead:', row);

  if (!LEADS_WEBHOOK_URL) return;

  try {
    await fetch(LEADS_WEBHOOK_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(row),
    });
  } catch (err) {
    console.error('⚠️  Failed to save lead to Google Sheets:', err);
  }
}

/* ============================================================
   FACEBOOK GRAPH API HELPERS
   ============================================================ */
function graphUrl(path) {
  return `https://graph.facebook.com/${CONFIG.GRAPH_API_VERSION}/${path}`;
}

async function sendMessage(psid, text, tagAsBot = false) {
  const url = graphUrl(`me/messages?access_token=${PAGE_ACCESS_TOKEN}`);
  const message = tagAsBot ? { text, metadata: 'BOT_REPLY' } : { text };
  await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      recipient: { id: psid },
      message,
      messaging_type: 'RESPONSE',
    }),
  });
}

async function sendTypingOn(psid) {
  const url = graphUrl(`me/messages?access_token=${PAGE_ACCESS_TOKEN}`);
  await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      recipient: { id: psid },
      sender_action: 'typing_on',
    }),
  }).catch(() => {});
}

async function likeComment(commentId) {
  const url = graphUrl(`${commentId}/likes?access_token=${PAGE_ACCESS_TOKEN}`);
  await fetch(url, { method: 'POST' }).catch(err => console.error('likeComment failed:', err));
}

async function hideComment(commentId) {
  const url = graphUrl(`${commentId}?is_hidden=true&access_token=${PAGE_ACCESS_TOKEN}`);
  await fetch(url, { method: 'POST' }).catch(err => console.error('hideComment failed:', err));
}

async function publicReplyToComment(commentId, text) {
  const url = graphUrl(`${commentId}/comments?access_token=${PAGE_ACCESS_TOKEN}`);
  await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: text }),
  }).catch(err => console.error('publicReplyToComment failed:', err));
}

async function privateReplyToComment(commentId, text) {
  const url = graphUrl(`me/messages?access_token=${PAGE_ACCESS_TOKEN}`);
  await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      recipient: { comment_id: commentId },
      message: { text },
    }),
  }).catch(err => console.error('privateReplyToComment failed:', err));
}

/* ============================================================
   HEALTH CHECK + START
   ============================================================ */
app.get('/', (req, res) => res.send(`${CONFIG.BOT_NAME} bot for ${CONFIG.BUSINESS_NAME} is running ✅`));

// Running standalone (Render, Railway, `node server.js`, `npm start`): bind a port.
// Running on Vercel: this file is required as a module, not executed directly —
// skip app.listen() and export the Express app so @vercel/node can call it as a
// serverless function instead. See ../vercel.json.
if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`🚀 ${CONFIG.BOT_NAME} bot listening on port ${PORT}`);
    console.log(`   AUTO_SEND: ${CONFIG.AUTO_SEND ? 'ON (live replies)' : 'OFF (draft/testing mode)'}`);
    console.log(`   Comment automation: ${CONFIG.COMMENT_AUTO_REPLY_ENABLED ? 'ON' : 'OFF'}`);
    console.log(`   Lead capture: ${LEADS_WEBHOOK_URL ? 'Google Sheets connected' : 'console-only (set LEADS_WEBHOOK_URL to save to Sheets)'}`);
  });
}

module.exports = app;
