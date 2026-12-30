// Deploy as a web app: Execute as Me; access Anyone.
// This endpoint is intentionally public. Anyone who knows the URL can read and edit leads.
const SHEET_ID = '1xBZj0GIoIcu5jwv5SQzdOynKDdO97zPi6g2oZTrqI6w';
const LOG_TAB = 'Activity Log';
const DELETED_TAB = 'Deleted Leads';
const DELETED_HEADERS = ['Deleted At','Deleted By','Original Tab','Business Name','Profession','City','Area','Phone Number','WhatsApp','Instagram Handle','Social Media Link','Email','Website URL','Website Problem','Google Maps URL','Address','Google Place ID','Call Status','Call Notes','Lead Stage','Follow-up Date & Time','Deal Amount','Deal Currency','Payment Status','Amount Paid','Deal Sealed','Client Onboarded','Contacted','Last Contacted'];
const EXCLUDED_TABS = ['Archive - Mixed Leads', 'Private Email Leads', DELETED_TAB, LOG_TAB];
const EDIT_FIELDS = ['Call Notes','Call Status','Follow-up Date & Time','Lead Stage','Deal Sealed','Client Onboarded','Deal Amount','Deal Currency','Payment Status','Amount Paid','Deal Sealed Date'];
const LOG_HEADERS = ['Timestamp','User Email','User ID','Action','Business Name','Lead Tab','Google Place ID','Changed Fields','Before','After'];

