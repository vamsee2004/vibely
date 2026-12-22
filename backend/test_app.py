import io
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
