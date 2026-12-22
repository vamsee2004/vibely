import { useCallback, useEffect, useRef, useState } from "react";

const MOODS = ["Happy", "Calm", "Excited", "Study", "Travel"];
const CHALLENGES = ["Share something blue", "Show your view", "Post your favourite food",
  "Share one thing you learned", "Capture a smile", "Show your workspace", "Post something from nature"];

async function api(path, { json, form, method } = {}) {
  const headers = { Authorization: `Bearer ${localStorage.getItem("token")}` };
  if (json) headers["Content-Type"] = "application/json";
  const res = await fetch("/api" + path, {
    method: method || (json || form ? "POST" : "GET"),
    headers,
    body: json ? JSON.stringify(json) : form,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && path !== "/login") {
      localStorage.clear();
      location.reload();
    }
    throw new Error(data.error || "Something went wrong");
  }
  return data;
}

const fail = (e) => alert(e.message);

function Login({ onLogin }) {
  const [mode, setMode] = useState("login");
  async function submit(e) {
    e.preventDefault();
    try {
      const data = await api("/" + mode, { json: Object.fromEntries(new FormData(e.target)) });
      localStorage.setItem("token", data.token);
      localStorage.setItem("username", data.username);
      onLogin(data.username);
    } catch (err) { fail(err); }
  }
  return (
    <main className="login">
      <h1 className="logo">Vibely</h1>
      <p>Share your mood, not just your photos.</p>
      <form className="card col" onSubmit={submit}>
        <input name="username" placeholder="Username" autoComplete="username" required />
        <input name="password" type="password" placeholder="Password (8+ characters)" minLength={8} required />
        <button className="primary">{mode === "login" ? "Log in" : "Create account"}</button>
      </form>
      <button className="link" onClick={() => setMode(mode === "login" ? "register" : "login")}>
        {mode === "login" ? "New here? Create an account" : "Have an account? Log in"}
      </button>
    </main>
  );
}

function Reel({ src }) {
  const ref = useRef(null);
  const [muted, setMuted] = useState(true);
  useEffect(() => {
    const video = ref.current;
    const watcher = new IntersectionObserver(
      ([entry]) => (entry.isIntersecting ? video.play().catch(() => {}) : video.pause()),
      { threshold: 0.6 });
    watcher.observe(video);
    return () => watcher.disconnect();
  }, []);
  return (
    <div className="reel">
      <video ref={ref} src={src} muted={muted} loop playsInline preload="metadata" />
      <button onClick={() => setMuted(!muted)}>{muted ? "Sound off" : "Sound on"}</button>
    </div>
  );
}

function Post({ post, onChange, onDelete }) {
  const act = (kind, json) => api(`/posts/${post.id}/${kind}`, { json, method: "POST" }).then(onChange, fail);
  const total = post.poll?.reduce((n, o) => n + o.votes, 0);
  async function comment(e) {
    e.preventDefault();
    const form = e.target;
    await act("comments", { text: form.text.value });
    form.reset();
  }
  async function remove() {
    if (!confirm("Delete this post?")) return;
    api(`/posts/${post.id}`, { method: "DELETE" }).then(() => onDelete(post.id), fail);
  }
  return (
    <article className="card col">
      <header className="row">
        <span className="avatar">{post.user[0].toUpperCase()}</span>
        <b>{post.user}</b>
        <span className="chip">{post.mood}</span>
        <small>{new Date(post.created * 1000).toLocaleDateString()}</small>
      </header>
      {post.locked ? (
        <p className="capsule">Time capsule. Opens {new Date(post.unlockAt * 1000).toLocaleString()}</p>
      ) : (
        <>
          {post.image && <img src={post.image} alt={post.text || "Post"} loading="lazy"
            onDoubleClick={() => !post.liked && act("like")} />}
          {post.video && <Reel src={post.video} />}
          {post.text && <p>{post.text}</p>}
          {post.poll?.map((o) => (
            <button key={o.key} className="poll" disabled={!!post.voted} onClick={() => act("vote", { choice: o.key })}>
              {o.text}
              {post.voted && <span>{Math.round((o.votes / total) * 100)}%</span>}
            </button>
          ))}
          <div className="row">
            <button onClick={() => act("like")}>{post.liked ? "♥" : "♡"} {post.likes}</button>
            <button onClick={() => act("save")}>{post.saved ? "★ Saved" : "☆ Save"}</button>
          </div>
          {post.comments.map((c) => <div key={c.id}><b>{c.user}</b> {c.text}</div>)}
          <form className="row" onSubmit={comment}>
            <input name="text" placeholder="Add a comment" required />
            <button>Send</button>
          </form>
        </>
      )}
      {post.mine && <button className="link" onClick={remove}>Delete</button>}
    </article>
  );
}