function doGet(e) {
  const callback = String(e.parameter.callback || '');
  if (!/^[A-Za-z_$][\w$]*$/.test(callback)) return ContentService.createTextOutput('Invalid callback');
  try {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const tabs = ss.getSheets().filter(s => !s.isSheetHidden() && !EXCLUDED_TABS.includes(s.getName())).map(s => ({
      title: s.getName(), sheetId: s.getSheetId(), values: s.getDataRange().getDisplayValues()
    }));
    const logSheet = ss.getSheetByName(LOG_TAB);
    if (!logSheet) throw new Error('Activity Log tab is missing');
    const payload = {ok:true,tabs,logs:logSheet.getDataRange().getDisplayValues()};
    return ContentService.createTextOutput(callback + '(' + JSON.stringify(payload) + ')').setMimeType(ContentService.MimeType.JAVASCRIPT);
  } catch (err) {
    return ContentService.createTextOutput(callback + '(' + JSON.stringify({ok:false,error:String(err.message || err)}) + ')').setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
}

function doPost(e) {
  let result;
  try { result = saveLead_(JSON.parse(e.parameter.payload || '{}')); }
  catch (err) { result = {ok:false,error:String(err.message || err)}; }
  // The browser submits a normal HTML form into a hidden iframe, avoiding a CORS preflight.
  const message = JSON.stringify({type:'lead-desk-save',requestId:String(e.parameter.requestId || ''),result}).replace(/</g,'\\u003c');
  return HtmlService.createHtmlOutput('<!doctype html><script>top.postMessage(' + message + ',"https://yashvora75.github.io")<\/script>');
}

function saveLead_(request) {
  const actor = String(request.actor || '');
  if (!['Yash','Priyamvada'].includes(actor)) throw new Error('Choose a caller name');
  const tabName = String(request.tab || '');
  if (!tabName || EXCLUDED_TABS.includes(tabName)) throw new Error('Invalid lead tab');
  const ss = SpreadsheetApp.openById(SHEET_ID);
  // A separate lock from the email sender (which holds the script lock for minutes while it sends), so saves are not blocked.
  const lock = LockService.getUserLock();
  lock.waitLock(30000);
  try {
    const sheet = ss.getSheetByName(tabName), logSheet = ss.getSheetByName(LOG_TAB);
    if (!sheet || !logSheet) throw new Error('Sheet tab is missing');
    const rows = sheet.getDataRange().getDisplayValues();
    const headers = rows[0] || [];
    const idIndex = headers.indexOf('Google Place ID');
    const nameIndex = headers.indexOf('Business Name');
    const placeId = String(request.placeId || '');
    const business = String(request.business || '');
    if (!placeId && !business) throw new Error('Lead identity is missing');
    const matches = [];
    for (let i=1;i<rows.length;i++) if (placeId ? rows[i][idIndex] === placeId : rows[i][nameIndex] === business && rows[i][headers.indexOf('Phone Number')] === String(request.phone || '') && rows[i][headers.indexOf('Address')] === String(request.address || '')) matches.push(i);
    if (matches.length !== 1) throw new Error('Lead moved or is duplicated. Refresh and try again.');
    if (request.action === 'delete') {
      // "Delete" removes the lead from the CRM but keeps a full copy on the Deleted Leads tab of the Sheet.
      const source = rows[matches[0]];
      const pick = name => { const i = headers.indexOf(name); return i >= 0 ? source[i] : ''; };
      let deletedSheet = ss.getSheetByName(DELETED_TAB);
      if (!deletedSheet) {
        deletedSheet = ss.insertSheet(DELETED_TAB);
        deletedSheet.getRange(1, 1, 1, DELETED_HEADERS.length).setValues([DELETED_HEADERS]).setFontWeight('bold');
        deletedSheet.setFrozenRows(1);
      }
      const stamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
      const copy = DELETED_HEADERS.map(name => name === 'Deleted At' ? stamp : name === 'Deleted By' ? actor : name === 'Original Tab' ? tabName : pick(name));
      deletedSheet.getRange(deletedSheet.getLastRow() + 1, 1, 1, DELETED_HEADERS.length).setNumberFormat('@').setValues([copy]);
      sheet.deleteRow(matches[0] + 1);
      logSheet.appendRow([new Date().toISOString(), actor, '', 'Deleted lead', business, tabName, placeId, '', '', '']);
      SpreadsheetApp.flush();
      return {ok: true, deleted: true};
    }
    const rowIndex = matches[0], changes = request.changes || {};
    const names = Object.keys(changes);
    if (!names.length || names.some(name => !EDIT_FIELDS.includes(name))) throw new Error('Invalid edit fields');
    const before = {}, after = {};
    for (const name of names) {
      let index = headers.indexOf(name);
      if (index < 0) {
        // Older lead tabs were created without the CRM columns; add the column the first time it is edited.
        index = headers.length;
        sheet.getRange(1, index + 1).setValue(name);
        headers.push(name);
      }
      if (String(rows[rowIndex][index] || '') !== String(request.before[name] || '')) throw new Error(name + ' was changed by someone else. Refresh and try again.');
      before[name] = rows[rowIndex][index]; after[name] = String(changes[name]);
    }
    // A missing or empty amount counts as 0 (older tabs have no amount columns, and Number(undefined) is NaN).
    const toAmount_ = value => Number(String(value === undefined || value === null ? '' : value).replace(/,/g, '').trim() || 0);
    const amount = toAmount_('Deal Amount' in after ? after['Deal Amount'] : rows[rowIndex][headers.indexOf('Deal Amount')]);
    const paid = toAmount_('Amount Paid' in after ? after['Amount Paid'] : rows[rowIndex][headers.indexOf('Amount Paid')]);
    if (!Number.isFinite(amount) || !Number.isFinite(paid) || amount < 0 || paid < 0 || paid > amount) throw new Error('Invalid deal amounts');
    if ('Call Status' in after) {
      const called = !['Not called','Not contacted','New','Pending'].includes(after['Call Status']);
      for (const [name,value] of [['Contacted',called],['Last Contacted',called ? Utilities.formatDate(new Date(),Session.getScriptTimeZone(),'yyyy-MM-dd') : '']]) {
        const index = headers.indexOf(name);
        if (index >= 0) { before[name]=rows[rowIndex][index]; after[name]=String(value); }
      }
    }
    const updates = Object.keys(after).map(name => ({name,index:headers.indexOf(name),value:after[name]})).filter(x => x.index >= 0);
    for (const update of updates) {
      const cell = sheet.getRange(rowIndex+1,update.index+1);
      if (update.name === 'Contacted') cell.setValue(update.value === 'true');
      else if (['Deal Amount','Amount Paid'].includes(update.name)) cell.setValue(update.value === '' ? '' : Number(update.value));
      else if (update.name === 'Call Notes') cell.setNumberFormat('@').setValue(update.value);
      else cell.setValue(update.value);
    }
    logSheet.appendRow([new Date().toISOString(),actor,'','Updated lead',business,tabName,placeId,Object.keys(after).join(', '),JSON.stringify(before),JSON.stringify(after)]);
    SpreadsheetApp.flush();
    return {ok:true,row:rowIndex+1,after};
  } finally { lock.releaseLock(); }
}

// ---------------------------------------------------------------------------------------------
// Automatic email to private email-only leads.
// Runs ONLY from a time-driven trigger (see enableAutoSend). It is not reachable from doGet/doPost,
// so nobody with the public web app URL can trigger a send. Nothing sends until you run
// enableAutoSend() yourself; disableAutoSend() stops it at any time.
// ---------------------------------------------------------------------------------------------
const PRIVATE_TAB = 'Private Email Leads';
const SEND_TZ = 'Asia/Kolkata';
const DAILY_EMAIL_LIMIT = 100;   // Gmail also enforces its own rolling 24-hour quota; the lower of the two wins.
const SEND_START_HOUR = 9;       // First email of each day goes out at 09:00 (SEND_TZ) or later.
const SEND_END_HOUR = 19;        // No sending from 19:00 until the next 09:00.
const EMAILS_PER_RUN = 10;       // Each 10-minute run sends at most this many, 20 s apart.
const SEND_GAP_MS = 20000;
// International leads are emailed in their own morning: from INTL_START_HOUR until INTL_END_HOUR, local time.
// Daylight saving is handled automatically. A city that is not listed is treated as an Indian lead (SEND_TZ).
const INTL_START_HOUR = 9;
const INTL_END_HOUR = 12;
// One-off: international leads may be emailed outside their morning window until this moment (Mon 14 Dec 2026, 16:00 UTC),
// at the owner's request. It expires by itself.
const INTL_SEND_OVERRIDE_UNTIL = Date.UTC(2026, 11, 14, 16, 0);
const CITY_TIMEZONES = {
  'new york': 'America/New_York', 'philadelphia': 'America/New_York', 'boston': 'America/New_York',
  'atlanta': 'America/New_York', 'miami': 'America/New_York', 'washington dc': 'America/New_York',
  'chicago': 'America/Chicago', 'houston': 'America/Chicago', 'san antonio': 'America/Chicago',
  'dallas': 'America/Chicago', 'austin': 'America/Chicago', 'denver': 'America/Denver',
  'phoenix': 'America/Phoenix', 'los angeles': 'America/Los_Angeles', 'san diego': 'America/Los_Angeles',
  'san jose': 'America/Los_Angeles', 'san francisco': 'America/Los_Angeles', 'seattle': 'America/Los_Angeles',
  'las vegas': 'America/Los_Angeles',
  'toronto': 'America/Toronto', 'montreal': 'America/Toronto', 'ottawa': 'America/Toronto',
  'mississauga': 'America/Toronto', 'brampton': 'America/Toronto', 'quebec city': 'America/Toronto',
  'hamilton': 'America/Toronto', 'winnipeg': 'America/Winnipeg', 'calgary': 'America/Edmonton',
  'edmonton': 'America/Edmonton', 'vancouver': 'America/Vancouver',
  'dubai': 'Asia/Dubai', 'london': 'Europe/London'
};
const SENDER_NAME = 'Yash Vora';
const ISSUE_TEXT = {
  BAD_SSL: 'a security certificate warning',
  DOMAIN_PARKED: 'a parked domain page',
  HOSTING_EXPIRED: 'a suspended hosting page',
  WEBSITE_DOWN: 'a server error',
  NO_HTTPS: 'a \u201cNot secure\u201d warning in the browser',
  NOT_MOBILE_FRIENDLY: 'a layout that is hard to use on a phone'
};
const PORTFOLIO_LINKS = [
  'https://yashvora75.github.io/nikhil-demo/', 'https://vistaarapaar.com/', 'https://deltazen.co.in/',
  'https://antraasilver.com/', 'https://yashvora75.github.io/ga-demands/', 'https://brillbrainsconsultants.com/'
];

function enableAutoSend() {
  disableAutoSend();
  ScriptApp.newTrigger('sendQueuedEmails').timeBased().everyMinutes(10).create();
  PropertiesService.getScriptProperties().setProperty('AUTO_SEND', 'on');
  Logger.log('Automatic sending is ON: up to ' + DAILY_EMAIL_LIMIT + ' emails a day, between ' + SEND_START_HOUR + ':00 and ' + SEND_END_HOUR + ':00 ' + SEND_TZ + '.');
}

function disableAutoSend() {
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'sendQueuedEmails').forEach(t => ScriptApp.deleteTrigger(t));
  PropertiesService.getScriptProperties().setProperty('AUTO_SEND', 'off');
  Logger.log('Automatic sending is OFF.');
}

