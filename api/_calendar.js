// api/_calendar.js — shared red-folder calendar + the ONE news-window rule (v1.1, Dec 12 2026: table and rule months extended through March 2027)
//
// WHY THIS FILE EXISTS: the news gate used to work like this: the dashboard tab polled
// /api/gonogo every 30s, gonogo wrote a status into Upstash, and the webhook only READ that
// stored status. With no dashboard open during a release, nothing ever wrote NOGO and entries
// went straight through. Now webhook.js, gonogo.js and finnhub.js all import THIS file, and
// the webhook evaluates the window itself at alert time: no polling, no network call, and no
// fetch that can fail open. (The leading underscore keeps Vercel from exposing this as a route.)
//
// THE RULE: no ENTRY from NEWS_PRE_MINS before to NEWS_POST_MINS after any HIGH-impact event.
// Exits are never blocked. Change the two numbers below to widen or narrow every gate at once.
//
// DATA: STATIC_TABLE is the hand-entered BLS / Fed / BEA schedule (unchanged from finnhub.js).
// RULE-BASED rows are added on top from release-calendar rules (ISM, ADP, CB Consumer
// Confidence). Those dates are DERIVED, not copied from an official calendar: verify them, and
// set RULE_BASED_ENABLED = false to run on the hand table alone.

export const NEWS_PRE_MINS  = 15;
export const NEWS_POST_MINS = 15;
export const RULE_BASED_ENABLED = true;
const RULE_IMPACT = "high";

