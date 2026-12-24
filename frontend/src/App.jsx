import { useCallback, useEffect, useRef, useState } from "react";
import {
  Bookmark, Check, ChevronLeft, Compass, CreditCard, Film, Heart, Home, LogOut,
  MessageCircle, Plus as PlusIcon, Send, Settings as SettingsIcon, Trash2, User, UserPlus,
  Users,
  Volume2, VolumeX, X, Zap,
} from "lucide-react";

const MOODS = ["Happy", "Calm", "Excited", "Study", "Travel"];
const CHALLENGES = ["Share something blue", "Show your view", "Post your favourite food",
  "Share one thing you learned", "Capture a smile", "Show your workspace", "Post something from nature"];

async function api(path, { json, form, method } = {}) {
  const headers = { Authorization: `Bearer ${localStorage.getItem("token")}` };
  if (json) headers["Content-Type"] = "application/json";
  let res;
  try {
    res = await fetch("/api" + path, {
      method: method || (json || form ? "POST" : "GET"),
      headers,
      body: json ? JSON.stringify(json) : form,
    });
  } catch {
    throw new Error("Cannot reach the server. Check that the backend is running.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && path !== "/login") {
      localStorage.clear();
      location.reload();
    }
    throw new Error(data.error || `Server error (${res.status}). Check that the backend is running.`);
  }
  return data;
}

const fail = (e) => alert(e.message);

const Bolt = () => <Zap className="bolt" size={14} title="Vibely Plus" aria-label="Vibely Plus subscriber" />;

function loadCheckout() {
  if (window.Razorpay) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.onload = resolve;
    script.onerror = () => { script.remove(); reject(new Error("Could not load the payment window")); };
    document.body.appendChild(script);
  });
}

