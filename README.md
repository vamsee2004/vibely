# Vibely

Vibely is a mood-based photo sharing app. Users post photos and short videos, tag each post with a mood, and
follow other people. The app also has stories, streaks, polls, time capsules, direct messages and an optional
paid badge, Vibely Plus.

The backend is a Flask API with SQLAlchemy. You can run it on SQLite for development or on PostgreSQL in
production. The frontend is a single-page React app built with Vite.

## Features

| Area | What it does |
| --- | --- |
| Accounts | Register and log in with a username and a password. Sessions use signed tokens. |
| Posts | Photo or text posts, each tagged with one mood: Happy, Calm, Excited, Study or Travel. |
| Reels | Short videos in MP4 or WebM, up to 50 MB, with sound toggle. |
| Discover | Explore feed, following feed, search, mood filter and saved posts. |
| Social | Likes, comments, saves, follows, and direct messages with a 3-second refresh. |
| Stories | Photo stories that are shown for 24 hours. |
| Streaks | A daily posting streak, counted in the user's own time zone. |
| Polls | Two-option polls on a post, with one vote per user. |
| Time capsules | A post that stays locked until a date the author chooses. |
| Vibe Match | People who share your most used mood are listed first. |
| Daily challenge | One shared photo prompt for each day of the week. |
| Vibely Plus | Monthly subscription through Razorpay. Subscribers get the ⚡ badge. |

## Tech stack

- **Backend:** Python 3.10+, Flask 3, Flask-SQLAlchemy, Pillow, itsdangerous
- **Database:** SQLite (development) or PostgreSQL (production)
- **Frontend:** React 19, Vite 8, plain CSS
- **Payments:** Razorpay subscriptions
- **Tests:** pytest

## Project structure

```
vibely/
├── backend/
│   ├── app.py           # App factory, models and API routes
│   ├── payments.py      # Razorpay subscription routes
│   ├── test_app.py      # pytest suite
│   └── requirements.txt
├── frontend/
│   ├── src/App.jsx      # All React views and API calls
│   ├── src/style.css    # Styles
│   ├── vite.config.js   # Dev server and API proxy
│   └── package.json
└── README.md
```

## Getting started

Requirements: Python 3.10 or newer, Node.js 20.19 or newer, and npm. Use two terminals.

### 1. Backend

```bash
cd backend
python -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements.txt
python app.py
```

The API listens on `http://127.0.0.1:5000`. On the first run it creates `backend/vibely.db` and a
`backend/.secret` file that holds a development signing key.

### 2. Frontend

```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173`. Vite sends `/api` and `/uploads` requests to the backend.

A fresh database has three demo accounts: `vibely`, `maya` and `arjun`. The password for all of them is
`vibely123`. The login page has a **Look around with the demo account** button, so a new visitor can enter
the app in one click.

If you see "Cannot reach the server. Check that the backend is running." on the login page, the backend is
not up or is on another port.

### 3. Tests

```bash
cd backend
python -m pytest
```

## Configuration

Set these environment variables on the backend. Never commit them.

| Variable | Required | Purpose |
| --- | --- | --- |
| `SECRET_KEY` | Production | Long random value used to sign login tokens. A file key is used when it is missing. |
| `DATABASE_URL` | Production | For example `postgresql+psycopg://user:password@host/dbname`. Defaults to SQLite. |
| `RAZORPAY_KEY_ID` | Plus only | Razorpay API key ID. |
| `RAZORPAY_KEY_SECRET` | Plus only | Razorpay API key secret. |
| `RAZORPAY_PLAN_ID` | Plus only | Monthly plan ID from the Razorpay dashboard. |
| `RAZORPAY_WEBHOOK_SECRET` | Plus only | Secret of the subscription webhook. |
| `PLUS_PRICE` | Plus only | Price label shown to users. It must match the plan amount. |

## Vibely Plus payments

1. Create a Razorpay account and start in Test Mode.
2. Create a monthly plan in the dashboard and copy its `plan_...` ID.
3. Generate API keys.
4. Add a webhook that points to `https://YOUR-DOMAIN/api/razorpay/webhook`, with a secret, for all
   `subscription.*` events.
5. Set the `RAZORPAY_*` variables and `PLUS_PRICE`, then restart the backend.

Each subscription runs for 12 monthly payments, then the user subscribes again. Refunds are handled in the
Razorpay dashboard and do not remove the badge automatically.

## Deployment

GitHub Pages cannot run Flask. Use a host that runs Python.

```bash
# Build step
cd frontend && npm install && npm run build
cd ../backend && pip install -r requirements.txt gunicorn

# Start step
cd backend && gunicorn "app:create_app()"
```

The Flask app serves the built files from `frontend/dist`, so one host can serve both the API and the app.

Notes:

- Set `SECRET_KEY` and `DATABASE_URL` on the host.
- Uploaded photos and videos are saved in `backend/uploads`. Attach a persistent disk, or move the files to
  object storage. Otherwise the host may erase them on redeploy.

### One container for any Docker host

The `Dockerfile` builds the frontend and serves it from Flask. This works on Render, Railway, Fly.io and
similar hosts.

```bash
docker build -t vibely .
docker run -p 8000:8000 -e SECRET_KEY=change-me vibely
```

On the host, add the container port (`8000`) and set `SECRET_KEY`. Free plans usually have no persistent
disk, so the database and uploads reset on each deploy. The demo accounts and their posts are made again
automatically on the first request.

## Before real users

- Add rate limiting on login and register.
- Add password reset.
- Add content reporting and blocking.
- Add database migrations.
- Add a privacy policy.
- Review the storage limits of your database and disk plan.

## License

MIT. See [LICENSE](LICENSE).
