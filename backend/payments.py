"""Vibely Plus: monthly subscriptions through Razorpay.

A user gets Plus only from data the server reads from Razorpay, never from the browser.
"""
import base64
import hashlib
import hmac
import json
import os
import urllib.request

from flask import abort, g, jsonify, request

SETTINGS = ("RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RAZORPAY_PLAN_ID",
            "RAZORPAY_WEBHOOK_SECRET", "PLUS_PRICE")
# Statuses where Razorpay may still charge, so a second subscription must not be created.
LIVE = ("authenticated", "active", "pending", "halted", "paused")


def signed(secret, message, signature):
    expected = hmac.new(secret.encode(), message, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected.encode(), str(signature).encode())


def init_payments(app, db, auth, Subscription, now):
    for name in SETTINGS:
        app.config.setdefault(name, os.getenv(name, ""))

    def razorpay(method, path, data=None):
        key = f"{app.config['RAZORPAY_KEY_ID']}:{app.config['RAZORPAY_KEY_SECRET']}"
        req = urllib.request.Request(
            "https://api.razorpay.com/v1" + path, method=method,
            data=json.dumps(data).encode() if data is not None else None,
            headers={"Authorization": "Basic " + base64.b64encode(key.encode()).decode(),
                     "Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=15) as res:
            return json.load(res)

    app.config.setdefault("RAZORPAY_CALL", razorpay)

    def configured():
        return all(app.config[n] for n in SETTINGS[:3])

    def call(method, path, data=None):
        if not configured():
            abort(503, "Payments are not set up yet")
        try:
            return app.config["RAZORPAY_CALL"](method, path, data)
        except OSError:
            app.logger.exception("Razorpay request failed")
            abort(502, "Could not reach the payment service. Try again.")

    def sync(row):
        data = call("GET", f"/subscriptions/{row.razorpay_id}")
        row.status = data["status"]
        # current_end counts as paid only when the cycle has actually been charged.
        if row.status in ("active", "completed") and data.get("current_end"):
            row.paid_until = max(row.paid_until, data["current_end"])
        db.session.commit()

    def state(row):
        return jsonify(
            enabled=configured(), price=app.config["PLUS_PRICE"],
            plus=bool(row) and row.paid_until > now(),
            status=row.status if row else None,
            paidUntil=row.paid_until if row else 0,
            cancelling=bool(row) and row.cancelling)

    @app.get("/api/plus")
    @auth
    def plus_status():
        row = db.session.get(Subscription, g.user.id)
        # Covers a missed or delayed webhook.
        if row and configured() and row.paid_until <= now() and row.status in ("created", *LIVE):
            sync(row)
        return state(row)

    @app.post("/api/plus/subscribe")
    @auth
    def subscribe():
        row = db.session.get(Subscription, g.user.id)
        if row:
            sync(row)
            if row.paid_until > now() or row.status in LIVE:
                abort(409, "You already have a subscription")
        if not row or row.status != "created":
            data = call("POST", "/subscriptions", {
                "plan_id": app.config["RAZORPAY_PLAN_ID"], "total_count": 12,
                "customer_notify": 1, "notes": {"vibely_user_id": str(g.user.id)}})
            if not row:
                row = Subscription(user_id=g.user.id, paid_until=0)
                db.session.add(row)
            row.razorpay_id, row.status, row.cancelling = data["id"], data["status"], False
            db.session.commit()
        return jsonify(key=app.config["RAZORPAY_KEY_ID"], subscriptionId=row.razorpay_id)

    @app.post("/api/plus/verify")
    @auth
    def verify():
        row = db.session.get(Subscription, g.user.id)
        data = request.get_json(silent=True)
        data = data if isinstance(data, dict) else {}
        message = f"{data.get('razorpay_payment_id')}|{row.razorpay_id if row else ''}"
        if not row or not configured() or not signed(
                app.config["RAZORPAY_KEY_SECRET"], message.encode(), data.get("razorpay_signature", "")):
            abort(400, "Payment could not be verified")
        sync(row)
        return state(row)

    @app.post("/api/plus/cancel")
    @auth
    def cancel():
        row = db.session.get(Subscription, g.user.id)
        if not row or row.status not in LIVE or row.cancelling:
            abort(404, "No subscription to cancel")
        # An active subscription runs to the end of the paid month; others stop now.
        at_end = row.status == "active"
        data = call("POST", f"/subscriptions/{row.razorpay_id}/cancel", {"cancel_at_cycle_end": at_end})
        row.status, row.cancelling = data["status"], True
        db.session.commit()
        return state(row)

    @app.post("/api/razorpay/webhook")
    def webhook():
        secret = app.config["RAZORPAY_WEBHOOK_SECRET"]
        if not secret or not signed(secret, request.get_data(), request.headers.get("X-Razorpay-Signature", "")):
            abort(400, "Bad signature")
        try:
            razorpay_id = request.get_json()["payload"]["subscription"]["entity"]["id"]
        except (KeyError, TypeError):
            return jsonify(ok=True)  # not a subscription event
        row = Subscription.query.filter_by(razorpay_id=razorpay_id).first()
        if row:
            sync(row)  # read the current state, so repeated or late events are harmless
        return jsonify(ok=True)
