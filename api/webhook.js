// api/webhook.js — Signal gate + forward + single canonical event log
// v2.13 (Dec 16 2026): AN ALERT WITH NO ACTION IS LOGGED AS "ignored" (reason missing_action) AND NEVER FORWARDED. Empty tests and typos stop here.
//   Unknown actions are NOT blocked (an exit worded differently must never be trapped). Everything else is unchanged from v2.12.
// v2.12 (Dec 16 2026): (1) FRIDAY CLOSED FROM 08:30 ET: Thursday-night Asian still runs to 08:30 Friday, then no entries until Monday 18:00 ET.
//   (2) STORED NOGO NEEDS AN END TIME: a saved NOGO with no end time is ignored, so a stale flag can never block a session.
//   (3) OPTIONAL PASSWORD: if WEBHOOK_KEY is set, the alert URL must end with &key=THAT_VALUE.
//   (4) CALENDAR EXPIRY FLAG: after the last date in api/_calendar.js every logged event carries calendarExpired: true.
//   Exits always pass. Nothing else changed.
// v2.11 (Dec 8 2026): DIAGNOSTIC timing fields on events (timing.cold, timing.startedAt, ghostMs). No behavior change.
// v2.10 (Dec 6 2026): SUNDAY AND MONDAY-BEFORE-18:00-ET ENTRIES CLOSED. First entries of the week are Monday 18:00 ET (the Tuesday session). Exits always pass.
// v2.9 (Dec 2 2026): ADDS THE SIL ROUTE (?hammer=sil4) for micro silver. Alert-only like the others: logged for the board, forwarded to
//   Ghost only if GHOST_WEBHOOK_SIL4 is set (put the SIL alert's current Ghost URL there). MCL was dropped from the board on Dec 2; its route is left
//   in place so Ghost keeps logging it if its alert stays on. Gates and every other route are unchanged.
// v2.8 (Dec 1 2026): ADDS THE MCL ROUTE (?hammer=mcl4, the engine tag the MCL alert already sends). Crude is alert-only like
//   the others: logged for the board, forwarded to Ghost only if GHOST_WEBHOOK_MCL4 is set (put the MCL alert's current Ghost
//   URL there so Ghost keeps logging it). Gates, replies and every other route are unchanged. MGC route is left in place but unused.
// v2.7 (Nov 23 2026): FASTER REPLY TO TRADINGVIEW. The reply now goes out as soon as the accepted row is logged; the Ghost
//   forward finishes in the background (cap 1.5 s). Fixes the "request took too long" timeout seen on the Nov 23 MES exit.
// v2.6 (Nov 22 2026): STALE GO/NO-GO FIX. A NOGO state saved Saturday ("Between sessions - WEEKEND", no end time) stayed
//   active forever and dropped the Sunday MES and MNQ entries as news_buffer while their exits passed. A state with no
//   end time is now ignored when its session label differs from the live session or it is a "Between sessions" marker.
//   News blocks (they have an end time) and a manual NOGO for the current session still work. Session windows are
//   still enforced by getSessionInfo. (Superseded by v2.12: a state with no end time is now always ignored.)
// v2.5 (Nov 19 2026): NY SESSION GATE ENDS 15:30 ET (was 15:00). The MES strategy window runs 0830-1530 ET,
//   so an MES entry at 15:12 ET was dropped here as outside_session while its exit passed, leaving an
//   orphan exit. Only NY_END changed. Each ticker's own strategy window still controls its trading.
// v2.4 (Oct 28 2026): ANSWER TRADINGVIEW WITHIN ITS ~3 s LIMIT. TradingView drops a webhook that
//   takes longer than about 3 s and logs "request took too long" (one MES exit on Oct 27, though
//   Ghost did receive it). The handler used to wait for Ghost to answer and for the follow-up
//   event write before replying. Now the order goes to Ghost exactly as before (never aborted),
//   but the reply to TradingView is sent after at most RESPONSE_BUDGET_MS; the Ghost call and the
//   final "forwarded" / "forward_failed" event finish in the background through Vercel's
//   waitUntil. If waitUntil is not available the handler waits exactly as v2.3 did, so nothing
//   can be lost. The stored-state read has a 1.2 s cap and fails open as before, and the two
//   event-log commands run together instead of one after the other. Gates are unchanged.
// v2.3 (Oct 28 2026): NEWS GATE NO LONGER DEPENDS ON POLLING. Entries are checked against the
//   shared red-folder calendar (api/_calendar.js) at alert time: no entry from 15 min before to
//   15 min after any high-impact release. Before, the gate only read a status that /api/gonogo
//   wrote when the dashboard tab happened to poll it, so with no tab open nothing ever blocked.
//   The stored GO/NO-GO state (manual NOGO, schedule block) is still honored after this check.
//   Dropped entries are logged as status "dropped", reason "news_buffer", with the event name.
//   Exits are still exempt. Requires api/_calendar.js to be deployed alongside.
// v2.2 (Oct 24 2026): EXIT ALERTS ALWAYS PASS. The session and news gates now apply to
//   ENTRIES only. Before, an exit alert that arrived during a news buffer (or outside the
//   session window) was dropped, so Ghost never saw it and the dashboard showed an orphaned
//   entry. An exit that passes outside the session window is logged with gateBypassed. The
//   news state is not even read for exits, so closing is never delayed. Entries are gated
//   exactly as before.
// v2.1 (Oct 21 2026): adds the mgc4 route (gold, alert-only until its Ghost URL is set),
//   retires the MGC position lock, and sends to Ghost in parallel with the event log.
// v2.0 (Jul 23 2026) — CLEAN REWRITE
//
// This file has exactly ONE job now: decide whether a signal is allowed
// through (session / GO-NO-GO / MGC lock), forward it to Ghost, and write
// ONE event record describing what happened. Nothing else reads or writes
// trade data through any other path — /api/events.js is the only other
// file that touches the "events" list, and it only READS.
//
// Every prior version of this file mixed logging in with forwarding, which
// meant trade tracking silently depended on Ghost being reachable. That
// dependency is now gone: the event is written regardless of what happens
// with Ghost, and the Ghost outcome is itself just a field on the event.
//
// TradingView webhook URL (set in all alerts):
//   https://YOUR-PROJECT.vercel.app/api/webhook?hammer=mes15&key=YOUR_WEBHOOK_KEY   (or mnq4 / sil4)
//   (the &key=... part is required only if you set WEBHOOK_KEY in Vercel)
//
// Env vars required:
//   GHOST_WEBHOOK_MES15, GHOST_WEBHOOK_MNQ4, GHOST_WEBHOOK_SIL4 (leave a ticker's URL UNSET for
//   alert-only: signals are still logged but never reach Ghost)
//   KV_REST_API_URL, KV_REST_API_TOKEN
// Optional:
//   WEBHOOK_KEY (password for the alert URL)