function sendTestToMe() {
  const me = Session.getActiveUser().getEmail();
  const mail = buildEmail_({business: 'Sample Business', website: 'https://example.com', problem: 'BAD_SSL'});
  GmailApp.sendEmail(me, '[Test] ' + mail.subject, mail.body, {name: SENDER_NAME, htmlBody: mail.html});
  Logger.log('Test email sent to ' + me);
}

function emailQueueSummary() {
  const sheet = SpreadsheetApp.openById(SHEET_ID).getSheetByName(PRIVATE_TAB);
  if (!sheet) { Logger.log('No Private Email Leads tab yet.'); return; }
  const rows = sheet.getDataRange().getDisplayValues();
  const col = emailColumns_(rows[0]);
  const counts = {};
  rows.slice(1).forEach(r => { const k = r[col['Email Status']] || 'queued'; counts[k] = (counts[k] || 0) + 1; });
  Logger.log(JSON.stringify(counts) + ' | remaining Gmail quota today: ' + MailApp.getRemainingDailyQuota());
}

function emailColumns_(header) {
  const col = {};
  ['Business Name', 'Email', 'Website URL', 'Website Problem', 'Email Status', 'Sent At', 'Thread ID', 'Last Error'].forEach(name => {
    col[name] = header.indexOf(name);
    if (col[name] < 0) throw new Error('Private Email Leads is missing the "' + name + '" column.');
  });
  col['City'] = header.indexOf('City');   // optional: tells us the lead's time zone
  return col;
}