const STATIC_TABLE = [
  { date: "2026-06-10T12:30:00Z", event: "CPI m/m",                    impact: "high" },
  { date: "2026-06-10T12:30:00Z", event: "Core CPI m/m",               impact: "high" },
  { date: "2026-06-11T14:00:00Z", event: "FOMC Statement",             impact: "high" },
  { date: "2026-06-11T14:00:00Z", event: "Fed Interest Rate Decision",  impact: "high" },
  { date: "2026-06-11T18:30:00Z", event: "FOMC Press Conference",      impact: "high" },
  { date: "2026-06-12T12:30:00Z", event: "PPI m/m",                    impact: "high" },
  { date: "2026-06-12T12:30:00Z", event: "Core PPI m/m",               impact: "high" },
  { date: "2026-06-12T12:30:00Z", event: "Initial Jobless Claims",     impact: "medium" },
  { date: "2026-06-16T12:30:00Z", event: "Core Retail Sales m/m",      impact: "high" },
  { date: "2026-06-16T12:30:00Z", event: "Retail Sales m/m",           impact: "high" },
  { date: "2026-06-17T14:00:00Z", event: "Existing Home Sales",        impact: "medium" },
  { date: "2026-06-19T12:30:00Z", event: "Initial Jobless Claims",     impact: "medium" },
  { date: "2026-06-25T14:00:00Z", event: "CB Consumer Confidence",     impact: "medium" },
  { date: "2026-06-26T12:30:00Z", event: "Initial Jobless Claims",     impact: "medium" },
  { date: "2026-06-26T12:30:00Z", event: "GDP q/q (Final)",            impact: "high" },
  { date: "2026-06-30T12:30:00Z", event: "Core PCE Price Index m/m",   impact: "high" },
  { date: "2026-06-30T12:30:00Z", event: "PCE Price Index m/m",        impact: "high" },

  // ── JULY 2026 ─────────────────────────────────────────────────────────────
  { date: "2026-07-02T12:30:00Z", event: "Non-Farm Payrolls",          impact: "high" },
  { date: "2026-07-02T12:30:00Z", event: "Unemployment Rate",          impact: "high" },
  { date: "2026-07-02T12:30:00Z", event: "Average Hourly Earnings m/m",impact: "high" },
  { date: "2026-07-10T12:30:00Z", event: "CPI m/m",                    impact: "high" },
  { date: "2026-07-10T12:30:00Z", event: "Core CPI m/m",               impact: "high" },
  { date: "2026-07-11T12:30:00Z", event: "PPI m/m",                    impact: "high" },
  { date: "2026-07-15T12:30:00Z", event: "Core Retail Sales m/m",      impact: "high" },
  { date: "2026-07-15T12:30:00Z", event: "Retail Sales m/m",           impact: "high" },
  { date: "2026-07-25T12:30:00Z", event: "GDP q/q (Advance)",          impact: "high" },
  { date: "2026-07-29T18:00:00Z", event: "FOMC Statement",             impact: "high" },
  { date: "2026-07-29T18:00:00Z", event: "Fed Interest Rate Decision",  impact: "high" },
  { date: "2026-07-29T18:30:00Z", event: "FOMC Press Conference",      impact: "high" },
  { date: "2026-07-31T12:30:00Z", event: "Core PCE Price Index m/m",   impact: "high" },

  // ── AUGUST 2026 ───────────────────────────────────────────────────────────
  { date: "2026-08-06T12:30:00Z", event: "Non-Farm Payrolls",          impact: "high" },
  { date: "2026-08-06T12:30:00Z", event: "Unemployment Rate",          impact: "high" },
  { date: "2026-08-12T12:30:00Z", event: "CPI m/m",                    impact: "high" },
  { date: "2026-08-12T12:30:00Z", event: "Core CPI m/m",               impact: "high" },
  { date: "2026-08-13T12:30:00Z", event: "PPI m/m",                    impact: "high" },
  { date: "2026-08-14T12:30:00Z", event: "Core Retail Sales m/m",      impact: "high" },
  { date: "2026-08-27T14:00:00Z", event: "Fed Chair Powell Speech",    impact: "high" },
  { date: "2026-08-28T12:30:00Z", event: "Core PCE Price Index m/m",   impact: "high" },

  // ── SEPTEMBER 2026 ────────────────────────────────────────────────────────
  { date: "2026-09-03T12:30:00Z", event: "Non-Farm Payrolls",          impact: "high" },
  { date: "2026-09-03T12:30:00Z", event: "Unemployment Rate",          impact: "high" },
  { date: "2026-09-10T12:30:00Z", event: "CPI m/m",                    impact: "high" },
  { date: "2026-09-10T12:30:00Z", event: "Core CPI m/m",               impact: "high" },
  { date: "2026-09-16T18:00:00Z", event: "FOMC Statement",             impact: "high" },
  { date: "2026-09-16T18:00:00Z", event: "Fed Interest Rate Decision",  impact: "high" },
  { date: "2026-09-25T12:30:00Z", event: "GDP q/q (Final)",            impact: "high" },
  { date: "2026-09-30T12:30:00Z", event: "Core PCE Price Index m/m",   impact: "high" },

  // ── OCTOBER 2026 ──────────────────────────────────────────────────────────
  // FOMC Oct 27-28 meeting; DST ends Sun Nov 1, so all Oct dates below use EDT (UTC-4).
  { date: "2026-10-02T12:30:00Z", event: "Non-Farm Payrolls",          impact: "high" },
  { date: "2026-10-02T12:30:00Z", event: "Unemployment Rate",          impact: "high" },
  { date: "2026-10-02T12:30:00Z", event: "Average Hourly Earnings m/m",impact: "high" },
  { date: "2026-10-14T12:30:00Z", event: "CPI m/m",                    impact: "high" },
  { date: "2026-10-14T12:30:00Z", event: "Core CPI m/m",               impact: "high" },
  { date: "2026-10-15T12:30:00Z", event: "PPI m/m",                    impact: "high" },
  { date: "2026-10-15T12:30:00Z", event: "Core PPI m/m",               impact: "high" },
  { date: "2026-10-28T18:00:00Z", event: "FOMC Statement",             impact: "high" },
  { date: "2026-10-28T18:00:00Z", event: "Fed Interest Rate Decision",  impact: "high" },
  { date: "2026-10-28T18:30:00Z", event: "FOMC Press Conference",      impact: "high" },
  { date: "2026-10-29T12:30:00Z", event: "GDP q/q (Advance)",          impact: "high" },
  { date: "2026-10-29T12:30:00Z", event: "Core PCE Price Index m/m",   impact: "high" },
  { date: "2026-10-29T12:30:00Z", event: "PCE Price Index m/m",        impact: "high" },

  // ── NOVEMBER 2026 ─────────────────────────────────────────────────────────
  // DST ends Sun Nov 1 — all Nov/Dec dates below use EST (UTC-5).
  { date: "2026-11-06T13:30:00Z", event: "Non-Farm Payrolls",          impact: "high" },
  { date: "2026-11-06T13:30:00Z", event: "Unemployment Rate",          impact: "high" },
  { date: "2026-11-06T13:30:00Z", event: "Average Hourly Earnings m/m",impact: "high" },
  { date: "2026-11-10T13:30:00Z", event: "CPI m/m",                    impact: "high" },
  { date: "2026-11-10T13:30:00Z", event: "Core CPI m/m",               impact: "high" },
  { date: "2026-11-13T13:30:00Z", event: "PPI m/m",                    impact: "high" },
  { date: "2026-11-13T13:30:00Z", event: "Core PPI m/m",               impact: "high" },
  { date: "2026-11-25T13:30:00Z", event: "Core PCE Price Index m/m",   impact: "high" },
  { date: "2026-11-25T13:30:00Z", event: "PCE Price Index m/m",        impact: "high" },

  // ── DECEMBER 2026 ─────────────────────────────────────────────────────────
  // FOMC Dec 8-9 meeting (decision day 9th); includes quarterly SEP/dot plot.
  { date: "2026-12-04T13:30:00Z", event: "Non-Farm Payrolls",          impact: "high" },
  { date: "2026-12-04T13:30:00Z", event: "Unemployment Rate",          impact: "high" },
  { date: "2026-12-04T13:30:00Z", event: "Average Hourly Earnings m/m",impact: "high" },
  { date: "2026-12-09T19:00:00Z", event: "FOMC Statement",             impact: "high" },
  { date: "2026-12-09T19:00:00Z", event: "Fed Interest Rate Decision",  impact: "high" },
  { date: "2026-12-09T19:30:00Z", event: "FOMC Press Conference",      impact: "high" },
  { date: "2026-12-10T13:30:00Z", event: "CPI m/m",                    impact: "high" },
  { date: "2026-12-10T13:30:00Z", event: "Core CPI m/m",               impact: "high" },
  // Dec 16 fix: PPI (Nov) was Tue Dec 15 08:30 ET per BLS (this table had it on Dec 16 at 15:00Z, which blocked the wrong window);
  // Retail Sales (Nov) is Wed Dec 16 08:30 ET per Census (row was missing).
  { date: "2026-12-15T13:30:00Z", event: "PPI m/m",                    impact: "high" },
  { date: "2026-12-15T13:30:00Z", event: "Core PPI m/m",               impact: "high" },
  { date: "2026-12-16T13:30:00Z", event: "Retail Sales m/m",           impact: "high" },
  { date: "2026-12-16T13:30:00Z", event: "Core Retail Sales m/m",      impact: "high" },
  { date: "2026-12-23T13:30:00Z", event: "Core PCE Price Index m/m",   impact: "high" },
  { date: "2026-12-23T13:30:00Z", event: "PCE Price Index m/m",        impact: "high" },
  { date: "2026-12-23T13:30:00Z", event: "GDP q/q (Final)",            impact: "high" },

  // ── JANUARY–MARCH 2027 (added Dec 12 2026) ────────────────────────────────
  // Sources: BLS 2027 release calendar (jobs, CPI, PPI), BEA 2027 schedule (GDP, PCE), Census Advance Monthly Retail Trade
  // schedule, Federal Reserve FOMC 2027 calendar (revised tentative schedule of Nov 12 2026). All data releases are 8:30 ET,
  // which is 13:30Z until U.S. daylight time starts on Mar 14 2027 and 12:30Z after. FOMC statement 14:00 ET, press conference 14:30 ET.
  // Dates can be revised by the agencies: re-check the monthly BLS/BEA/Census pages and the Fed calendar when you add the next quarter.
  { date: "2027-01-08T13:30:00Z", event: "Non-Farm Payrolls",          impact: "high" },
  { date: "2027-01-08T13:30:00Z", event: "Unemployment Rate",          impact: "high" },
  { date: "2027-01-08T13:30:00Z", event: "Average Hourly Earnings m/m",impact: "high" },
  { date: "2027-01-13T13:30:00Z", event: "CPI m/m",                    impact: "high" },
  { date: "2027-01-13T13:30:00Z", event: "Core CPI m/m",               impact: "high" },
  { date: "2027-01-14T13:30:00Z", event: "PPI m/m",                    impact: "high" },
  { date: "2027-01-14T13:30:00Z", event: "Core PPI m/m",               impact: "high" },
  { date: "2027-01-15T13:30:00Z", event: "Retail Sales m/m",           impact: "high" },
  { date: "2027-01-15T13:30:00Z", event: "Core Retail Sales m/m",      impact: "high" },
  // FOMC Jan 26-27 (decision day 27th).
  { date: "2027-01-27T19:00:00Z", event: "FOMC Statement",             impact: "high" },
  { date: "2027-01-27T19:00:00Z", event: "Fed Interest Rate Decision",  impact: "high" },
  { date: "2027-01-27T19:30:00Z", event: "FOMC Press Conference",      impact: "high" },
  { date: "2027-01-28T13:30:00Z", event: "GDP q/q (Advance)",          impact: "high" },
  { date: "2027-01-28T13:30:00Z", event: "Core PCE Price Index m/m",   impact: "high" },
  { date: "2027-01-28T13:30:00Z", event: "PCE Price Index m/m",        impact: "high" },
  { date: "2027-02-05T13:30:00Z", event: "Non-Farm Payrolls",          impact: "high" },
  { date: "2027-02-05T13:30:00Z", event: "Unemployment Rate",          impact: "high" },
  { date: "2027-02-05T13:30:00Z", event: "Average Hourly Earnings m/m",impact: "high" },
  { date: "2027-02-11T13:30:00Z", event: "CPI m/m",                    impact: "high" },
  { date: "2027-02-11T13:30:00Z", event: "Core CPI m/m",               impact: "high" },
  { date: "2027-02-12T13:30:00Z", event: "PPI m/m",                    impact: "high" },
  { date: "2027-02-12T13:30:00Z", event: "Core PPI m/m",               impact: "high" },
  { date: "2027-02-17T13:30:00Z", event: "Retail Sales m/m",           impact: "high" },
  { date: "2027-02-17T13:30:00Z", event: "Core Retail Sales m/m",      impact: "high" },
  { date: "2027-02-25T13:30:00Z", event: "GDP q/q (Second)",           impact: "medium" },
  { date: "2027-02-25T13:30:00Z", event: "Core PCE Price Index m/m",   impact: "high" },
  { date: "2027-02-25T13:30:00Z", event: "PCE Price Index m/m",        impact: "high" },
  { date: "2027-03-05T13:30:00Z", event: "Non-Farm Payrolls",          impact: "high" },
  { date: "2027-03-05T13:30:00Z", event: "Unemployment Rate",          impact: "high" },
  { date: "2027-03-05T13:30:00Z", event: "Average Hourly Earnings m/m",impact: "high" },
  { date: "2027-03-10T13:30:00Z", event: "CPI m/m",                    impact: "high" },
  { date: "2027-03-10T13:30:00Z", event: "Core CPI m/m",               impact: "high" },
  { date: "2027-03-12T13:30:00Z", event: "PPI m/m",                    impact: "high" },
  { date: "2027-03-12T13:30:00Z", event: "Core PPI m/m",               impact: "high" },
  { date: "2027-03-16T12:30:00Z", event: "Retail Sales m/m",           impact: "high" },
  { date: "2027-03-16T12:30:00Z", event: "Core Retail Sales m/m",      impact: "high" },
  // FOMC Mar 16-17 (decision day 17th, daylight time): includes quarterly SEP/dot plot.
  { date: "2027-03-17T18:00:00Z", event: "FOMC Statement",             impact: "high" },
  { date: "2027-03-17T18:00:00Z", event: "Fed Interest Rate Decision",  impact: "high" },
  { date: "2027-03-17T18:30:00Z", event: "FOMC Press Conference",      impact: "high" },
  { date: "2027-03-31T12:30:00Z", event: "GDP q/q (Final)",            impact: "high" },
  { date: "2027-03-31T12:30:00Z", event: "Core PCE Price Index m/m",   impact: "high" },
  { date: "2027-03-31T12:30:00Z", event: "PCE Price Index m/m",        impact: "high" },
];

