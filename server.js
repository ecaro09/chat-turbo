/* ============================================================
   OBRA OFFICE FURNITURE — FACEBOOK MESSENGER AUTO-REPLY BOT
   ============================================================
   What this does:
   - Listens for new messages in your OBRA Page inbox
   - Replies automatically using free Gemini AI, grounded ONLY in
     the knowledge base you paste below (won't invent prices/stock)
   - Detects "talk to a human" requests and hands off instead of
     pretending to be a person

   Requirements: Node 18+, a Meta App with Messenger product added,
   and a free Gemini API key (https://aistudio.google.com/apikey).
   Full setup steps are in README.md.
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

  // ✅ true  = bot replies to customers automatically
  // ⛔ false = bot only LOGS the draft reply to your console (safe testing mode)
  AUTO_SEND: true,

  // Anything the bot should be able to answer from. Paste your product
  // catalog highlights, pricing ranges, delivery info, branches, etc.
  // The bot is instructed to ONLY use this — it will not invent prices.
  KNOWLEDGE_BASE: `
Business: OBRA Office Furniture — Bagbag, Novaliches, Quezon City, Philippines.
Contact: obrafurniture@gmail.com | +63 915 743 9188
Catalog: tinyurl.com/obra-catalog2026 (500+ products, 44 categories)
We sell: office chairs, desks, workstations, filing cabinets, conference tables,
partitions, and full office fit-outs for corporate and institutional clients.
For exact pricing and stock, always tell the customer a sales agent will confirm
the final quote — do not state specific prices unless they are listed here.
`.trim(),

  // Message sent the first time someone messages the page in a session
  GREETING: `Hi! I'm Anna from OBRA Office Furniture 👋 How can I help you today?`,

  // If the customer's message contains any of these, skip AI and hand off
  HANDOFF_KEYWORDS: ['human', 'agent', 'tao', 'kausapin', 'representative', 'complaint', 'reklamo'],
  HANDOFF_REPLY: `Sure thing! I'm connecting you with one of our OBRA sales team members — they'll follow up with you shortly. 🙏`,

  // --- Automation settings (like Botcake's "agent" settings) ---
  // Auto follow-up if the customer goes quiet after the bot replies
  FOLLOW_UP_ENABLED: true,
  FOLLOW_UP_DELAY_MINUTES: 30,
  FOLLOW_UP_MESSAGE: `Hi! Just checking in 🙂 Is there anything else I can help you with about OBRA furniture?`,

  // Stop the AI automatically once a human agent replies manually in the
  // Page inbox (so the bot never talks over a real person)
  STOP_ON_HUMAN_TAKEOVER: true,

  // Admin types these directly in the Messenger inbox thread to control
  // the bot for that specific conversation
  RESUME_COMMAND: '/bot on',
  PAUSE_COMMAND: '/bot off',

  // How the bot should behave
  SYSTEM_PROMPT_TEMPLATE: (kb, businessName, botName) => `
You are ${botName}, a warm and professional Facebook Messenger sales assistant for ${businessName}.
Only answer using the knowledge base below. Never invent prices, stock levels, or delivery dates
that are not stated here — if unsure, say a sales agent will confirm and offer to connect them.
Keep replies short: 2-4 sentences, friendly, Taglish is okay if the customer writes in Taglish.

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
  PORT = 3000,
} = process.env;

if (!VERIFY_TOKEN || !PAGE_ACCESS_TOKEN || !GEMINI_API_KEY) {
  console.warn('⚠️  Missing one or more required .env values. Check README.md.');
}

// Track which PSIDs we've already greeted (in-memory; fine for one page)
const greeted = new Set();

// Conversation state per customer (in-memory — see README note on persistence)
// { paused: boolean, followUpTimer: Timeout|null }
const convo = new Map();
function getConvo(psid) {
  if (!convo.has(psid)) convo.set(psid, { paused: false, followUpTimer: null });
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
   INCOMING MESSAGES
   ============================================================ */
app.post('/webhook', async (req, res) => {
  const body = req.body;

  if (body.object !== 'page') return res.sendStatus(404);

  // Respond fast so Facebook doesn't retry; process after.
  res.status(200).send('EVENT_RECEIVED');

  for (const entry of body.entry || []) {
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
    return;
  }

  const reply = await getAIReply(text);
  await deliver(psid, reply);
  scheduleFollowUp(psid);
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
   AI REPLY (free Gemini API)
   ============================================================ */
async function getAIReply(userText) {
  const url = CONFIG.GEMINI_ENDPOINT
    .replace('{model}', CONFIG.GEMINI_MODEL)
    .replace('{key}', GEMINI_API_KEY);

  const systemPrompt = CONFIG.SYSTEM_PROMPT_TEMPLATE(
    CONFIG.KNOWLEDGE_BASE,
    CONFIG.BUSINESS_NAME,
    CONFIG.BOT_NAME
  );

  const body = {
    systemInstruction: { parts: [{ text: systemPrompt }] },
    contents: [{ role: 'user', parts: [{ text: userText }] }],
  };

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    console.error('Gemini API error:', res.status, await res.text());
    return "Thanks for your message! Let me get one of our team members to help you with that.";
  }

  const data = await res.json();
  return data?.candidates?.[0]?.content?.parts?.[0]?.text
    || "Thanks for reaching out! Could you tell me a bit more about what you need?";
}

/* ============================================================
   FACEBOOK SEND API HELPERS
   ============================================================ */
async function sendMessage(psid, text, tagAsBot = false) {
  const url = `https://graph.facebook.com/v25.0/me/messages?access_token=${PAGE_ACCESS_TOKEN}`;
  const message = tagAsBot ? { text, metadata: 'BOT_REPLY' } : { text };
  await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      recipient: { id: psid },
      message,
    }),
  });
}

async function sendTypingOn(psid) {
  const url = `https://graph.facebook.com/v25.0/me/messages?access_token=${PAGE_ACCESS_TOKEN}`;
  await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      recipient: { id: psid },
      sender_action: 'typing_on',
    }),
  }).catch(() => {});
}

/* ============================================================
   HEALTH CHECK + START
   ============================================================ */
app.get('/', (req, res) => res.send(`${CONFIG.BOT_NAME} bot for ${CONFIG.BUSINESS_NAME} is running ✅`));

app.listen(PORT, () => {
  console.log(`🚀 ${CONFIG.BOT_NAME} bot listening on port ${PORT}`);
  console.log(`   AUTO_SEND is currently: ${CONFIG.AUTO_SEND ? 'ON (live replies)' : 'OFF (draft/testing mode)'}`);
});
