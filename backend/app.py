import os
import secrets
import time
import uuid
from functools import wraps
from pathlib import Path

from flask import Flask, abort, g, jsonify, request, send_from_directory
from flask_sqlalchemy import SQLAlchemy
from itsdangerous import BadSignature, URLSafeTimedSerializer
from PIL import Image, ImageOps
from sqlalchemy.exc import IntegrityError
from werkzeug.security import check_password_hash, generate_password_hash

from payments import init_payments

BASE = Path(__file__).parent
DIST = BASE.parent / "frontend" / "dist"
MOODS = ["Happy", "Calm", "Excited", "Study", "Travel"]
# Accounts that exist on a fresh database, so a new visitor can look around at once.
DEMO_USER = ("vibely", "vibely123")
DEMO_USERS = [DEMO_USER, ("maya", "vibely123"), ("arjun", "vibely123")]
db = SQLAlchemy()


def now():
    return int(time.time())


class User(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    username = db.Column(db.String(30), unique=True, nullable=False)
    password = db.Column(db.String(255), nullable=False)


class Follow(db.Model):
    follower_id = db.Column(db.ForeignKey("user.id"), primary_key=True)
    followed_id = db.Column(db.ForeignKey("user.id"), primary_key=True)


class Post(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.ForeignKey("user.id"), nullable=False, index=True)
    text = db.Column(db.String(2000), default="")
    image = db.Column(db.String(80))
    video = db.Column(db.String(80))
    mood = db.Column(db.String(20), default="Happy")
    is_story = db.Column(db.Boolean, default=False, index=True)
    created = db.Column(db.Integer, default=now, index=True)
    unlock_at = db.Column(db.Integer, default=0)
    option_a = db.Column(db.String(80))
    option_b = db.Column(db.String(80))
    author = db.relationship(User)


class Reaction(db.Model):
    """One row per user, post and kind: like, save or vote."""
    user_id = db.Column(db.ForeignKey("user.id"), primary_key=True)
    post_id = db.Column(db.ForeignKey("post.id"), primary_key=True, index=True)
    kind = db.Column(db.String(8), primary_key=True)
    choice = db.Column(db.String(1))


class Comment(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    post_id = db.Column(db.ForeignKey("post.id"), nullable=False, index=True)
    user_id = db.Column(db.ForeignKey("user.id"), nullable=False)
    text = db.Column(db.String(500), nullable=False)
    author = db.relationship(User)


class Message(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    sender_id = db.Column(db.ForeignKey("user.id"), nullable=False, index=True)
    receiver_id = db.Column(db.ForeignKey("user.id"), nullable=False, index=True)
    text = db.Column(db.String(1000), nullable=False)


class Subscription(db.Model):
    user_id = db.Column(db.ForeignKey("user.id"), primary_key=True)
    razorpay_id = db.Column(db.String(40), unique=True, nullable=False)
    status = db.Column(db.String(20), nullable=False)
    paid_until = db.Column(db.Integer, default=0, nullable=False)
    cancelling = db.Column(db.Boolean, default=False, nullable=False)


def is_plus(user_id):
    row = db.session.get(Subscription, user_id)
    return bool(row) and row.paid_until > now()


def secret_key():
    if os.getenv("SECRET_KEY"):
        return os.environ["SECRET_KEY"]
    path = BASE / ".secret"
    if not path.exists():
        path.write_text(secrets.token_hex(32))
    return path.read_text()


def create_app(config=None):
    app = Flask(__name__, static_folder=None)
    app.config.update(
        SQLALCHEMY_DATABASE_URI=os.getenv("DATABASE_URL", f"sqlite:///{BASE / 'vibely.db'}"),
        UPLOAD_DIR=str(BASE / "uploads"),
        MAX_CONTENT_LENGTH=50 * 1024 * 1024,
    )
    app.config.update(config or {})
    app.config.setdefault("SECRET_KEY", None)
    app.config["SECRET_KEY"] = app.config["SECRET_KEY"] or secret_key()
    Path(app.config["UPLOAD_DIR"]).mkdir(parents=True, exist_ok=True)
    db.init_app(app)
    signer = URLSafeTimedSerializer(app.config["SECRET_KEY"], salt="auth")

    def body():
        data = request.get_json(silent=True)
        return data if isinstance(data, dict) else {}

    def auth(view):
        @wraps(view)
        def wrapped(*args, **kwargs):
            token = request.headers.get("Authorization", "").removeprefix("Bearer ")
            try:
                g.user = db.session.get(User, signer.loads(token, max_age=7 * 86400))
            except BadSignature:
                g.user = None
            if not g.user:
                abort(401, "Please log in")
            return view(*args, **kwargs)
        return wrapped

    @app.errorhandler(400)
    @app.errorhandler(401)
    @app.errorhandler(404)
    @app.errorhandler(409)
    @app.errorhandler(413)
    @app.errorhandler(502)
    @app.errorhandler(503)
    def error(e):
        return jsonify(error=e.description), e.code

    def session_for(user):
        return jsonify(token=signer.dumps(user.id), username=user.username)

    @app.post("/api/register")
    def register():
        name = str(body().get("username", "")).strip().lower()
        password = str(body().get("password", ""))
        if not (3 <= len(name) <= 30 and name.replace("_", "").isalnum()):
            abort(400, "Username: 3-30 letters, numbers or _")
        if len(password) < 8:
            abort(400, "Password needs at least 8 characters")
        user = User(username=name, password=generate_password_hash(password))
        db.session.add(user)
        try:
            db.session.commit()
        except IntegrityError:
            db.session.rollback()
            abort(409, "Username is taken")
        return session_for(user)

    @app.post("/api/login")
    def login():
        name = str(body().get("username", "")).strip().lower()
        user = User.query.filter_by(username=name).first()
        if not user or not check_password_hash(user.password, str(body().get("password", ""))):
            abort(401, "Wrong username or password")
        return session_for(user)

    @app.post("/api/password")
    @auth
    def change_password():
        current = str(body().get("current", ""))
        new = str(body().get("next", ""))
        if not check_password_hash(g.user.password, current):
            abort(400, "The current password is wrong")
        if len(new) < 8:
            abort(400, "Password needs at least 8 characters")
        g.user.password = generate_password_hash(new)
        db.session.commit()
        return jsonify(ok=True)

    def save_image(file):
        try:
            img = ImageOps.exif_transpose(Image.open(file)).convert("RGB")
        except Exception:
            abort(400, "That file is not a supported image")
        img.thumbnail((1280, 1280))
        name = f"{uuid.uuid4().hex}.jpg"
        # Re-saving drops metadata such as GPS location.
        img.save(Path(app.config["UPLOAD_DIR"]) / name, quality=82)
        return name

    def save_video(file):
        head = file.stream.read(12)
        file.stream.seek(0)
        if head[4:8] == b"ftyp":
            ext = "mp4"
        elif head[:4] == b"\x1a\x45\xdf\xa3":
            ext = "webm"
        else:
            abort(400, "Reels must be MP4 or WebM video")
        name = f"{uuid.uuid4().hex}.{ext}"
        file.save(Path(app.config["UPLOAD_DIR"]) / name)
        return name

    def top_mood(user_id):
        row = (db.session.query(Post.mood).filter_by(user_id=user_id, is_story=False).group_by(Post.mood)
               .order_by(db.func.count().desc(), Post.mood).first())
        return row[0] if row else None

    def view(post):
        data = dict(id=post.id, user=post.author.username, plus=is_plus(post.user_id), mood=post.mood,
                    created=post.created, unlockAt=post.unlock_at,
                    mine=post.user_id == g.user.id, locked=post.unlock_at > now())
        if data["locked"]:
            return data
        rows = Reaction.query.filter_by(post_id=post.id).all()
        mine = {r.kind: r.choice for r in rows if r.user_id == g.user.id}
        poll = None
        if post.option_a:
            poll = [dict(key=k, text=t, votes=sum(r.kind == "vote" and r.choice == k for r in rows))
                    for k, t in (("a", post.option_a), ("b", post.option_b))]
        comments = Comment.query.filter_by(post_id=post.id).order_by(Comment.id).all()
        data.update(video=f"/uploads/{post.video}" if post.video else None,
                    text=post.text, image=f"/uploads/{post.image}" if post.image else None,
                    likes=sum(r.kind == "like" for r in rows), liked="like" in mine,
                    saved="save" in mine, poll=poll, voted=mine.get("vote"),
                    comments=[dict(id=c.id, user=c.author.username, text=c.text) for c in comments])
        return data

    def visible_post(post_id):
        post = db.session.get(Post, post_id)
        if not post or (post.unlock_at > now()):
            abort(404, "Post not available")
        return post

    @app.get("/api/posts")
    @auth
    def posts():
        query = Post.query.filter_by(is_story=False)
        mode = request.args.get("mode", "all")
        if mode == "reels":
            query = query.filter(Post.video.isnot(None))
        elif mode in ("all", "following"):
            query = query.filter(Post.video.is_(None))
        if mode == "following":
            followed = db.session.query(Follow.followed_id).filter_by(follower_id=g.user.id)
            query = query.filter(Post.user_id.in_(followed))
        elif mode == "saved":
            saved = db.session.query(Reaction.post_id).filter_by(user_id=g.user.id, kind="save")
            query = query.filter(Post.id.in_(saved))
        elif mode == "mine":
            query = query.filter_by(user_id=g.user.id)
        if request.args.get("mood") in MOODS:
            query = query.filter_by(mood=request.args["mood"])
        search = request.args.get("q", "").strip()
        if search:
            query = query.filter(Post.text.icontains(search, autoescape=True), Post.unlock_at <= now())
        before = request.args.get("before", type=int)
        if before:
            query = query.filter(Post.id < before)
        return jsonify([view(p) for p in query.order_by(Post.id.desc()).limit(10)])

    @app.post("/api/posts")
    @auth
    def create_post():
        form = request.form
        text = form.get("text", "").strip()[:2000]
        file = request.files.get("image")
        story = form.get("story") == "1"
        video = request.files.get("video")
        a, b = form.get("optionA", "").strip()[:80], form.get("optionB", "").strip()[:80]
        if story and not file:
            abort(400, "A story needs a photo")
        if not text and not file and not video:
            abort(400, "Write something or add a photo or video")
        if video and (file or story or form.get("unlockAt")):
            abort(400, "A reel is a video only, without photo or time capsule")
        if bool(a) != bool(b):
            abort(400, "A poll needs two options")
        post = Post(user_id=g.user.id, text=text, is_story=story,
                    mood=form.get("mood") if form.get("mood") in MOODS else "Happy",
                    unlock_at=0 if story else form.get("unlockAt", 0, type=int),
                    option_a=a or None, option_b=b or None,
                    image=save_image(file) if file else None,
                    video=save_video(video) if video else None)
        db.session.add(post)
        db.session.commit()
        return jsonify(id=post.id), 201

    @app.delete("/api/posts/<int:post_id>")
    @auth
    def delete_post(post_id):
        post = db.session.get(Post, post_id)
        if not post or post.user_id != g.user.id:
            abort(404, "Post not found")
        Reaction.query.filter_by(post_id=post_id).delete()
        Comment.query.filter_by(post_id=post_id).delete()
        for name in filter(None, (post.image, post.video)):
            (Path(app.config["UPLOAD_DIR"]) / name).unlink(missing_ok=True)
        db.session.delete(post)
        db.session.commit()
        return jsonify(ok=True)

    @app.post("/api/posts/<int:post_id>/<any(like,save,vote):kind>")
    @auth
    def react(post_id, kind):
        post = visible_post(post_id)
        choice = body().get("choice")
        if kind == "vote" and (not post.option_a or choice not in ("a", "b")):
            abort(400, "Invalid vote")
        row = db.session.get(Reaction, (g.user.id, post_id, kind))
        if row and kind != "vote":
            db.session.delete(row)
        elif not row:
            db.session.add(Reaction(user_id=g.user.id, post_id=post_id, kind=kind,
                                    choice=choice if kind == "vote" else None))
        db.session.commit()
        return jsonify(view(post))

    @app.post("/api/posts/<int:post_id>/comments")
    @auth
    def comment(post_id):
        post = visible_post(post_id)
        text = str(body().get("text", "")).strip()[:500]
        if not text:
            abort(400, "Comment is empty")
        db.session.add(Comment(post_id=post_id, user_id=g.user.id, text=text))
        db.session.commit()
        return jsonify(view(post))

    @app.get("/api/stories")
    @auth
    def stories():
        rows = (Post.query.filter(Post.is_story, Post.created > now() - 86400)
                .order_by(Post.id.desc()).limit(30))
        return jsonify([dict(id=p.id, user=p.author.username, image=f"/uploads/{p.image}") for p in rows])

    @app.get("/api/users")
    @auth
    def users():
        search = request.args.get("q", "").strip()
        query = User.query.filter(User.id != g.user.id)
        if search:
            query = query.filter(User.username.icontains(search, autoescape=True))
        followed = {f.followed_id for f in Follow.query.filter_by(follower_id=g.user.id)}
        mine = top_mood(g.user.id)
        found = []
        for u in query.order_by(User.username).limit(30):
            mood = top_mood(u.id)
            found.append(dict(id=u.id, username=u.username, plus=is_plus(u.id), following=u.id in followed,
                              mood=mood, match=bool(mine) and mood == mine))
        return jsonify(sorted(found, key=lambda u: not u["match"]))

    @app.get("/api/streak")
    @auth
    def streak():
        offset = max(-840, min(840, request.args.get("offset", 0, type=int))) * 60
        days = {(row[0] + offset) // 86400
                for row in db.session.query(Post.created).filter_by(user_id=g.user.id)}
        day = (now() + offset) // 86400
        posted_today = day in days
        if not posted_today:
            day -= 1
        count = 0
        while day in days:
            count, day = count + 1, day - 1
        return jsonify(days=count, postedToday=posted_today)

    def other_user(user_id):
        user = db.session.get(User, user_id)
        if not user or user.id == g.user.id:
            abort(404, "User not found")
        return user

    @app.post("/api/users/<int:user_id>/follow")
    @auth
    def follow(user_id):
        other_user(user_id)
        row = db.session.get(Follow, (g.user.id, user_id))
        if row:
            db.session.delete(row)
        else:
            db.session.add(Follow(follower_id=g.user.id, followed_id=user_id))
        db.session.commit()
        return jsonify(following=not row)

    @app.route("/api/messages/<int:user_id>", methods=["GET", "POST"])
    @auth
    def messages(user_id):
        other_user(user_id)
        if request.method == "POST":
            text = str(body().get("text", "")).strip()[:1000]
            if not text:
                abort(400, "Message is empty")
            db.session.add(Message(sender_id=g.user.id, receiver_id=user_id, text=text))
            db.session.commit()
        pair = db.or_(
            db.and_(Message.sender_id == g.user.id, Message.receiver_id == user_id),
            db.and_(Message.sender_id == user_id, Message.receiver_id == g.user.id))
        rows = Message.query.filter(pair).order_by(Message.id.desc()).limit(50).all()
        return jsonify([dict(id=m.id, text=m.text, mine=m.sender_id == g.user.id) for m in reversed(rows)])

    @app.get("/api/inbox")
    @auth
    def inbox():
        me = g.user.id
        rows = (Message.query.filter(db.or_(Message.sender_id == me, Message.receiver_id == me))
                .order_by(Message.id.desc()).limit(500).all())
        chats = {}
        for m in rows:
            other = m.receiver_id if m.sender_id == me else m.sender_id
            if other not in chats:
                chats[other] = dict(id=other, username=db.session.get(User, other).username,
                                    last=m.text, mine=m.sender_id == me)
        return jsonify(list(chats.values()))

    init_payments(app, db, auth, Subscription, now)

    @app.get("/uploads/<path:name>")
    def uploads(name):
        return send_from_directory(app.config["UPLOAD_DIR"], name)

    @app.get("/")
    @app.get("/<path:path>")
    def frontend(path="index.html"):
        if path.startswith("api/"):
            abort(404, "Not found")
        return send_from_directory(DIST, path if (DIST / path).is_file() else "index.html")

    with app.app_context():
        db.create_all()
        seed_demo()
    return app


def seed_demo():
    """Add the demo accounts and a few posts on the first run. Never removes data."""
    added = False
    for name, password in DEMO_USERS:
        if not User.query.filter_by(username=name).first():
            db.session.add(User(username=name, password=generate_password_hash(password)))
            added = True
    if added:
        db.session.commit()
    first = User.query.filter_by(username=DEMO_USER[0]).first()
    if first and not Post.query.filter_by(user_id=first.id).first():
        starters = [("Happy", "First day on Vibely. Say hello in the comments."),
                    ("Travel", "The best views are the ones you walk to."),
                    ("Study", "Small steps every day beat one long night.")]
        for mood, text in starters:
            db.session.add(Post(user_id=first.id, mood=mood, text=text))
        db.session.commit()


if __name__ == "__main__":
    create_app().run(port=5000)
