// api/events.js — read-only feed for the little dashboard (public/index.html).
// Reads the "events" list that api/webhook.js writes. Never writes anything.
// Needs WEBHOOK_KEY set in Vercel: the dashboard link ends with ?key=THAT_VALUE.
import { getNewsBlock, calendarDataThrough } from "./_calendar.js";

const URL_   = () => process.env.KV_REST_API_URL;
const TOKEN  = () => process.env.KV_REST_API_TOKEN;

// KEEP IN SYNC WITH getSessionInfo() IN api/webhook.js. Used only for the "Right now" panel.
function sessionNow() {
  const et   = new Date(new Date().toLocaleString("en-US", { timeZone: "America/New_York" }));
  const day  = et.getDay();
  const mins = et.getHours() * 60 + et.getMinutes();
  const NY_START = 8 * 60 + 30, NY_END = 15 * 60 + 30, ASIAN_START = 18 * 60;
  const label = et.toLocaleString("en-US", { weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false }) + " ET";
  if (day === 6 || day === 0) return { name: "WEEKEND", active: false, label };
  if (day === 1 && mins < ASIAN_START) return { name: "MONDAY OFF", active: false, label };
  if (day === 5 && mins >= NY_START) return { name: "FRIDAY OFF", active: false, label };
  if (mins >= NY_START && mins < NY_END) return { name: "NY", active: true, label };
  if (mins >= ASIAN_START || mins < NY_START) return { name: "ASIAN", active: true, label };
  return { name: "BETWEEN", active: false, label };
}

async function readEvents(n) {
  const r = await fetch(`${URL_()}/lrange/events/0/${n - 1}`, {
    headers: { Authorization: `Bearer ${TOKEN()}` }, signal: AbortSignal.timeout(5000),
  });
  if (!r.ok) throw new Error(`Upstash HTTP ${r.status}`);
  const j = await r.json();
  return (j.result || []).map((s) => { try { return JSON.parse(s); } catch { return null; } }).filter(Boolean);
}

// One alert writes several rows (accepted, then forwarded / forward_skipped). Merge them into one signal.
const RANK = { accepted: 1 }; // every other status outranks "accepted"
function collapse(rowsNewestFirst) {
  const groups = new Map();
  for (const e of [...rowsNewestFirst].reverse()) {             // oldest first
    const key = `${e.hammer}|${e.timing?.startedAt || e.loggedAt}`;
    const g = groups.get(key);
    if (!g) { groups.set(key, { ...e }); continue; }
    const better = (RANK[e.status] || 2) >= (RANK[g.status] || 2);
    groups.set(key, better ? { ...g, ...e } : { ...e, ...g });
  }
  return [...groups.values()];                                  // oldest first
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (!process.env.WEBHOOK_KEY) return res.status(500).json({ ok: false, error: "Set WEBHOOK_KEY in Vercel first" });
  if (req.query.key !== process.env.WEBHOOK_KEY) return res.status(401).json({ ok: false, error: "unauthorized" });

  const session = sessionNow();
  const news = getNewsBlock();
  const through = calendarDataThrough();
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const gate_now = {
    ny_time: session.label, session: session.name, in_window: session.active,
    news_block: news ? news.eventName : null,
    entries_allowed_now: session.active && !news,
    calendar_through: through, calendar_expired: !through || today > through,
  };

  try {
    const signals = collapse(await readEvents(400));
    const warnings = [];
    const state = new Map();                                    // per ticker: is a position open?
    for (const s of signals) {
      const t = s.ticker || s.hammer || "?";
      const st = state.get(t) || { open: false, dropped: null };
      state.set(t, st);
      const passed = s.status !== "dropped" && s.status !== "blocked";
      if (s.action === "buy" || s.action === "sell") {
        if (passed) st.open = true; else st.dropped = s;
      } else if (s.action === "exit") {
        if (!st.open) warnings.push({ type: "exit_without_entry", ticker: t, ts: s.loggedAt,
          message: st.dropped
            ? `${t}: exit with no matching entry. The entry at ${st.dropped.loggedAt} was DROPPED (${st.dropped.reason || "gate"}).`
            : `${t}: exit with no matching entry in the log.` });
        st.open = false; st.dropped = null;
      }
      if (s.status === "forward_failed") warnings.push({ type: "forward_failed", ticker: t, ts: s.loggedAt, message: `${t}: forward to Ghost FAILED (${s.error || "unreachable"}).` });
    }
    const out = signals.slice(-150).reverse().map((s) => ({
      ts: s.loggedAt, ticker: s.ticker || s.hammer || "?", hammer: s.hammer, action: s.action || "",
      session: s.session, status: s.status, reason: s.reason || s.newsEvent || (s.error || ""),
      ghost_status: s.ghostStatus, raw: s.signal ? JSON.stringify(s.signal) : (s.raw || ""),
    }));
    res.status(200).json({ ok: true, now: new Date().toISOString(), gate_now, warnings: warnings.reverse().slice(0, 20), signals: out });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message, gate_now });
  }
}