// ── ET helpers ────────────────────────────────────────────────────────────
function etToUtcMs(dateStr, hh, mm) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const target = Date.UTC(y, m - 1, d, hh, mm);
  let ms = target;
  for (let i = 0; i < 3; i++) {
    const p = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(new Date(ms));
    const g = (t) => Number(p.find(x => x.type === t).value);
    ms += target - Date.UTC(g("year"), g("month") - 1, g("day"), g("hour"), g("minute"));
  }
  return ms;
}
const pad = (n) => String(n).padStart(2, "0");
const ymd = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
const dow = (y, m, d) => new Date(Date.UTC(y, m - 1, d, 12)).getUTCDay(); // 0=Sun
// U.S. federal holidays near the start of a month (ISM does not release on them). Add the next year's when you extend the calendar.
const HOLIDAYS = new Set(["2026-11-26", "2026-12-25", "2027-01-01", "2027-01-18", "2027-02-15"]);
function nthBusinessDay(y, m, n) { let c = 0; for (let d = 1; d <= 31; d++) { if (new Date(Date.UTC(y, m - 1, d)).getUTCMonth() !== m - 1) break; const w = dow(y, m, d); if (w >= 1 && w <= 5 && !HOLIDAYS.has(ymd(y, m, d)) && ++c === n) return d; } return null; }
function lastTuesday(y, m) { for (let d = 31; d >= 1; d--) { if (new Date(Date.UTC(y, m - 1, d)).getUTCMonth() !== m - 1) continue; if (dow(y, m, d) === 2) return d; } return null; }

