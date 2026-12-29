The Tank
Frank "The Tank" Casado's signal gate and board.
A small Vercel function that sits between TradingView and Ghost. It logs every alert, drops entries that should not trade, and forwards the rest to Ghost. The Tank dashboard shows what happened: P/L, win rate, profit factor, drawdown, and results by contract, session and entry hour.
```
TradingView alert  ->  /api/webhook (this gate)  ->  Ghost
                              |
                              v
                       Upstash Redis log  ->  /api/events  ->  dashboard page
```
What it does
Exits always pass. An open position can always close, at any hour, during news, any day.
Entries (buy / sell) are dropped when:
Rule	Detail	Log reason
Outside the trading windows	Times are New York time (see below)	`outside_session`
Inside a news buffer	15 minutes before to 15 minutes after any high-impact release in `api/_calendar.js`	`news_buffer`
Trading windows (New York time)
Asian session: starts Monday, Tuesday, Wednesday and Thursday at 18:00 and runs to 08:30 the next morning. Monday 18:00 starts the trading week. Thursday night runs into Friday and stops at 08:30.
NY session: 08:30 to 15:30, Tuesday to Thursday.
Closed to entries: Sunday, Monday before 18:00, Friday from 08:30, Saturday, and 15:30 to 18:00 every day.
An alert with no `action` at all is logged as `ignored` and is never forwarded.
The gate works from the clock at the moment each alert arrives. It does not depend on a saved flag or on anyone having the dashboard open.
Files (keep this layout)
```
package.json          must contain "type": "module"
api/webhook.js        the gate: TradingView posts here
api/_calendar.js      news calendar and news-block rule (leading underscore is on purpose, it is not a public route)
api/events.js         read-only feed for the dashboard
public/index.html     the dashboard page
README.md
```
Settings (Vercel > project > Settings > Environment Variables)
Name	What it is
`KV_REST_API_URL`	Upstash Redis address (added automatically when the database is connected)
`KV_REST_API_TOKEN`	Upstash Redis token (same)
`WEBHOOK_KEY`	The password for the alert URLs and dashboard. Letters and numbers only.
`GHOST_WEBHOOK_MES15`	Ghost URL for MES
`GHOST_WEBHOOK_MNQ4`	Ghost URL for MNQ
`GHOST_WEBHOOK_SIL4`	Ghost URL for SIL
A ticker with no Ghost URL still logs every alert and is shown as `alert-only`, but nothing is forwarded.
Never put the key or a Ghost URL in a GitHub file. They belong in Vercel only. After adding or changing any setting, redeploy (Deployments > the three dots > Redeploy), because Vercel only applies settings to new deployments.
TradingView alert settings
Webhook URL, one per ticker (replace `THE_KEY`):
```
https://thetanksgate.vercel.app/api/webhook?hammer=mes15&key=THE_KEY
https://thetanksgate.vercel.app/api/webhook?hammer=mnq4&key=THE_KEY
https://thetanksgate.vercel.app/api/webhook?hammer=sil4&key=THE_KEY
```
Leave the alert message as the strategy writes it. It must include `"ticker"` and an `"action"` that is `buy`, `sell` or `exit`. Entries and exits are told apart by that word: only the exact word `exit` counts as an exit.
Dashboard
```
https://thetanksgate.vercel.app/?key=THE_KEY
```
It shows the current New York time and session, whether a news block is active, headline stats (net P/L, win rate, profit factor, max drawdown, average win and loss, streak), an equity curve, results by contract, by session and by entry hour, closed trades, and the alert log, with Today / Last 7 days / All tabs. P/L is gross and per contract, priced from each alert's `price` field (MES $5, MNQ $2, SIL $1,000 per point), so alerts must include `price`. While Ghost is off it is what the alerts would have made. Warnings appear in red for an exit with no matching entry (this is how a dropped entry shows up), a failed forward to Ghost, and an expired news calendar. Tap "Raw alert" on a row to see exactly what TradingView sent. It is display only; the gate never reads from it.
Anyone with the link can read the log. Keep it private.
What the statuses mean
Status	Meaning
`forwarded`	Accepted and sent to Ghost. `Ghost HTTP 200` means Ghost answered successfully.
`alert-only` (`forward_skipped`)	Accepted, but that ticker has no Ghost URL, so nothing was sent.
`dropped`	An entry was stopped. The reason is `outside_session` or `news_buffer`.
`forward_failed`	Accepted, but Ghost could not be reached. Check Ghost and the URL.
`ignored`	The alert had no `action`.
`invalid_hammer` / `unparseable_body`	The address was wrong (check `?hammer=`) or the body was not readable.
Going live
Run alert-only first (no Ghost URLs) and read the dashboard for a few sessions.
Entries inside the windows should show `alert-only`, entries outside them `dropped` with a reason, and exits always accepted.
Add the Ghost URLs one ticker at a time and redeploy after each. Statuses change to `forwarded`.
Ghost keeps its own on/off toggle and handles the quarterly contract roll. The gate is an extra filter on top.
Keep up
News calendar. `api/_calendar.js` runs through 2027-03-31 and the gate does not stop working when it ends, it simply has nothing left to block. The dashboard shows a red banner and every log row gets `calendarExpired` after that date. Add April to June 2027 before the end of March. Check dates on bls.gov (jobs, CPI, PPI), federalreserve.gov (FOMC) and bea.gov (GDP, PCE), because agencies do reschedule. The ISM, ADP and Consumer Confidence rows are generated by a date rule, not copied from an official calendar, so verify them or set `RULE_BASED_ENABLED = false` in that file.
Fed speeches and other unscheduled events are not in the calendar. Add them by hand when they are announced.
Exchange holidays are not known to the gate. It follows the hours above only.
Changing the trading hours. Edit `getSessionInfo()` in `api/webhook.js`, and make the same change in `sessionNow()` in `api/events.js` so the dashboard panel matches.
Changing the key. Edit `WEBHOOK_KEY` in Vercel, redeploy, then update all three alert URLs and the dashboard link.
If something looks wrong
You see	Likely cause
`unauthorized`	The `key=` in the URL does not match `WEBHOOK_KEY`, or a symbol in the key was misread. Use letters and numbers only.
404 on the alert URL	`api/webhook.js` is not in the `api` folder, or the file name is wrong.
Dashboard says "Set WEBHOOK_KEY in Vercel first"	The setting is missing or the project has not been redeployed since it was added.
No rows in the log	The Redis settings are missing, or the alerts do not point at the gate.
`dropped` when you expected a trade	Read the reason. `outside_session` means the hour is closed. `news_buffer` names the release in the log row.
`forward_failed`	Ghost's URL is wrong or Ghost is down.
