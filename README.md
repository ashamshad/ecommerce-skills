# ecommerce-skills

Claude Code skills for marketing/ecommerce optimization across eiderisofficial.com and tooshinyforya.com.

Each skill lives under `skills/<name>/` (a `SKILL.md` + `scripts/`) and is made available to Claude Code by symlinking it into `~/.claude/skills/<name>`. Shared credential loading, output formatting, and date-range helpers live in `lib/` and are reused by every skill. Each store's business/niche context lives in `stores/<store>/context.md` and is reused by every skill too.

## Skills

- `skills/google-ads-report` — Google Ads campaign/ad group/keyword performance (spend, impressions, clicks, conversions, ROAS, CTR, CPC).

## One-time setup (first machine / first provider)

1. `npm install`
2. Copy `.env.example` to `.env` and `config/accounts.example.json` to `config/accounts.json`, then fill in real values.
3. Google Cloud Console: create/select a project, enable the "Google Ads API", and create an OAuth 2.0 Client ID of type **Desktop app** → put its client ID/secret in `.env`.
4. Google Ads UI (Tools & Settings > API Center): generate a developer token → put it in `.env`.
5. Run `node skills/google-ads-report/scripts/auth/get-refresh-token.js` once, follow the printed URL, and paste the resulting refresh token into `.env`.
6. Fill in the real Google Ads customer ID for at least one store (and the shared MCC `login_customer_id`, if applicable) in `config/accounts.json` / `.env`.
7. Symlink the skill so Claude Code can see it: `ln -s "$(pwd)/skills/google-ads-report" ~/.claude/skills/google-ads-report`.

Steps 3–5 are per Google login, not per store — if all your stores' ad accounts sit under one Google login/MCC, you only do this once, ever. New provider (GA4, Meta Ads, etc.) means repeating the credential-gathering step for that provider only.

## Adding a new store

1. Add an entry to `config/accounts.json` with that store's account ID(s) per provider (e.g. `"newstore": { "googleAds": { "customerId": "..." } }`) — no code changes needed if the provider is already configured.
2. Create `stores/<newstore>/context.md` (copy the structure from `stores/eiderisofficial/context.md`) with whatever niche/brand/market info is known, marking the rest `TBD`.
3. If the store's ads account is under a different Google login than the existing MCC, you'll need a separate refresh token — see `scripts/auth/get-refresh-token.js`.

## Adding a new skill (new data source)

1. Create `skills/<name>/SKILL.md` + `skills/<name>/scripts/`, following `skills/google-ads-report` as the template.
2. Reuse `lib/config.js` for credentials/account lookup, `lib/output.js` for the JSON envelope convention, `lib/dates.js` for date validation — don't reinvent these per skill.
3. Have the new `SKILL.md` read `stores/<store>/context.md` the same way, and propose learnings-log entries the same way, so all skills build the same shared knowledge base per store rather than siloed context per data source.
4. Symlink it: `ln -s "$(pwd)/skills/<name>" ~/.claude/skills/<name>`.

## Store context & niche knowledge

`stores/<store>/context.md` holds durable, human-readable business context for that store — niche, product lines, markets, brand positioning, competitors, seasonality — plus a dated **Learnings log** that skills append to when an analysis surfaces something worth remembering (a pattern, a decision, an open question). This is what keeps the toolkit's knowledge of each store's niche compounding over time instead of resetting with every conversation: read the file before analyzing that store's data, and propose an addition to the log after, rather than treating every session as a blank slate.

## Troubleshooting

### eiderisofficial — duplicate Google Ads conversion tracking

Discovered 2026-07-17: two conversion actions, **"Purchase"** and **"Google Shopping App Purchase"**, were both firing for the same real orders on the `US-Catch All-Pmax-NC` campaign, doubling reported conversions/revenue and feeding inflated signal to Maximize Conversions bidding. Full write-up in `stores/eiderisofficial/context.md`'s Learnings log.

**How to verify the fix actually landed** (a marketing manager reported fixing it, but an API check on 2026-07-17 showed no change yet — both actions still `ENABLED` with the same primary/counted status as before):

1. **Google Ads UI**: Tools & Settings (wrench icon) → Measurement → Conversions. Find "Purchase" and "Google Shopping App Purchase" — one of them should now show as **Paused/Removed**, or show as **not counted in "Conversions"** (Secondary). If both still show as active and counted, the fix hasn't taken effect at the account level.
2. **Ask what was actually changed and where** — if it was a website/tag-level fix (e.g. removing a duplicate tracking snippet) rather than an Ads-side settings change, step 1 won't show anything different; it'll only show up in the next real order's data.
3. **The real proof**: the next actual order. Ask Claude to pull the conversion-action breakdown for that order's date — a genuine fix means the order shows up as **one** conversion (from one action), not duplicated across both.
