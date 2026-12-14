// Lead tracking: which ad, post or link brought each visitor, and what they did next.
//
// Every tracked link carries ?src=<name> (for example /menu?src=meta-ad). The site remembers that
// source in a first-party cookie for 30 days, logs the visit, logs each WhatsApp tap, and stamps
// website orders with it. WhatsApp sales that Sweet Desire confirms in chat are recorded by hand
// in the admin, so the report covers both ways of ordering.
//
// Events are appended to data/events.jsonl, one JSON object per line. The format is deliberately
// plain so a future multi-client hub can import it as is (see /admin/leads.csv).

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const FILE = path.join(__dirname, '..', 'data', 'events.jsonl');
const COOKIE_SRC = 'sd_src';
const COOKIE_VID = 'sd_vid';
const MAX_AGE = 30 * 24 * 3600; // seconds

// Ready-made links for the admin page. Any other ?src= value works too.
const PRESETS = [
  ['ig-bio', 'Instagram bio link'],
  ['ig-post', 'Instagram post or carousel caption'],
  ['ig-story', 'Instagram story link sticker'],
  ['meta-ad', 'Meta ads (Instagram and Facebook)'],
  ['google-ad', 'Google ads'],
  ['whatsapp-status', 'WhatsApp status or forwards'],
  ['society', 'Society stall or flyer QR code'],
  ['office', 'Office or corporate outreach'],
];

const clean = (v) => String(v || '').toLowerCase().trim().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32);

// Works out the source from a landing URL. Our own ?src= wins, then UTM tags, then the click IDs
// that Google and Meta add to ad links automatically.
function sourceFromQuery(q) {
  if (q.src) return clean(q.src);
  if (q.utm_source) return clean([q.utm_source, q.utm_medium].filter(Boolean).join('-'));
  if (q.gclid || q.gbraid || q.wbraid) return 'google-ad';
  if (q.fbclid) return 'meta';
  return '';
}

function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function append(event) {
  const line = JSON.stringify({ at: new Date().toISOString(), ...event }) + '\n';
  fs.appendFile(FILE, line, (err) => err && console.error('Could not log lead event:', err.message));
}

function readAll() {
  let text = '';
  try {
    text = fs.readFileSync(FILE, 'utf8');
  } catch {
    return [];
  }
  const out = [];
  for (const line of text.split('\n')) {
    if (!line) continue;
    try {
      out.push(JSON.parse(line));
    } catch {}
  }
  return out;
}

// A page refresh or a second tap within a short window should not count twice.
const recent = new Map();
function seenRecently(key, ms) {
  const now = Date.now();
  if (recent.size > 20000) for (const [k, t] of recent) if (now - t > 3600e3) recent.delete(k);
  const last = recent.get(key);
  recent.set(key, now);
  return last && now - last < ms;
}

const BOT = /bot|crawl|spider|slurp|facebookexternalhit|preview|monitor|curl|wget|python|headless/i;

// Express middleware: sets res.locals.source and res.locals.visitor, and logs tracked landings.
function middleware(req, res, next) {
  const cookies = parseCookies(req.get('cookie'));
  const secure = req.secure ? '; Secure' : '';
  let vid = /^[a-f0-9]{16}$/.test(cookies[COOKIE_VID] || '') ? cookies[COOKIE_VID] : '';
  const set = [];
  if (!vid) {
    vid = crypto.randomBytes(8).toString('hex');
    set.push(`${COOKIE_VID}=${vid}; Max-Age=${MAX_AGE * 12}; Path=/; SameSite=Lax${secure}`);
  }
  let source = clean(cookies[COOKIE_SRC]) || '';
  const landed = req.method === 'GET' ? sourceFromQuery(req.query) : '';
  if (landed) {
    source = landed;
    set.push(`${COOKIE_SRC}=${landed}; Max-Age=${MAX_AGE}; Path=/; SameSite=Lax${secure}`);
    if (!BOT.test(req.get('user-agent') || '') && !seenRecently(`v:${vid}:${landed}`, 30 * 60e3)) {
      append({ type: 'visit', src: landed, vid, page: req.path, campaign: clean(req.query.utm_campaign) || undefined });
    }
  }
  if (set.length) res.append('Set-Cookie', set);
  res.locals.source = source || 'direct';
  res.locals.visitor = vid;
  next();
}