function Feed({ mode }) {
  const [posts, setPosts] = useState([]);
  const [mood, setMood] = useState("");
  const [q, setQ] = useState("");
  const [more, setMore] = useState(false);

  const load = useCallback(async (before) => {
    const params = new URLSearchParams({ mode, mood, q });
    if (before) params.set("before", before);
    const page = await api(`/posts?${params}`);
    setPosts((old) => (before ? [...old, ...page] : page));
    setMore(page.length === 10);
  }, [mode, mood, q]);

  useEffect(() => { load().catch(fail); }, [load]);

  return (
    <>
      <div className="row">
        <input placeholder="Search posts" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={mood} onChange={(e) => setMood(e.target.value)}>
          <option value="">All moods</option>
          {MOODS.map((m) => <option key={m}>{m}</option>)}
        </select>
      </div>
      {posts.map((p) => (
        <Post key={p.id} post={p}
          onChange={(next) => setPosts((all) => all.map((x) => (x.id === next.id ? next : x)))}
          onDelete={(id) => setPosts((all) => all.filter((x) => x.id !== id))} />
      ))}
      {!posts.length && <p className="empty">Nothing here yet.</p>}
      {more && <button onClick={() => load(posts.at(-1).id).catch(fail)}>Load more</button>}
    </>
  );
}

function Stories() {
  const [stories, setStories] = useState([]);
  const [open, setOpen] = useState(null);
  const load = () => api("/stories").then(setStories, fail);
  useEffect(() => { load(); }, []);
  async function add(e) {
    const file = e.target.files[0];
    if (!file) return;
    const form = new FormData();
    form.set("story", "1");
    form.set("image", file);
    await api("/posts", { form }).then(load, fail);
  }
  return (
    <>
      <div className="stories">
        <label className="story add">＋<input type="file" accept="image/*" hidden onChange={add} /></label>
        {stories.map((s) => (
          <button key={s.id} className="story" title={s.user} aria-label={`Story by ${s.user}`}
            style={{ backgroundImage: `url(${s.image})` }} onClick={() => setOpen(s)} />
        ))}
      </div>
      {open && (
        <div className="overlay" onClick={() => setOpen(null)}>
          <b>{open.user}</b>
          <img src={open.image} alt={`Story by ${open.user}`} />
          <small>Tap to close</small>
        </div>
      )}
    </>
  );
}

function Streak() {
  const [streak, setStreak] = useState(null);
  useEffect(() => {
    api(`/streak?offset=${-new Date().getTimezoneOffset()}`).then(setStreak, () => {});
  }, []);
  if (!streak) return null;
  return (
    <div className="card row">
      <b className="grow">{streak.days}-day streak</b>
      <small>{streak.postedToday ? "Done for today" : "Post today to keep it going"}</small>
    </div>
  );
}

