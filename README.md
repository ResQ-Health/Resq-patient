# ResQ patient portal

One portal for everyone who books a scan or lab test with ResQ: people who search, people their doctor referred, returning people and guests (D85).

- `npm run dev:mock`: the demo on your computer, no server needed. Log in with 0803 000 0014 and code 123456 (or the password Passw0rd!).
- Sign-in is the website's. Live builds send people to resq-website-dusky.vercel.app/sign-in, which hands back to `/sign-in?handoff=`. The demo serves the same page (`src/auth/SignInPage.tsx`, styles from the website in `src/auth/website-auth.css`; regenerate with `tools/scope_css.py` when the website's auth.css changes).
- `npm run build`: the live build. `npm run build:demo`: the demo build. `npm run build:preview`: the demo with a phone, tablet and desktop size switcher.
- `npm test`: unit tests. `python3 e2e/journeys.py PORT` and `python3 e2e/axe.py PORT`: journeys and accessibility against a served preview build.

The contract is `src/contract/portal.ts`. The backend work is in `docs/portal-backend-handoff.md`. Business rules (fees, refund terms, windows) come from `GET /policy`; nothing is hard-coded in the screens.

Demo referral links: `/r/demo-zainab` (to choose a centre), `/r/demo-booked` (the doctor chose the centre), `/r/demo-chinedu` (a new person), `/r/demo-expired`.
