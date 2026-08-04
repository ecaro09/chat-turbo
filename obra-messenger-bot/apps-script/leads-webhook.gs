/**
 * OBRA Leads — Google Sheets webhook receiver.
 *
 * SETUP (one-time, ~2 minutes):
 * 1. Create a new Google Sheet, name it "OBRA Leads".
 * 2. Extensions → Apps Script. Delete the placeholder code and paste this file's contents.
 * 3. Click Deploy → New deployment → type "Web app".
 *    - Execute as: Me
 *    - Who has access: Anyone
 * 4. Click Deploy, authorize the permissions it asks for, and copy the Web App URL.
 * 5. Paste that URL into the bot's .env as LEADS_WEBHOOK_URL.
 *
 * Every qualified lead the bot detects will now appear as a new row here,
 * automatically, with a header row created on the very first request.
 */

const HEADERS = [
  'timestamp', 'psid', 'name', 'email', 'phone', 'intent',
  'product_interest', 'source', 'post_id', 'comment_id', 'status', 'notes',
];

function doPost(e) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();

  if (sheet.getLastRow() === 0) {
    sheet.appendRow(HEADERS);
  }

  const data = JSON.parse(e.postData.contents);
  const row = HEADERS.map(key => data[key] || '');
  sheet.appendRow(row);

  return ContentService
    .createTextOutput(JSON.stringify({ ok: true }))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet() {
  return ContentService
    .createTextOutput(JSON.stringify({ ok: true, message: 'OBRA leads webhook is running.' }))
    .setMimeType(ContentService.MimeType.JSON);
}
