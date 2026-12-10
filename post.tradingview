// POST /api/tradingview?key=GATE_SECRET   <- point the TradingView alert here
const { randomUUID } = require('crypto');
const config = require('../lib/config');
const calendar = require('../lib/events.json');
const { evaluate } = require('../lib/gate');
const { pushLog } = require('../lib/store');

let waitUntil = null;
try { waitUntil = require('@vercel/functions').waitUntil; } catch (_) { /* local dev */ }

async function readRaw(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return Buffer.concat(chunks).toString('utf8');
}

async function forwardToGhost(raw, contentType, isExit) {
  const once = async () => {
    try {
      const r = await fetch(process.env.GHOST_WEBHOOK_URL, {
        method: 'POST', headers: { 'content-type': contentType }, body: raw,
        signal: AbortSignal.timeout(7000),
      });
      return { ok: r.ok, http: r.status };
    } catch (e) { return { ok: false, http: null, error: e.message }; }
  };
  let res = await once();
  // Exits get one retry: a stuck open position is worse than a duplicate close.
  // Entries are NOT retried (a duplicate entry would double the position).
  if (!res.ok && isExit) res = await once();
  return res;
}

async function handler(req, res) {
  const received = new Date();
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'POST only' });

  const url = new URL(req.url, 'http://x');
  if (!process.env.GATE_SECRET || url.searchParams.get('key') !== process.env.GATE_SECRET) {
    console.warn('rejected: bad or missing key');
    return res.status(401).json({ ok: false, error: 'unauthorized' });
  }

  // Raw body, untouched, so Ghost receives exactly what TradingView sent.
  const raw = await readRaw(req);
  const contentType = req.headers['content-type'] || 'text/plain';

  // Test-only clock override (send-test.js). Ignored unless ALLOW_TEST_TIME=true.
  let now = received, testNow = null;
  const hdr = req.headers['x-test-now'];
  if (hdr && process.env.ALLOW_TEST_TIME === 'true' && !Number.isNaN(Date.parse(hdr))) {
    now = testNow = new Date(hdr);
  }

  // ---- GATE ERRORS FAIL OPEN, ON PURPOSE ----
  // Ghost has its own on/off toggles and this gate is an extra filter. If the
  // gate itself breaks, the worst case should be "an out-of-hours entry got
  // through", not "an exit was blocked and a position is stuck open" or "the
  // whole strategy silently went dead". Every fail-open is logged with a
  // warning so it shows on the dashboard.
  let d;
  try {
    d = evaluate({ raw, now, config, calendar });
  } catch (e) {
    d = { decision: 'pass', kind: 'unknown', ticker: 'UNKNOWN', action: null, ny_time: null,
      session: 'unknown', reason: `gate error, failed OPEN: ${e.message}`, warnings: ['gate error'] };
  }

  const id = randomUUID().slice(0, 8);
  const base = {
    id, ts: received.toISOString(), ny_time: d.ny_time, session: d.session,
    kind: d.kind, ticker: d.ticker, action: d.action, raw: raw.slice(0, 4000),
    ...(testNow ? { test_now: testNow.toISOString() } : {}),
    ...(d.warnings.length ? { warnings: d.warnings } : {}),
  };
  const forwardOn = process.env.FORWARD_ENABLED === 'true' && !!process.env.GHOST_WEBHOOK_URL;

  // Everything slow happens here, after the reply to TradingView.
  const work = (async () => {
    if (d.decision === 'drop') {
      await pushLog({ ...base, status: 'dropped', reason: d.reason }); // never a silent drop
      return;
    }
    if (!forwardOn) {
      await pushLog({ ...base, status: 'accepted', reason: `${d.reason} | ALERT-ONLY: not forwarded to Ghost` });
      return;
    }
    const [, fwd] = await Promise.all([
      pushLog({ ...base, status: 'accepted', reason: d.reason }),
      forwardToGhost(raw, contentType, d.kind === 'exit'),
    ]);
    await pushLog({
      ...base, ts: new Date().toISOString(),
      status: fwd.ok ? 'forwarded' : 'forward_failed',
      reason: fwd.ok ? `${d.reason} | Ghost HTTP ${fwd.http}` : `Ghost ${fwd.http ?? fwd.error}`,
      ghost_http: fwd.http,
    });
  })().catch((e) => console.error('background work failed', e));

  const reply = { ok: true, id, decision: d.decision === 'drop' ? 'dropped' : 'accepted', reason: d.reason };

  if (waitUntil) {
    res.status(200).json(reply);   // reply instantly...
    waitUntil(work);               // ...and keep working after the response
  } else {
    // No background support: wait, but never longer than ~2s so TradingView doesn't time out.
    await Promise.race([work, new Promise((r) => setTimeout(r, 2000))]);
    res.status(200).json(reply);
  }
}

module.exports = handler;
// Must be set AFTER module.exports is assigned. Disables body parsing.
module.exports.config = { api: { bodyParser: false } };
