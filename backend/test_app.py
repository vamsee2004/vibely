import hashlib
import hmac
import io
import json
import time

from PIL import Image

from app import create_app


def test_main_flow(tmp_path):
    app = create_app({"SQLALCHEMY_DATABASE_URI": "sqlite://", "UPLOAD_DIR": str(tmp_path),
                      "SECRET_KEY": "test"})
    c = app.test_client()

    def join(name):
        r = c.post("/api/register", json={"username": name, "password": "password123"})
        return {"Authorization": "Bearer " + r.get_json()["token"]}

    a, b = join("alice"), join("bobby")
    assert c.get("/api/posts").status_code == 401

    photo = io.BytesIO()
    Image.new("RGB", (40, 40), "purple").save(photo, "PNG")
    photo.seek(0)
    r = c.post("/api/posts", headers=a, data={"text": "hello", "optionA": "Tea",
                                              "optionB": "Coffee", "image": (photo, "a.png")})
    assert r.status_code == 201
    pid = r.get_json()["id"]

    assert c.post(f"/api/posts/{pid}/like", headers=b).get_json()["likes"] == 1
    voted = c.post(f"/api/posts/{pid}/vote", headers=b, json={"choice": "a"}).get_json()
    assert voted["poll"][0]["votes"] == 1
    assert c.post(f"/api/posts/{pid}/comments", headers=b, json={"text": "nice"}).status_code == 200
    assert c.delete(f"/api/posts/{pid}", headers=b).status_code == 404

    users = c.get("/api/users", headers=b).get_json()
    alice = users[0]["id"]
    c.post(f"/api/users/{alice}/follow", headers=b)
    assert len(c.get("/api/posts?mode=following", headers=b).get_json()) == 1
    assert c.post(f"/api/messages/{alice}", headers=b, json={"text": "hi"}).get_json()[0]["mine"]

    c.post("/api/posts", headers=a, data={"text": "secret", "unlockAt": int(time.time()) + 3600})
    top = c.get("/api/posts", headers=b).get_json()[0]
    assert top["locked"] and "text" not in top
    assert c.get("/api/posts?q=secret", headers=b).get_json() == []
    assert c.delete(f"/api/posts/{pid}", headers=a).status_code == 200

    clip = (io.BytesIO(b"\x00\x00\x00\x18ftypmp42" + b"0" * 20), "a.mp4")
    assert c.post("/api/posts", headers=a, data={"video": clip}).status_code == 201
    assert c.get("/api/posts?mode=reels", headers=b).get_json()[0]["video"]
    assert all(not p.get("video") for p in c.get("/api/posts", headers=b).get_json())
    bad = (io.BytesIO(b"not a video at all"), "a.mp4")
    assert c.post("/api/posts", headers=a, data={"video": bad}).status_code == 400
    assert c.get("/api/streak", headers=a).get_json()["days"] == 1


def test_plus_subscription(tmp_path):
    remote = {"id": "sub_1", "status": "created", "current_end": None}
    calls = []

    def fake(method, path, data=None):
        calls.append((method, path, data))
        if path.endswith("/cancel"):
            return dict(remote)  # stays active until the cycle ends
        return dict(remote)

    app = create_app({"SQLALCHEMY_DATABASE_URI": "sqlite://", "UPLOAD_DIR": str(tmp_path),
                      "SECRET_KEY": "test", "RAZORPAY_KEY_ID": "k", "RAZORPAY_KEY_SECRET": "s",
                      "RAZORPAY_PLAN_ID": "plan_1", "RAZORPAY_WEBHOOK_SECRET": "w",
                      "RAZORPAY_CALL": fake})
    c = app.test_client()
    r = c.post("/api/register", json={"username": "alice", "password": "password123"})
    a = {"Authorization": "Bearer " + r.get_json()["token"]}
    c.post("/api/posts", headers=a, data={"text": "hi"})

    def sign(secret, message):
        return hmac.new(secret.encode(), message, hashlib.sha256).hexdigest()

    assert c.post("/api/plus/subscribe", headers=a).get_json()["subscriptionId"] == "sub_1"
    c.post("/api/plus/subscribe", headers=a)  # an unpaid one is reused
    assert sum(m == "POST" for m, _, _ in calls) == 1

    forged = {"razorpay_payment_id": "pay_1", "razorpay_signature": "bad"}
    assert c.post("/api/plus/verify", headers=a, json=forged).status_code == 400
    assert not c.get("/api/posts", headers=a).get_json()[0]["plus"]

    # Authorised but not yet charged: no badge.
    remote.update(status="authenticated")
    good = {"razorpay_payment_id": "pay_1", "razorpay_signature": sign("s", b"pay_1|sub_1")}
    assert not c.post("/api/plus/verify", headers=a, json=good).get_json()["plus"]
    assert c.post("/api/plus/subscribe", headers=a).status_code == 409

    remote.update(status="active", current_end=int(time.time()) + 3600)
    body = json.dumps({"payload": {"subscription": {"entity": {"id": "sub_1"}}}}).encode()

    def hook(signature):
        return c.post("/api/razorpay/webhook", data=body, content_type="application/json",
                      headers={"X-Razorpay-Signature": signature})

    assert hook("bad").status_code == 400
    assert hook(sign("w", body)).status_code == 200
    assert c.get("/api/posts", headers=a).get_json()[0]["plus"]

    assert c.post("/api/plus/cancel", headers=a).get_json()["cancelling"]
    assert calls[-1][2] == {"cancel_at_cycle_end": True}
    assert c.get("/api/plus", headers=a).get_json()["plus"]  # keeps the paid month