import { getNewsBlock, calendarDataThrough } from "./_calendar.js";

const UPSTASH_URL   = () => process.env.KV_REST_API_URL;
const UPSTASH_TOKEN = () => process.env.KV_REST_API_TOKEN;

// Reply to TradingView no later than this many ms after the handler starts (its limit is ~3000).
const RESPONSE_BUDGET_MS = 1500;

// Run a promise to completion after the reply is sent. Uses the same hook @vercel/functions
// uses, read directly so no package is required. Returns false when it is unavailable.
function keepAlive(promise) {
  try {
    const ctx = globalThis[Symbol.for("@vercel/request-context")]?.get?.();
    if (ctx && typeof ctx.waitUntil === "function") { ctx.waitUntil(promise); return true; }
  } catch { /* fall through */ }
  return false;
}

const GHOST_URL_MAP = {
  mes15:  () => process.env.GHOST_WEBHOOK_MES15,
  mnq4:   () => process.env.GHOST_WEBHOOK_MNQ4,
  mgc4:   () => process.env.GHOST_WEBHOOK_MGC4,
  mcl4:   () => process.env.GHOST_WEBHOOK_MCL4,
  sil4:   () => process.env.GHOST_WEBHOOK_SIL4,
};

// v2.1: the gold position lock is retired. With one gold engine the strategy already
// holds one position at a time, and the lock only cleared on an exit alert, so a trade
// that closed inside its own bar (no exit alert) would have blocked every later gold entry.
const MGC_HAMMERS = [];
const VALID_HAMMERS = Object.keys(GHOST_URL_MAP);