function Plus() {
  const [plan, setPlan] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = () => api("/plus").then(setPlan, fail);
  useEffect(() => { load(); }, []);

  async function subscribe() {
    setBusy(true);
    try {
      await loadCheckout();
      const { key, subscriptionId } = await api("/plus/subscribe", { method: "POST" });
      new window.Razorpay({
        key,
        subscription_id: subscriptionId,
        name: "Vibely Plus",
        description: "Monthly subscription",
        handler: (result) => api("/plus/verify", { json: result }).then(setPlan, fail).finally(() => setBusy(false)),
        modal: { ondismiss: () => setBusy(false) },
      }).open();
    } catch (err) { fail(err); setBusy(false); load(); }
  }

  function cancel() {
    if (!confirm("Cancel your subscription?")) return;
    api("/plus/cancel", { method: "POST" }).then(setPlan, fail);
  }

  if (!plan) return null;
  const live = ["authenticated", "active", "pending", "halted", "paused"].includes(plan.status);
  return (
    <div className="card col">
      <h2>Vibely Plus <Bolt /></h2>
      <p>Get the lightning badge next to your name.{plan.price && ` ${plan.price}, renews automatically.`}</p>
      {!plan.enabled && <p>Payments are not set up yet.</p>}
      {plan.plus && <p><b>You're subscribed.</b> Paid until {new Date(plan.paidUntil * 1000).toLocaleDateString()}.</p>}
      {live && !plan.plus && !plan.cancelling && <p>Your payment is being processed.</p>}
      {plan.cancelling && <p>Cancelled. You won't be charged again.</p>}
      {plan.enabled && !plan.plus && !live && (
        <button className="primary" disabled={busy} onClick={subscribe}>{busy ? "Opening..." : "Subscribe"}</button>
      )}
      {live && !plan.cancelling && <button className="link" onClick={cancel}>Cancel subscription</button>}
      <button className="link" onClick={load}>Refresh status</button>
    </div>
  );
}

function Login({ onLogin }) {
  const [mode, setMode] = useState("login");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const creating = mode === "register";

  function switchMode() {
    setMode(creating ? "login" : "register");
    setError("");
  }

  async function signIn(path, data) {
    setError("");
    setBusy(true);
    try {
      const session = await api(path, { json: data });
      localStorage.setItem("token", session.token);
      localStorage.setItem("username", session.username);
      onLogin(session.username);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    const data = Object.fromEntries(new FormData(e.target));
    data.username = String(data.username || "").trim();
    await signIn("/" + mode, data);
  }

  function useDemo() {
    if (busy) return;
    signIn("/login", { username: "vibely", password: "vibely123" });
  }

  return (
    <main className="login">
      <h1 className="logo">Vibely</h1>
      <p>Share your mood, not just your photos.</p>
      <form className="card col" onSubmit={submit}>
        <input name="username" placeholder="Username" autoComplete="username" maxLength={30} required />
        <input name="password" type="password" autoComplete={creating ? "new-password" : "current-password"}
          placeholder={creating ? "Password (8+ characters)" : "Password"}
          minLength={creating ? 8 : undefined} required />
        {error && <p className="error" role="alert">{error}</p>}
        <button className="primary" disabled={busy}>
          {busy ? "Please wait..." : creating ? "Create account" : "Log in"}
        </button>
      </form>
      <button className="link" onClick={switchMode}>
        {creating ? "Have an account? Log in" : "New here? Create an account"}
      </button>
      <button className="link" disabled={busy} onClick={useDemo}>Look around with the demo account</button>
      {creating && <small>Usernames: 3 to 30 letters, numbers or _</small>}
    </main>
  );
}

function when(ts) {
  const mins = Math.round((Date.now() - ts * 1000) / 60000);
  if (mins < 1) return "now";
  if (mins < 60) return `${mins}m`;
  if (mins < 1440) return `${Math.round(mins / 60)}h`;
  if (mins < 10080) return `${Math.round(mins / 1440)}d`;
  return new Date(ts * 1000).toLocaleDateString();
}

function Reel({ src, onDoubleTap, muted = true }) {
  const ref = useRef(null);
  useEffect(() => {
    const video = ref.current;
    const watcher = new IntersectionObserver(
      ([entry]) => (entry.isIntersecting ? video.play().catch(() => {}) : video.pause()),
      { threshold: 0.6 });
    watcher.observe(video);
    return () => watcher.disconnect();
  }, []);
  return (
    <div className="post-media" onDoubleClick={onDoubleTap}>
      <video ref={ref} src={src} muted={muted} loop playsInline preload="metadata" />
      <button className="media-sound" aria-label={muted ? "Turn sound on" : "Turn sound off"}
        title={muted ? "Sound off" : "Sound on"} onClick={() => setMuted(!muted)}>
        {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
      </button>
    </div>
  );
}

function Post({ post, onChange, onDelete }) {
  const act = (kind, json) => api(`/posts/${post.id}/${kind}`, { json, method: "POST" }).then(onChange, fail);
  const total = post.poll?.reduce((n, o) => n + o.votes, 0);
  const [burst, setBurst] = useState(0);
  const input = useRef(null);
  function doubleTap() {
    if (!post.liked) act("like");
    setBurst(Date.now());
  }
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
    <article className="post card">
      <header className="post-head row">
        <span className="avatar">{post.user[0].toUpperCase()}</span>
        <span className="grow post-meta">
          <b>{post.user} {post.plus && <Bolt />}</b>
          <small>{post.mood} · {when(post.created)}</small>
        </span>
        {post.mine && (
          <button className="icon-btn flat" aria-label="Delete post" title="Delete post" onClick={remove}>
            <Trash2 size={17} />
          </button>
        )}
      </header>
      {post.locked ? (
        <p className="capsule">Time capsule. Opens {new Date(post.unlockAt * 1000).toLocaleString()}</p>
      ) : (
        <>
          {(post.image || post.video) && (
            <div className="post-media" onDoubleClick={doubleTap}>
              {post.image ? <img src={post.image} alt={post.text || `Post by ${post.user}`} loading="lazy" />
                : <Reel src={post.video} onDoubleTap={doubleTap} />}
              {burst > 0 && (
                <span key={burst} className="heart-pop" onAnimationEnd={() => setBurst(0)}>
                  <Heart size={92} fill="currentColor" strokeWidth={0} />
                </span>
              )}
            </div>
          )}
          <div className="post-body col">
            <div className="actions">
              <button className={post.liked ? "liked" : ""} aria-label="Like" aria-pressed={post.liked} onClick={() => act("like")}>
                <Heart size={23} fill={post.liked ? "currentColor" : "none"} />
              </button>
              <button aria-label="Comment" onClick={() => input.current?.focus()}>
                <MessageCircle size={23} />
              </button>
              <button className={post.saved ? "saved" : ""} aria-label="Save" aria-pressed={post.saved} onClick={() => act("save")}>
                <Bookmark size={23} fill={post.saved ? "currentColor" : "none"} />
              </button>
            </div>
            {post.likes > 0 && <b className="likes">{post.likes} {post.likes === 1 ? "like" : "likes"}</b>}
            {post.text && <p className="caption"><b>{post.user}</b> {post.text}</p>}
            {post.poll?.map((o) => (
              <button key={o.key} className="poll" disabled={!!post.voted} onClick={() => act("vote", { choice: o.key })}>
                {o.text}
                {post.voted && <span>{Math.round((o.votes / total) * 100)}%</span>}
              </button>
            ))}
            {post.comments.map((c) => <div key={c.id} className="comment"><b>{c.user}</b> {c.text}</div>)}
            <form className="row comment-form" onSubmit={comment}>
              <input ref={input} name="text" placeholder="Add a comment…" required />
              <button aria-label="Send comment"><Send size={16} /></button>
            </form>
          </div>
        </>
      )}
    </article>
  );
}

function VibeCard() {
  const [posts, setPosts] = useState([]);
  const [note, setNote] = useState("");
  useEffect(() => { api("/posts?mode=mine").then(setPosts, fail); }, []);
  if (!posts.length) return null;
  const counts = MOODS.map((m) => [m, posts.filter((p) => p.mood === m).length])
    .filter(([, n]) => n).sort((x, y) => y[1] - x[1]);
  const text = `My vibe on Vibely is mostly ${counts[0][0]}. Join me: ${location.origin}`;
  async function share() {
    try {
      if (navigator.share) await navigator.share({ text });
      else { await navigator.clipboard.writeText(text); setNote("Copied. Paste it anywhere."); }
    } catch (e) {
      if (e.name !== "AbortError") setNote(text);
    }
  }
  return (
    <section className="card vibe col">
      <small>Your last {posts.length} {posts.length === 1 ? "post" : "posts"}</small>
      <h2>Mostly {counts[0][0]}</h2>
      {counts.map(([m, n]) => (
        <div key={m} className="bar">
          <span>{m}</span><i style={{ width: `${(n / posts.length) * 60}%` }} /><span>{n}</span>
        </div>
      ))}
      <button onClick={share}>Share my vibe</button>
      {note && <small>{note}</small>}
    </section>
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
      {mode === "mine" && <VibeCard />}
      <div className="row">
        <input placeholder="Search posts" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      <div className="chips" role="group" aria-label="Filter by mood">
        {["", ...MOODS].map((m) => (
          <button key={m} className={mood === m ? "on" : ""} aria-pressed={mood === m}
            onClick={() => setMood(m)}>{m || "All moods"}</button>
        ))}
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

function Reels() {
  const [posts, setPosts] = useState([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    api("/posts?mode=reels")
      .then((page) => { setPosts(page); setLoading(false); })
      .catch((e) => { setError(e.message); setLoading(false); });
  }, []);
  const change = (next) => setPosts((all) => all.map((p) => (p.id === next.id ? next : p)));
  if (loading) return <p className="empty">Loading reels…</p>;
  if (error) return <p className="error">{error}</p>;
  if (!posts.length) return <p className="empty">No reels yet. Post a video to start.</p>;
  return (
    <div className="reels">
      {posts.map((p) => <ReelCard key={p.id} post={p} onChange={change} />)}
    </div>
  );
}

function ReelCard({ post, onChange }) {
  const act = (kind, json) => api(`/posts/${post.id}/${kind}`, { json, method: "POST" }).then(onChange, fail);
  const [muted, setMuted] = useState(true);
  const [burst, setBurst] = useState(0);
  const [sheet, setSheet] = useState(false);
  const video = useRef(null);
  useEffect(() => {
    const el = video.current;
    const watcher = new IntersectionObserver(
      ([entry]) => (entry.isIntersecting ? el.play().catch(() => {}) : el.pause()),
      { threshold: 0.7 });
    watcher.observe(el);
    return () => watcher.disconnect();
  }, []);
  function doubleTap() {
    if (!post.liked) act("like");
    setBurst(Date.now());
  }
  async function comment(e) {
    e.preventDefault();
    const form = e.target;
    await act("comments", { text: form.text.value });
    form.reset();
  }
  return (
    <article className="reel-card">
      <video ref={video} src={post.video} muted={muted} loop playsInline preload="metadata" onDoubleClick={doubleTap} />
      {burst > 0 && (
        <span key={burst} className="heart-pop" onAnimationEnd={() => setBurst(0)}>
          <Heart size={100} fill="currentColor" strokeWidth={0} />
        </span>
      )}
      <div className="reel-side">
        <button className={post.liked ? "liked" : ""} aria-label="Like" aria-pressed={post.liked} onClick={() => act("like")}>
          <Heart size={27} fill={post.liked ? "currentColor" : "none"} /><small>{post.likes}</small>
        </button>
        <button aria-label="Comments" onClick={() => setSheet(!sheet)}>
          <MessageCircle size={27} /><small>{post.comments.length}</small>
        </button>
        <button className={post.saved ? "saved" : ""} aria-label="Save" aria-pressed={post.saved} onClick={() => act("save")}>
          <Bookmark size={27} fill={post.saved ? "currentColor" : "none"} />
        </button>
        <button aria-label={muted ? "Turn sound on" : "Turn sound off"} onClick={() => setMuted(!muted)}>
          {muted ? <VolumeX size={24} /> : <Volume2 size={24} />}
        </button>
      </div>
      <div className="reel-info">
        <b>{post.user} {post.plus && <Bolt />}</b>
        {post.text && <p>{post.text}</p>}
        <small>{post.mood} · {when(post.created)}</small>
      </div>
      {sheet && (
        <div className="reel-sheet">
          <div className="row">
            <b className="grow">Comments</b>
            <button className="icon-btn flat" aria-label="Close comments" onClick={() => setSheet(false)}><X size={16} /></button>
          </div>
          <div className="reel-sheet-list">
            {!post.comments.length && <small>No comments yet.</small>}
            {post.comments.map((c) => <div key={c.id} className="comment"><b>{c.user}</b> {c.text}</div>)}
          </div>
          <form className="row comment-form" onSubmit={comment}>
            <input name="text" placeholder="Add a comment…" required />
            <button aria-label="Send comment"><Send size={16} /></button>
          </form>
        </div>
      )}
    </article>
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
  const [error, setError] = useState("");
  const [preview, setPreview] = useState(null);
  const [length, setLength] = useState(0);
  const [picked, setPicked] = useState("Happy");
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview.url); }, [preview]);
  function choose(e) {
    const file = e.target.files[0];
    const other = e.target.form.elements[e.target.name === "image" ? "video" : "image"];
    other.value = "";
    setPreview(file ? { url: URL.createObjectURL(file), video: e.target.name === "video" } : null);
  }
  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    const form = new FormData(e.target);
    const when = form.get("when");
    const image = form.get("image");
    const video = form.get("video");
    const text = String(form.get("text") || "").trim();
    const a = String(form.get("optionA") || "").trim();
    const b = String(form.get("optionB") || "").trim();
    const opens = when ? Math.floor(new Date(when).getTime() / 1000) : 0;
    form.delete("when");
    if (when) form.set("unlockAt", opens);
    if (!image.size) form.delete("image");
    if (!video.size) form.delete("video");
    let problem = "";
    if (image.size && video.size) problem = "Choose a photo or a reel, not both.";
    else if (video.size && when) problem = "A reel cannot be a time capsule.";
    else if (!!a !== !!b) problem = "A poll needs both options.";
    else if (!text && !image.size && !video.size) problem = "Add a photo or a reel, or write something.";
    else if (when && !(opens > Date.now() / 1000)) problem = "Pick a time capsule date in the future.";
    setError(problem);
    if (problem) return;
    setBusy(true);
    try { await api("/posts", { form }); onDone(); }
    catch (err) { setError(err.message); setBusy(false); }
  }
  return (
    <form className="card col composer" onSubmit={submit}>
      {preview && (preview.video
        ? <video className="preview" src={preview.url} controls muted playsInline />
        : <img className="preview" src={preview.url} alt="Preview of your post" />)}
      <label className="section-label">Photo post<input type="file" name="image" accept="image/*" onChange={choose} /></label>
      <label className="section-label">Or a reel (MP4 or WebM, under 50 MB)<input type="file" name="video" accept="video/mp4,video/webm" onChange={choose} /></label>
      <textarea name="text" rows={4} placeholder="What's your vibe?"
        onChange={(e) => setLength(e.target.value.length)} />
      <small>{length} characters</small>
      <input type="hidden" name="mood" value={picked} />
      <div className="chips" role="group" aria-label="Mood of this post">
        {MOODS.map((m) => (
          <button type="button" key={m} className={picked === m ? "on" : ""} aria-pressed={picked === m}
            onClick={() => setPicked(m)}>{m}</button>
        ))}
      </div>
      <input name="optionA" placeholder="Poll option 1 (optional)" />
      <input name="optionB" placeholder="Poll option 2 (optional)" />
      <label className="section-label">Time capsule: open on (optional)<input type="datetime-local" name="when" /></label>
      {error && <p className="error" role="alert">{error}</p>}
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
        <div key={u.id} className="card row users-row">
          <span className="avatar">{u.username[0].toUpperCase()}</span>
          <span className="grow">
            <b>{u.username} {u.plus && <Bolt />}</b>
            {u.match && <small className="match">Vibe Match: {u.mood}</small>}
          </span>
          <button className={u.following ? "follow following" : "follow"}
            onClick={() => api(`/users/${u.id}/follow`, { method: "POST" }).then(load, fail)}>
            {u.following ? <><Check size={15} /> Following</> : <><UserPlus size={15} /> Follow</>}
          </button>
          <button className="icon-btn" aria-label={`Message ${u.username}`} title="Message" onClick={() => setChat(u)}>
            <Send size={17} />
          </button>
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
      <button className="link chat-head" onClick={onBack}><ChevronLeft size={18} /> {user.username}</button>
      {messages.map((m) => <div key={m.id} className={m.mine ? "bubble mine" : "bubble"}>{m.text}</div>)}
      <form className="row" onSubmit={send}>
        <input name="text" placeholder="Message" required />
        <button className="primary" aria-label="Send message"><Send size={17} /></button>
      </form>
    </div>
  );
}

function Messages() {
  const [chats, setChats] = useState(null);
  const [chat, setChat] = useState(null);
  const [q, setQ] = useState("");
  useEffect(() => {
    if (chat) return;
    const load = () => api("/inbox").then(setChats).catch(() => {});
    load();
    const timer = setInterval(load, 5000);
    return () => clearInterval(timer);
  }, [chat]);
  if (chat) return <Chat user={chat} onBack={() => setChat(null)} />;
  const shown = (chats || []).filter((c) => c.username.toLowerCase().includes(q.toLowerCase()));
  return (
    <>
      <h2>Messages</h2>
      <input placeholder="Search chats" value={q} onChange={(e) => setQ(e.target.value)} />
      {shown.map((c) => (
        <button key={c.id} className="card row chat-row" onClick={() => setChat(c)}>
          <span className="avatar">{c.username[0].toUpperCase()}</span>
          <span className="grow col">
            <b>{c.username}</b>
            <small>{c.mine ? "You: " : ""}{c.last}</small>
          </span>
        </button>
      ))}
      {chats && !chats.length && <p className="empty">No messages yet. Start a chat from the People tab.</p>}
    </>
  );
}

function Settings({ onBack }) {
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    const form = e.target;
    setError("");
    setDone(false);
    setBusy(true);
    try {
      await api("/password", { json: { current: form.current.value, next: form.next.value } });
      form.reset();
      setDone(true);
    } catch (err) { setError(err.message); }
    setBusy(false);
  }

  return (
    <div className="col settings">
      <button className="link chat-head" onClick={onBack}><ChevronLeft size={18} /> Back</button>
      <form className="card col" onSubmit={submit}>
        <h2><SettingsIcon size={18} /> Settings</h2>
        <label className="section-label">Change password
          <input name="current" type="password" autoComplete="current-password" placeholder="Current password" required />
        </label>
        <label className="section-label">New password
          <input name="next" type="password" autoComplete="new-password" placeholder="8 or more characters"
            minLength={8} required />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        {done && <p className="ok" role="status">Password changed. Use the new one next time.</p>}
        <button className="primary" disabled={busy}>{busy ? "Saving..." : "Change password"}</button>
      </form>
    </div>
  );
}

const TABS = {
  all: { label: "Explore", short: "Home", Icon: Home },
  reels: { label: "Reels", short: "Reels", Icon: Film },
  following: { label: "Following", short: "Feed", Icon: Users },
  create: { label: "Post", short: "Post", Icon: PlusIcon },
  people: { label: "People", short: "Find", Icon: Compass },
  saved: { label: "Saved", short: "Saved", Icon: Bookmark },
  mine: { label: "Me", short: "Me", Icon: User },
  plus: { label: "Plus", short: "Plus", Icon: CreditCard },
};

export default function App() {
  const [user, setUser] = useState(localStorage.getItem("username"));
  const [tab, setTab] = useState("all");
  const [menu, setMenu] = useState(false);
  const [settings, setSettings] = useState(false);
  if (!user) return <Login onLogin={setUser} />;
  return (
    <>
      <main>
        <header className="row top">
          <h1 className="logo grow">Vibely</h1>
          <button className="icon-btn" aria-label="Messages" title="Messages"
            onClick={() => { setSettings(false); setTab("messages"); }}>
            <MessageCircle size={20} />
          </button>
          <div className="account">
            <button className="who" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(!menu)}>
              <span className="avatar" aria-hidden="true">{user[0].toUpperCase()}</span>
              <span className="who-name">{user}</span>
            </button>
            {menu && (
              <>
                <button className="menu-close" aria-label="Close menu" onClick={() => setMenu(false)} />
                <div className="menu card col" role="menu">
                  <small>Signed in as</small>
                  <b>{user}</b>
                  <button className="link menu-item" role="menuitem"
                    onClick={() => { setMenu(false); setSettings(true); }}>
                    <SettingsIcon size={15} /> Settings
                  </button>
                  <button className="link" role="menuitem"
                    onClick={() => { localStorage.clear(); setUser(null); }}>
                    <LogOut size={15} /> Log out
                  </button>
                </div>
              </>
            )}
          </div>
        </header>
        {tab === "all" && !settings && (
          <>
            <Stories />
            <Streak />
            <div className="challenge"><small>Today's challenge</small><b>{CHALLENGES[new Date().getDay()]}</b></div>
          </>
        )}
        {settings ? <Settings onBack={() => setSettings(false)} />
          : tab === "create" ? <Create onDone={() => setTab("all")} />
          : tab === "reels" ? <Reels />
          : tab === "people" ? <People />
          : tab === "messages" ? <Messages />
          : tab === "plus" ? <Plus />
          : <Feed key={tab} mode={tab} />}
      </main>
      <nav>
        {Object.entries(TABS).map(([key, { label, short, Icon }]) => (
          <button key={key} className={tab === key ? "on" : ""} title={label} aria-label={label}
            aria-current={tab === key ? "page" : undefined} onClick={() => setTab(key)}>
            <Icon size={20} aria-hidden="true" />
            <span className="tab-full">{label}</span>
            <span className="tab-short" aria-hidden="true">{short}</span>
          </button>
        ))}
      </nav>
    </>
  );
}
