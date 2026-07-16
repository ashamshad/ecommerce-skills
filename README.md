# ecommerce-skills

Claude Code skills for marketing/ecommerce optimization across eiderisofficial.com and tooshinyforya.com.

Each skill lives under `skills/<name>/` (a `SKILL.md` + `scripts/`) and is made available to Claude Code by symlinking it into `~/.claude/skills/<name>`. Shared credential loading, output formatting, and date-range helpers live in `lib/` and are reused by every skill.

## Skills

- `skills/google-ads-report` — Google Ads campaign/ad group/keyword performance (spend, impressions, clicks, conversions, ROAS, CTR, CPC).

## One-time setup

1. `npm install`
2. Copy `.env.example` to `.env` and `config/accounts.example.json` to `config/accounts.json`, then fill in real values.
3. Google Cloud Console: create/select a project, enable the "Google Ads API", and create an OAuth 2.0 Client ID of type **Desktop app** → put its client ID/secret in `.env`.
4. Google Ads UI (Tools & Settings > API Center): generate a developer token → put it in `.env`.
5. Run `node skills/google-ads-report/scripts/auth/get-refresh-token.js` once, follow the printed URL, and paste the resulting refresh token into `.env`.
6. Fill in the real Google Ads customer IDs (and the shared MCC `login_customer_id`) in `config/accounts.json` / `.env`.