function upstashHeaders() {
  return { Authorization: `Bearer ${UPSTASH_TOKEN()}` };
}

function normalizeTicker(raw, hammer) {
  if (hammer === "mcl4") return "MCL1!"; // route tag wins: MCL chart may carry MGC1! in its ticker input
  if (hammer === "sil4") return "SIL1!"; // route tag wins
  if (raw) {
    const t = String(raw).toUpperCase();
    if (t.includes("MES")) return "MES1!";
    if (t.includes("MGC")) return "MGC1!";
    if (t.includes("MNQ")) return "MNQ1!";
    if (t.includes("MCL")) return "MCL1!";
    if (t.includes("SIL")) return "SIL1!";
  }
  if (hammer === "mes15")  return "MES1!";
  if (hammer === "mgc4")   return "MGC1!";
  if (hammer === "mnq4")   return "MNQ1!";
  if (hammer === "mcl4")   return "MCL1!";
  if (hammer === "sil4")   return "SIL1!";
  return "UNKNOWN";
}

// ── SESSION ────────────────────────────────────────────────────────────────
function getSessionInfo() {
  const now  = new Date();
  const et   = new Date(now.toLocaleString("en-US", { timeZone: "America/New_York" }));
  const day  = et.getDay();
  const mins = et.getHours() * 60 + et.getMinutes();
  const NY_START = 8 * 60 + 30, NY_END = 15 * 60 + 30, ASIAN_START = 18 * 60;

  if (day === 6) return { name: "WEEKEND", active: false };
  // v2.10 (Dec 6 2026): NO ENTRIES UNTIL MONDAY NIGHT. Sunday evening and all of Monday before 18:00 ET are closed
  //   (Geo's call). Monday 18:00 ET onward is the Tuesday session and stays open. Exits always pass (v2.2).
  if (day === 0) return { name: "WEEKEND", active: false };
  if (day === 1 && mins < ASIAN_START) return { name: "MONDAY OFF", active: false };
  // v2.12: Friday closed from 08:30 ET (Thursday-night Asian runs to 08:30 Friday). Exits always pass (v2.2).
  if (day === 5 && mins >= NY_START) return { name: "FRIDAY OFF", active: false };
  if (mins >= NY_START && mins < NY_END) return { name: "NY", active: true };
  if (mins >= ASIAN_START || mins < NY_START) return { name: "ASIAN", active: true };
  return { name: "BETWEEN", active: false };
}

// ── GO/NO-GO ───────────────────────────────────────────────────────────────
async function getGoNoGoState() {
  try {
    const res = await fetch(`${UPSTASH_URL()}/get/gonogo_state`, { headers: upstashHeaders(), signal: AbortSignal.timeout(1200) });
    if (!res.ok) return null;
    const data = await res.json();
    return data.result ? JSON.parse(data.result) : null;
  } catch { return null; }
}

// ── MGC POSITION LOCK ──────────────────────────────────────────────────────
async function getMgcLock() {
  try {
    const res = await fetch(`${UPSTASH_URL()}/get/mgc_position_lock`, { headers: upstashHeaders() });
    if (!res.ok) return null;
    const data = await res.json();
    return data.result ? JSON.parse(data.result) : null;
  } catch { return null; }
}
async function setMgcLock(hammer, ticker) {
  try {
    const lock = JSON.stringify({ hammer, ticker, lockedAt: new Date().toISOString() });
    await fetch(`${UPSTASH_URL()}/set/mgc_position_lock/${encodeURIComponent(lock)}`, {
      method: "POST", headers: upstashHeaders(),
    });
  } catch { /* non-critical */ }
}
async function clearMgcLock() {
  try {
    await fetch(`${UPSTASH_URL()}/del/mgc_position_lock`, { method: "POST", headers: upstashHeaders() });
  } catch { /* non-critical */ }
}

