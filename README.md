# AI Review Reply

Drafts professional replies to Google Business reviews with the Claude API. Built for local businesses that do not have time to answer every review.

**Stack:** Node.js, Express, Google APIs (OAuth + Places), Anthropic Claude API.

## What it does
- Pulls reviews for a business (Google Places API, or demo mode with no keys)
- Generates a reply in a chosen tone for each review with Claude
- Admin view for managing client accounts

## Run it locally
```bash
npm install
cp .env.example .env     # then fill in your own keys
npm start                # http://localhost:3000
```
Demo mode works without any Google keys.

## Configuration (`.env`)
| Variable | Purpose |
|---|---|
| `ANTHROPIC_API_KEY` | Claude API key |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Google OAuth credentials |
| `GOOGLE_PLACES_KEY` | Places API key |
| `OAUTH_CALLBACK_URL` | OAuth redirect URL |
| `SESSION_SECRET` | Random string for sessions |
| `ADMIN_EMAIL` | Google account allowed to use admin routes |

**Security:** no keys are stored in this repository. `.env` is git-ignored; only the blank `.env.example` is committed.

## Notes
Places API returns up to 5 reviews per business and does not reliably report whether a review already has an owner reply, so verify on Google Maps before acting on a reply status.

## License
MIT