function buildEmail_(lead) {
  const issue = ISSUE_TEXT[lead.problem] || 'a problem';
  const body = 'Hi ' + lead.business + ' team,\n\n' +
    'When I checked ' + lead.website + ', it showed ' + issue + '. I help businesses fix website issues and make it easier for customers to get in touch.\n\n' +
    'A few websites we\u2019ve built:\n' + PORTFOLIO_LINKS.join('\n') + '\n\n' +
    'Would you like me to share a suggested next step?\n\n' +
    'Best Regards,\nYash Vora\nPAP Web Solutions\n\n' +
    'If this isn\u2019t relevant, just reply "no" and I won\u2019t email you again.';
  const subject = 'Quick question about your website';
  return {subject: subject, body: body, html: brandedHtml_(subject, body, Session.getActiveUser().getEmail())};
}

// Same branded layout as the local CRM (pap-crm/app.py branded_email_html): navy header, orange borders,
// portfolio box and "Reply to Yash" button.
const PORTFOLIO_NAMES = {
  'https://vistaarapaar.com': 'Vistaar Apaar',
  'https://deltazen.co.in': 'Deltazen',
  'https://antraasilver.com': 'Antraa Silver',
  'https://brillbrainsconsultants.com': 'Brill Brains Consultants',
  'https://yashvora75.github.io/nikhil-demo': 'Fair Formula Cosmetics',
  'https://yashvora75.github.io/ga-demands': 'GA Demands'
};

