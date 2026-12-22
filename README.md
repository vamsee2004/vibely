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