// ── THE ONE WRITE PATH ───────────────────────────────────────────────────────
// Every signal that reaches this function — accepted, dropped, blocked,
// forwarded, or failed — produces exactly one record here. This is the
// ONLY place anything is ever written to "events". Cylliniboard's FIFO,
// P&L, orphan cleaner, and scrubber all read this same list via
// /api/events.js — nothing else writes to it, so nothing can disagree
// about what happened.
async function writeEvent(record) {
  try {
    const value = JSON.stringify({ ...record, loggedAt: new Date().toISOString() });
    await Promise.all([
      fetch(`${UPSTASH_URL()}/lpush/events/${encodeURIComponent(value)}`, { method: "POST", headers: upstashHeaders() }),
      fetch(`${UPSTASH_URL()}/ltrim/events/0/999`, { method: "POST", headers: upstashHeaders() }),
    ]);
  } catch (err) {
    console.error("[webhook] writeEvent failed:", err.message);
  }
}

// v2.11 timing (diagnostic only, changes no behavior): each event now carries timing.cold (true when this serverless
// instance had just started, i.e. a cold start), timing.startedAt (when the handler began), and the forwarded row adds
// ghostMs (how long Ghost took to answer). Compare timing.startedAt with TradingView's alert-log time to split the
// TradingView-to-webhook delay into TradingView's part and ours.
let __warm = false;