function esc_(t) {
  return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function linkify_(line) {
  let out = '', end = 0, m;
  const re = /https?:\/\/[^\s<>"]+/gi;
  while ((m = re.exec(line)) !== null) {
    const url = m[0].replace(/[.,;:!?)]+$/, '');
    out += esc_(line.slice(end, m.index)) + '<a href="' + esc_(url) + '">' + esc_(url) + '</a>' + esc_(m[0].slice(url.length));
    end = m.index + m[0].length;
  }
  return out + esc_(line.slice(end));
}

function brandedHtml_(subject, body, replyAddress) {
  const parts = [];
  let portfolio = [];
  const flush = () => {
    if (portfolio.length) {
      parts.push('<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#100b30;border:2px solid #ff4b16;margin:10px 0">' + portfolio.join('') + '</table>');
      portfolio = [];
    }
  };
  body.split('\n').forEach(line => {
    const url = line.trim().replace(/\/+$/, '');
    if (PORTFOLIO_NAMES[url]) {
      portfolio.push('<tr><td style="padding:14px 16px;border-bottom:1px solid #34294f"><a href="' + esc_(line.trim()) +
        '" style="color:#ffffff;font-weight:bold;text-decoration:none">' + PORTFOLIO_NAMES[url] + ' &#8599;</a></td></tr>');
    } else {
      flush();
      parts.push(linkify_(line) + '<br>\n');
    }
  });
  flush();
  const content = parts.join('').replace(/(Best Regards,<br>\n)(Yash Vora)(<br>\nPAP Web Solutions)/, '$1<strong>$2</strong>$3');
  const reply = esc_('mailto:' + replyAddress + '?subject=' + encodeURIComponent('Re: ' + subject));
  return '<html lang="en"><body style="margin:0;font-family:Arial,sans-serif;color:#17122e;background:#f4f3f8">' +
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:20px 12px">' +
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:#fff">' +
    '<tr><td align="center" style="background:#100b30;color:#fff;border-bottom:6px solid #ff4b16;padding:30px 12px">' +
    '<table role="presentation" cellspacing="0" cellpadding="0"><tr>' +
    '<td valign="middle" style="padding-right:14px;font-family:Arial,sans-serif;font-size:50px;line-height:1;font-weight:900;white-space:nowrap;color:#ff4b16">P<span style="color:#fff">A</span>P</td>' +
    '<td valign="middle" style="border-left:5px solid #ff4b16;padding-left:14px;font-family:Arial,sans-serif;font-size:18px;line-height:1.2;font-weight:bold;letter-spacing:1px;color:#fff">DIGITAL<br><span style="color:#ff4b16">MEDIA</span></td>' +
    '</tr></table></td></tr>' +
    '<tr><td style="padding:26px;font-size:16px;line-height:1.6"><h1 style="font-size:25px;line-height:1.25;margin:0 0 20px">' + esc_(subject) + '</h1>' +
    content +
    '<table role="presentation" cellspacing="0" cellpadding="0" style="margin-top:20px"><tr><td style="background:#ff4b16;border-radius:5px"><a href="' + reply +
    '" style="display:inline-block;padding:12px 18px;color:#100b30;text-decoration:none;font-weight:bold">Reply to Yash</a></td></tr></table>' +
    '</td></tr></table></td></tr></table></body></html>';
}

function sendQueuedEmails() {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('AUTO_SEND') !== 'on') return;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return;
  try {
    const sheet = SpreadsheetApp.openById(SHEET_ID).getSheetByName(PRIVATE_TAB);
    if (!sheet) return;
    checkRepliesAndBounces_(sheet, props);
    const now = new Date();

    const rows = sheet.getDataRange().getDisplayValues();
    const col = emailColumns_(rows[0]);
    const today = Utilities.formatDate(now, SEND_TZ, 'yyyy-MM-dd');
    const alreadyEmailed = new Set();
    let sentToday = 0;
    rows.slice(1).forEach(r => {
      if (r[col['Email Status']]) alreadyEmailed.add(r[col['Email']].trim().toLowerCase());
      if (r[col['Sent At']].indexOf(today) === 0) sentToday++;
    });
    let allowance = Math.min(DAILY_EMAIL_LIMIT - sentToday, MailApp.getRemainingDailyQuota() - 5, EMAILS_PER_RUN);
    for (let i = 1; i < rows.length && allowance > 0; i++) {
      const r = rows[i];
      const email = r[col['Email']].trim().toLowerCase();
      if (r[col['Email Status']] || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || alreadyEmailed.has(email)) continue;
      // Each lead is only emailed inside its own morning window (Indian leads: 09:00-19:00 IST).
      const leadTz = col['City'] >= 0 ? CITY_TIMEZONES[String(r[col['City']] || '').trim().toLowerCase()] : '';
      const leadHour = Number(Utilities.formatDate(now, leadTz || SEND_TZ, 'H'));
      const startHour = leadTz ? INTL_START_HOUR : SEND_START_HOUR;
      const endHour = leadTz ? INTL_END_HOUR : SEND_END_HOUR;
      if ((leadHour < startHour || leadHour >= endHour) && !(leadTz && now.getTime() < INTL_SEND_OVERRIDE_UNTIL)) continue;
      // International leads are not emailed on their local Saturday or Sunday.
      if (leadTz && Number(Utilities.formatDate(now, leadTz, 'u')) >= 6) continue;
      const rowNumber = i + 1;
      const statusRange = sheet.getRange(rowNumber, col['Email Status'] + 1, 1, 4);
      try {
        // Re-check the site right before emailing; skip the lead if the problem has since been fixed.
        const fixed = websiteFixedNow_(r[col['Website URL']], r[col['Website Problem']]);
        if (fixed) { statusRange.setValues([['resolved', '', '', 'Not emailed: ' + fixed]]); continue; }
        const mail = buildEmail_({business: r[col['Business Name']], website: r[col['Website URL']], problem: r[col['Website Problem']]});
        GmailApp.sendEmail(email, mail.subject, mail.body, {name: SENDER_NAME, htmlBody: mail.html});
        const found = GmailApp.search('in:sent to:' + email + ' newer_than:1d', 0, 1);
        statusRange.setValues([['sent', "'" + Utilities.formatDate(new Date(), SEND_TZ, 'yyyy-MM-dd HH:mm:ss'), found.length ? found[0].getId() : '', '']]);
        alreadyEmailed.add(email);
        allowance--;
        if (allowance > 0) Utilities.sleep(SEND_GAP_MS);
      } catch (err) {
        statusRange.setValues([['error', '', '', String(err.message || err).slice(0, 200)]]);
        if (/quota|limit/i.test(String(err.message || err))) break;
      }
    }
  } finally {
    lock.releaseLock();
  }
}

