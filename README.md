# Vibely

A mood-based photo sharing app: Flask, SQL (SQLite or PostgreSQL) and React.

Features: accounts, photo posts, reels, posting streaks, Vibe Match, stories, likes, comments, saves, follows, direct
messages, polls, time capsules, mood filters, daily challenge, search, dark mode.

## Run it (Python 3.10+, Node 20.19+)

Terminal 1, backend:

    cd backend
    python -m venv .venv
    .venv\Scripts\activate        (Mac/Linux: source .venv/bin/activate)
    pip install -r requirements.txt
    python app.py

Terminal 2, frontend:

    cd frontend
    npm install
    npm run dev

Open http://localhost:5173

Run tests: `cd backend` then `python -m pytest`

## Vibely Plus payments (Razorpay)

1. Create a Razorpay account. Start in Test Mode.
2. Create a monthly Plan in the dashboard and note its `plan_...` ID.
3. Generate API keys.
4. Add a webhook pointing to `https://YOUR-DOMAIN/api/razorpay/webhook`, with a secret,
   for all `subscription.*` events.
5. Set these environment variables, then restart the backend. Never commit them.

- `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`
- `RAZORPAY_PLAN_ID`
- `RAZORPAY_WEBHOOK_SECRET`
- `PLUS_PRICE`: the label shown to users, which must match the Plan's amount

Each subscription runs for 12 monthly payments, then the user subscribes again.
Refunds are handled in the Razorpay dashboard and do not remove the badge automatically.

## Put it online

GitHub Pages cannot run Flask. Use a host that runs Python.

    Build:  cd frontend && npm install && npm run build && cd ../backend && pip install -r requirements.txt gunicorn
    Start:  cd backend && gunicorn "app:create_app()"

Set these environment variables on the host:

- `SECRET_KEY`: a long random value
- `DATABASE_URL`: for PostgreSQL, `postgresql+psycopg://user:password@host/dbname`

Photos are saved in `backend/uploads`. Use a persistent disk, or move them to
object storage, otherwise a host may erase them on redeploy.

## Before real users

Add rate limiting, password reset, content reporting and blocking, database
migrations, and a privacy policy. Storage is limited by your database and disk plan.