// ── MAIN HANDLER ─────────────────────────────────────────────────────────────
export default async function handler(req, res) {
  const t0 = Date.now();
  const cold = !__warm; __warm = true;
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  // v2.12: optional password. Active only when WEBHOOK_KEY is set in Vercel. Alert URLs then need &key=THAT_VALUE.
  if (process.env.WEBHOOK_KEY && req.query.key !== process.env.WEBHOOK_KEY) {
    return res.status(401).json({ error: "unauthorized" });
  }

  const hammer = (req.query.hammer || "").toLowerCase();

  if (!VALID_HAMMERS.includes(hammer)) {
    // Log it anyway — an unknown hammer hitting this endpoint is itself
    // useful information (a misconfigured alert), not something to lose.
    await writeEvent({ status: "invalid_hammer", hammer: hammer || null });
    return res.status(200).json({ status: "invalid_hammer", hammer });
  }

  let signal = {};
  try {
    signal = typeof req.body === "string" ? JSON.parse(req.body) : req.body || {};
  } catch {
    await writeEvent({ status: "unparseable_body", hammer, raw: String(req.body).slice(0, 500) });
    return res.status(200).json({ status: "unparseable_body" });
  }

  const ticker  = normalizeTicker(signal.ticker, hammer);
  const action  = String(signal.action || "").toLowerCase().trim();
  const session = getSessionInfo();
  const isMgc   = MGC_HAMMERS.includes(hammer);

  // v2.12: after the calendar's last date, every event carries calendarExpired so a silent no-news-filter period shows in the log.
  const calThrough = calendarDataThrough();
  const calendarExpired = !calThrough || new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" }) > calThrough;
  const base = { hammer, ticker, action, session: session.name, signal, timing: { cold, startedAt: new Date(t0).toISOString() }, ...(calendarExpired ? { calendarExpired: true, calendarThrough: calThrough } : {}) };

  // v2.13: an alert with no action at all is junk (empty test, typo in the alert message). Log it, never forward it.
  if (!action) {
    await writeEvent({ ...base, status: "ignored", reason: "missing_action" });
    return res.status(200).json({ status: "ignored", reason: "missing_action" });
  }

  // ── GATE 1: session ────────────────────────────────────────────────────
  const isExit = action === "exit";
  if (!session.active && !isExit) {
    await writeEvent({ ...base, status: "dropped", reason: "outside_session" });
    return res.status(200).json({ status: "dropped", reason: "outside_session" });
  }

  // ── GATE 2: GO/NO-GO ───────────────────────────────────────────────────
  // Exits skip this gate: an open position must always be able to close.
  if (!isExit) {
    // v2.3: evaluate the news window right here (local data, no network, cannot fail open).
    const news = getNewsBlock();
    if (news) {
      await writeEvent({ ...base, status: "dropped", reason: "news_buffer", newsEvent: news.eventName, newsTime: news.eventTime, newsUntil: news.until, gateSource: "calendar_live" });
      return res.status(200).json({ status: "dropped", reason: "news_buffer", event: news.eventName });
    }
    const gng = await getGoNoGoState();
    if (gng?.status === "NOGO") {
      // v2.12: a stored NOGO counts only while it has an end time still in the future. No end time = ignored.
      const stillActive = gng.until ? Date.now() < new Date(gng.until).getTime() : false;
      if (stillActive) {
        await writeEvent({ ...base, status: "dropped", reason: "news_buffer", gngState: gng });
        return res.status(200).json({ status: "dropped", reason: "news_buffer" });
      }
    }
  }

  // ── GATE 3: MGC position lock ─────────────────────────────────────────
  if (isMgc) {
    if (action === "exit") {
      await clearMgcLock();
    } else {
      const lock = await getMgcLock();
      if (lock) {
        await writeEvent({ ...base, status: "blocked", reason: "mgc_position_open", lock });
        return res.status(200).json({ status: "blocked", reason: "mgc_position_open" });
      }
      await setMgcLock(hammer, ticker);
    }
  }

  // ── ACCEPTED — log it, and send to Ghost at the same time (v2.1) ───────────
  // The log write used to finish before Ghost was contacted. Now both start together,
  // so logging never delays an order. The Ghost outcome is still recorded afterwards.
  const ghostUrl = GHOST_URL_MAP[hammer]();
  const logAccepted = writeEvent({ ...base, status: "accepted", ...(isExit && !session.active ? { gateBypassed: "outside_session" } : {}) });

  if (!ghostUrl) {
    await logAccepted;
    await writeEvent({ ...base, status: "forward_skipped", reason: "no_ghost_url_configured" });
    return res.status(200).json({ status: "accepted", forwarded: false, reason: "no_ghost_url" });
  }

  let ghostRes = null, ghostErr = null, ghostMs = null;
  const fwdStart = Date.now();
  const forward = fetch(ghostUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(signal),
  }).then(r => { ghostRes = r; ghostMs = Date.now() - fwdStart; }).catch(e => { ghostErr = e; });

  // Everything that must happen after the order is sent: wait for Ghost's answer, then record it.
  const finish = (async () => {
    try {
      await Promise.all([logAccepted, forward]);
      if (ghostErr) {
        await writeEvent({ ...base, status: "forward_failed", error: ghostErr.message });
        return { status: "accepted", forwarded: false, error: "ghost_unreachable" };
      }
      await writeEvent({ ...base, status: "forwarded", ghostStatus: ghostRes.status, ghostMs });
      return { status: "accepted", forwarded: true, ghostStatus: ghostRes.status };
    } catch (err) {
      return { status: "accepted", forwarded: "unknown", error: String(err && err.message || err) };
    }
  })();

  // If the platform can finish work after the reply, answer within TradingView's limit and let
  // the rest complete in the background. If it cannot, wait for everything (v2.3 behavior).
  if (!keepAlive(finish)) return res.status(200).json(await finish);

  // v2.7: reply as soon as the accepted row is logged (capped at RESPONSE_BUDGET_MS). The Ghost forward and
  // its log row keep running in the background. Before, the reply waited for Ghost too, which put it right at
  // TradingView's 3 s limit: the Nov 23 00:58 ET exit was processed and forwarded but TradingView reported a timeout.
  let timer;
  const budget = Math.max(200, RESPONSE_BUDGET_MS - (Date.now() - t0));
  const cap = new Promise(resolve => { timer = setTimeout(resolve, budget); });
  try { await Promise.race([logAccepted, cap]); } catch { /* log failure is already handled inside writeEvent */ }
  clearTimeout(timer);
  return res.status(200).json({ status: "accepted", forwarded: "pending", note: "ghost call finishing in background" });
}