// The tag added to WhatsApp messages, so Sweet Desire can see in the chat where a lead came from.
const refTag = (source) => (source && source !== 'direct' ? `Ref: ${source.toUpperCase()}` : '');

function logTap(req, res) {
  const vid = res.locals.visitor;
  if (BOT.test(req.get('user-agent') || '') || seenRecently(`t:${vid}:${req.body.page}:${req.body.item}`, 10e3)) return;
  append({ type: 'wa_tap', src: res.locals.source, vid, page: String(req.body.page || '').slice(0, 80), item: clean(req.body.item) || undefined });
}

function logManualSale({ src, amount, note, orderRef }) {
  append({ type: 'wa_sale', src: clean(src) || 'direct', amount: Math.max(0, Math.round(Number(amount) || 0)), note: String(note || '').slice(0, 200), orderRef: String(orderRef || '').slice(0, 40) || undefined });
}

// Totals per source for a period. Orders come from the order store, everything else from events.
function report({ days, orders }) {
  const since = days ? Date.now() - days * 864e5 : 0;
  const inRange = (iso) => new Date(iso).getTime() >= since;
  const events = readAll().filter((e) => inRange(e.at));
  const rows = {};
  const row = (src) => (rows[src] ||= { src, visits: 0, visitors: new Set(), taps: 0, tappers: new Set(), siteOrders: 0, siteValue: 0, waSales: 0, waValue: 0 });
  const items = {};
  for (const e of events) {
    const r = row(e.src || 'direct');
    if (e.type === 'visit') { r.visits++; r.visitors.add(e.vid); }
    if (e.type === 'wa_tap') {
      r.taps++; r.tappers.add(e.vid);
      if (e.item) items[e.item] = (items[e.item] || 0) + 1;
    }
    if (e.type === 'wa_sale') { r.waSales++; r.waValue += e.amount || 0; }
  }
  for (const o of orders.filter((o) => inRange(o.createdAt) && o.stage !== 'cancelled')) {
    const counted = o.status === 'paid' || o.manualPayment || o.stage;
    if (!counted) continue;
    const r = row(o.source || 'direct');
    r.siteOrders++;
    r.siteValue += o.total;
  }
  const list = Object.values(rows).map((r) => ({ ...r, visitors: r.visitors.size, tappers: r.tappers.size, sales: r.siteOrders + r.waSales, value: r.siteValue + r.waValue }));
  list.sort((a, b) => (a.src === 'direct') - (b.src === 'direct') || b.value - a.value || b.tappers - a.tappers || b.visitors - a.visitors);
  const sum = (k) => list.reduce((s, r) => s + r[k], 0);
  const tracked = list.filter((r) => r.src !== 'direct');
  const tsum = (k) => tracked.reduce((s, r) => s + r[k], 0);
  return {
    rows: list,
    totals: { visitors: sum('visitors'), tappers: sum('tappers'), sales: sum('sales'), value: sum('value') },
    tracked: { visitors: tsum('visitors'), tappers: tsum('tappers'), sales: tsum('sales'), value: tsum('value') },
    topItems: Object.entries(items).sort((a, b) => b[1] - a[1]).slice(0, 8),
    recentSales: events.filter((e) => e.type === 'wa_sale').reverse().slice(0, 15),
  };
}

function csv() {
  const cols = ['at', 'type', 'src', 'vid', 'page', 'item', 'campaign', 'amount', 'orderRef', 'note'];
  const esc = (v) => (v === undefined || v === null ? '' : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  return [cols.join(','), ...readAll().map((e) => cols.map((c) => esc(e[c])).join(','))].join('\n') + '\n';
}

module.exports = { middleware, refTag, logTap, logManualSale, report, csv, clean, PRESETS };