function Create({ onDone }) {
  const [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault();
    const form = new FormData(e.target);
    const when = form.get("when");
    form.delete("when");
    if (when) form.set("unlockAt", Math.floor(new Date(when).getTime() / 1000));
    if (!form.get("image").size) form.delete("image");
    if (!form.get("video").size) form.delete("video");
    setBusy(true);
    try { await api("/posts", { form }); onDone(); }
    catch (err) { fail(err); setBusy(false); }
  }
  return (
    <form className="card col" onSubmit={submit}>
      <label>Photo post<input type="file" name="image" accept="image/*" /></label>
      <label>Or a reel (MP4 or WebM, under 50 MB)<input type="file" name="video" accept="video/mp4,video/webm" /></label>
      <textarea name="text" rows={4} placeholder="What's your vibe?" />
      <select name="mood">{MOODS.map((m) => <option key={m}>{m}</option>)}</select>
      <input name="optionA" placeholder="Poll option 1 (optional)" />
      <input name="optionB" placeholder="Poll option 2 (optional)" />
      <label>Time capsule: open on (optional)<input type="datetime-local" name="when" /></label>
      <button className="primary" disabled={busy}>{busy ? "Posting..." : "Post"}</button>
    </form>
  );
}

function People() {
  const [q, setQ] = useState("");
  const [users, setUsers] = useState([]);
  const [chat, setChat] = useState(null);
  const load = useCallback(() => api(`/users?q=${encodeURIComponent(q)}`).then(setUsers, fail), [q]);
  useEffect(() => { load(); }, [load]);
  if (chat) return <Chat user={chat} onBack={() => setChat(null)} />;
  return (
    <>
      <input placeholder="Find people" value={q} onChange={(e) => setQ(e.target.value)} />
      {users.map((u) => (
        <div key={u.id} className="card row">
          <span className="avatar">{u.username[0].toUpperCase()}</span>
          <span className="grow">
            <b>{u.username}</b>
            {u.match && <small className="match">Vibe Match: {u.mood}</small>}
          </span>
          <button onClick={() => api(`/users/${u.id}/follow`, { method: "POST" }).then(load, fail)}>
            {u.following ? "Following" : "Follow"}
          </button>
          <button onClick={() => setChat(u)}>Message</button>
        </div>
      ))}
    </>
  );
}

function Chat({ user, onBack }) {
  const [messages, setMessages] = useState([]);
  useEffect(() => {
    const load = () => api(`/messages/${user.id}`).then(setMessages).catch(() => {});
    load();
    const timer = setInterval(load, 3000);
    return () => clearInterval(timer);
  }, [user.id]);
  async function send(e) {
    e.preventDefault();
    const form = e.target;
    try {
      setMessages(await api(`/messages/${user.id}`, { json: { text: form.text.value } }));
      form.reset();
    } catch (err) { fail(err); }
  }
  return (
    <div className="col">
      <button className="link" onClick={onBack}>← {user.username}</button>
      {messages.map((m) => <div key={m.id} className={m.mine ? "bubble mine" : "bubble"}>{m.text}</div>)}
      <form className="row" onSubmit={send}>
        <input name="text" placeholder="Message" required />
        <button className="primary">Send</button>
      </form>
    </div>
  );
}

const TABS = { all: "Explore", reels: "Reels", following: "Following", create: "＋ Post", people: "People", saved: "Saved", mine: "Me" };

export default function App() {
  const [user, setUser] = useState(localStorage.getItem("username"));
  const [tab, setTab] = useState("all");
  const [dark, setDark] = useState(true);
  useEffect(() => { document.body.className = dark ? "" : "light"; }, [dark]);
  if (!user) return <Login onLogin={setUser} />;
  return (
    <>
      <main>
        <header className="row top">
          <h1 className="logo grow">Vibely</h1>
          <button onClick={() => setDark(!dark)}>{dark ? "Light" : "Dark"}</button>
          <button onClick={() => { localStorage.clear(); setUser(null); }}>Log out</button>
        </header>
        {tab === "all" && (
          <>
            <Stories />
            <Streak />
            <div className="challenge"><small>Today's challenge</small><b>{CHALLENGES[new Date().getDay()]}</b></div>
          </>
        )}
        {tab === "create" ? <Create onDone={() => setTab("all")} />
          : tab === "people" ? <People />
          : <Feed key={tab} mode={tab} />}
      </main>
      <nav>
        {Object.entries(TABS).map(([key, label]) => (
          <button key={key} className={tab === key ? "on" : ""} onClick={() => setTab(key)}>{label}</button>
        ))}
      </nav>
    </>
  );
}