// ── RULE-BASED ROWS (Oct 2026 – Mar 2027) ────────────────────────────────
function buildRuleBased() {
  const out = [];
  const add = (dateStr, hh, mm, event) => out.push({ date: new Date(etToUtcMs(dateStr, hh, mm)).toISOString().replace(".000Z", "Z"), event, impact: RULE_IMPACT, source: "rule" });
  for (const [y, m] of [[2026, 10], [2026, 11], [2026, 12], [2027, 1], [2027, 2], [2027, 3]]) {
    const d1 = nthBusinessDay(y, m, 1), d3 = nthBusinessDay(y, m, 3), ct = lastTuesday(y, m);
    if (d1) add(ymd(y, m, d1), 10, 0, "ISM Manufacturing PMI");
    if (d3) add(ymd(y, m, d3), 10, 0, "ISM Services PMI");
    if (ct) add(ymd(y, m, ct), 10, 0, "CB Consumer Confidence");
  }
  // ADP employment: the Wednesday two days before each Non-Farm Payrolls row, 8:15 ET.
  for (const r of STATIC_TABLE) {
    if (r.event !== "Non-Farm Payrolls") continue;
    const nfp = new Date(r.date); nfp.setUTCDate(nfp.getUTCDate() - 2);
    add(nfp.toISOString().slice(0, 10), 8, 15, "ADP Employment Change");
  }
  return out;
}