// Returns a short reason when the reported website problem no longer exists, or '' when it still does or
// when the check is not certain (blocked, timed out): in those cases the lead is emailed as before.
const BROKEN_PAGE_PHRASES_ = ['account suspended', 'this account has been suspended', 'hosting expired', 'domain suspended', 'website suspended',
  'site suspended', 'this site has been suspended', 'default web site page', 'apache2 ubuntu default page', 'plesk default page',
  'cgi-sys/suspendedpage.cgi', 'bandwidth limit exceeded', 'this domain is for sale', 'this domain may be for sale', 'this domain is parked'];
function websiteFixedNow_(url, problem) {
  url = String(url || '').trim();
  problem = String(problem || '').toUpperCase();
  if (!url) return '';
  if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
  const secure = url.replace(/^http:\/\//i, 'https://');
  const target = (problem === 'NO_HTTPS' || problem === 'BAD_SSL') ? secure : url;
  try {
    const res = UrlFetchApp.fetch(target, {muteHttpExceptions: true, followRedirects: true, validateHttpsCertificates: true});
    if (res.getResponseCode() >= 400) return '';
    const html = res.getContentText().slice(0, 300000).toLowerCase();
    const broken = BROKEN_PAGE_PHRASES_.some(p => html.indexOf(p) >= 0);
    if (problem === 'BAD_SSL' || problem === 'NO_HTTPS') return 'https now works';
    if (problem === 'WEBSITE_DOWN') return broken ? '' : 'the site loads again';
    if (problem === 'HOSTING_EXPIRED' || problem === 'DOMAIN_PARKED') return !broken && html.length > 1500 ? 'the site is live again' : '';
    if (problem === 'NOT_MOBILE_FRIENDLY') return /<meta[^>]+name\s*=\s*["']?viewport/i.test(html) ? 'the page now has a mobile layout' : '';
  } catch (err) { /* unreachable or certificate error: the problem is still there */ }
  return '';
}

// Every 10 minutes: stop treating a lead as "sent" if they replied or the address bounced.
function checkRepliesAndBounces_(sheet, props) {
  const last = Number(props.getProperty('LAST_REPLY_CHECK') || 0);
  if (Date.now() - last < 9 * 60 * 1000) return;
  props.setProperty('LAST_REPLY_CHECK', String(Date.now()));
  const rows = sheet.getDataRange().getDisplayValues();
  const col = emailColumns_(rows[0]);
  const me = Session.getActiveUser().getEmail().toLowerCase();
  let checked = 0;
  for (let i = 1; i < rows.length && checked < 150; i++) {
    const r = rows[i];
    if (r[col['Email Status']] !== 'sent' || !r[col['Thread ID']]) continue;
    checked++;
    try {
      const thread = GmailApp.getThreadById(r[col['Thread ID']]);
      if (!thread || thread.getMessageCount() < 2) continue;
      const others = thread.getMessages().map(m => m.getFrom().toLowerCase()).filter(from => from.indexOf(me) < 0);
      if (!others.length) continue;
      const bounced = others.some(from => /mailer-daemon|postmaster/.test(from));
      sheet.getRange(i + 1, col['Email Status'] + 1, 1, 1).setValue(bounced ? 'bounced' : 'replied');
      if (bounced) sheet.getRange(i + 1, col['Last Error'] + 1).setValue('Address not found / rejected by the mail server');
    } catch (err) { /* thread unavailable: leave as sent */ }
  }
}