const _seen = new Set();
export const CALENDAR = [...STATIC_TABLE.map(e => ({ ...e, source: "table" })), ...(RULE_BASED_ENABLED ? buildRuleBased() : [])]
  .filter(e => { const k = `${e.event}|${e.date}`; if (_seen.has(k)) return false; _seen.add(k); return true; })
  .sort((a, b) => Date.parse(a.date) - Date.parse(b.date));

// ── THE RULE ───────────────────────────────────────────────────────────────
// Returns null when clear, or { eventName, eventTime, startsAt, until, bufferMins, events[] }.
export function getNewsBlock(nowMs = Date.now()) {
  const active = [];
  for (const ev of CALENDAR) {
    if (ev.impact !== "high") continue;
    const t = Date.parse(ev.date);
    if (isNaN(t)) continue;
    const startMs = t - NEWS_PRE_MINS * 60000, endMs = t + NEWS_POST_MINS * 60000;
    if (nowMs >= startMs && nowMs <= endMs) active.push({ ev, t, startMs, endMs });
  }
  if (!active.length) return null;
  const until = Math.max(...active.map(a => a.endMs));
  const startsAt = Math.min(...active.map(a => a.startMs));
  const names = [...new Set(active.map(a => a.ev.event))];
  const first = active.sort((a, b) => a.t - b.t)[0];
  return {
    eventName: names.length > 2 ? `${names[0]} + ${names.length - 1} more` : names.join(" + "),
    eventTime: first.ev.date,
    startsAt: new Date(startsAt).toISOString(),
    until: new Date(until).toISOString(),
    bufferMins: NEWS_PRE_MINS,
    events: names,
  };
}

// Sanity helpers for finnhub.js and manual checks.
export function calendarWeekendRows() {
  return STATIC_TABLE.filter(e => { const d = new Date(e.date); const w = new Date(d.toLocaleDateString("en-CA", { timeZone: "America/New_York" }) + "T12:00:00Z").getUTCDay(); return w === 0 || w === 6; });
}
export function calendarDataThrough() {
  const last = STATIC_TABLE.reduce((l, e) => { const d = new Date(e.date); return isNaN(d) ? l : (!l || d > l ? d : l); }, null);
  return last ? last.toLocaleDateString("en-CA", { timeZone: "America/New_York" }) : null;
}

