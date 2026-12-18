const { useState, useEffect, useMemo, useRef } = React;

/* ---------------------------------------------------------
   Brand + tokens
--------------------------------------------------------- */
const BRAND = "مرسول";
const SERVICE_CITY = "بني ملال";
const C = {
  void: "#FFF8F1", panel: "#FFFFFF", panelRaised: "#FFF1E4", hairline: "#F1E1CF",
  ink: "#2B1D14", inkMuted: "#76604F", inkFaint: "#A48D7B",
  accent: "#D4422A", accentSoft: "rgba(212,66,42,0.10)",
  saffron: "#F4A622", saffronSoft: "rgba(244,166,34,0.16)", zellige: "#0F6E8C",
  olive: "#0E8A5F", oliveSoft: "rgba(14,138,95,0.12)",
  rust: "#C62828", rustSoft: "rgba(198,40,40,0.10)",
};
const fieldStyle = { background: C.panel, border: `1px solid ${C.hairline}`, borderRadius: 12, height: 46 };
function Money({ value }) { return <span>{Number(value) || 0} د.م.</span>; }

function StarRating({ value = 0, onRate, size = 16 }) {
  const stars = [1, 2, 3, 4, 5];
  return (
    <div className="flex items-center gap-1">
      {stars.map((s) => (
        <span
          key={s}
          onClick={onRate ? () => { onRate(s); playTick(); } : undefined}
          className={onRate ? "tap" : ""}
          style={{ fontSize: size, color: s <= Math.round(value) ? C.accent : C.hairline, cursor: onRate ? "pointer" : "default", display: "inline-block", transition: "color 0.15s ease, transform 0.15s ease" }}
        >★</span>
      ))}
    </div>
  );
}
function avgRating(sum, count) { return count ? Math.round((sum / count) * 10) / 10 : null; }

/* ---------------------------------------------------------
   Lightweight audio + haptic system
   Uses Web Audio only; preferences persist locally.
--------------------------------------------------------- */
let __audioCtx = null;
function audioEnabled() { return localStorage.getItem("morsoul_sound") !== "off"; }
function hapticEnabled() { return localStorage.getItem("morsoul_haptic") !== "off"; }
function getAudioContext() {
  if (!audioEnabled()) return null;
  try {
    if (!__audioCtx) __audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (__audioCtx.state === "suspended") __audioCtx.resume().catch(() => {});
    return __audioCtx;
  } catch (e) { return null; }
}
function setSoundEnabled(v) { localStorage.setItem("morsoul_sound", v ? "on" : "off"); }
function setHapticEnabled(v) { localStorage.setItem("morsoul_haptic", v ? "on" : "off"); }

/* Short two-tone beep to flag a new order — no external audio file needed. */
function safeVibrate(pattern) {
  try { if (hapticEnabled() && navigator.vibrate) navigator.vibrate(pattern); } catch (e) {}
}
function playAlert() {
  playTone([659, 988], { type: "sine", gain: 0.105, step: 0.11, dur: 0.12 });
}
function vibrateAlert() { safeVibrate([200, 80, 200]); }

/* Flashes the tab title so a driver who tabbed away notices a new order
   even without real push notifications. Stops on its own once the tab
   regains focus. Returns nothing — fire and forget. */
let __titleFlashTimer = null;
let __titleOriginal = null;
function flashTitleIfHidden(message) {
  if (!document.hidden) return;
  if (__titleOriginal === null) __titleOriginal = document.title;
  if (__titleFlashTimer) return; // already flashing
  let on = false;
  __titleFlashTimer = setInterval(() => {
    document.title = on ? __titleOriginal : message;
    on = !on;
  }, 1000);
  const stop = () => {
    if (__titleFlashTimer) { clearInterval(__titleFlashTimer); __titleFlashTimer = null; }
    if (__titleOriginal !== null) { document.title = __titleOriginal; }
    document.removeEventListener("visibilitychange", onVisible);
  };
  const onVisible = () => { if (!document.hidden) stop(); };
  document.addEventListener("visibilitychange", onVisible);
}

function triggerOrderAlert() {
  playAlert();
  vibrateAlert();
  flashTitleIfHidden("🔔 طلب جديد!");
}

function playTone(freqs, { type = "sine", gain = 0.18, step = 0.11, dur = 0.12 } = {}) {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    freqs.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.frequency.value = freq;
      osc.type = type;
      const t0 = ctx.currentTime + i * step;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(gain, t0 + 0.018);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(g); g.connect(ctx.destination);
      osc.start(t0); osc.stop(t0 + dur + 0.025);
    });
  } catch (e) {}
}
/* Cheerful ascending chime for success (order placed, delivered, rated). */
function playSuccess() { playTone([523, 659, 784], { type: "sine", gain: 0.105, step: 0.085, dur: 0.12 }); safeVibrate(45); }
function playAccept() { playTone([587, 740, 880], { type: "sine", gain: 0.095, step: 0.07, dur: 0.105 }); safeVibrate(55); }
function playDelivered() { playTone([659, 784, 988], { type: "sine", gain: 0.09, step: 0.075, dur: 0.11 }); safeVibrate([45,35,70]); }
function playCancel() { playTone([392, 330], { type: "triangle", gain: 0.075, step: 0.09, dur: 0.13 }); safeVibrate(35); }
/* Soft single tick for a lighter confirmation (status advanced, item added). */
function playTick() { playTone([720], { type: "sine", gain: 0.065, step: 0, dur: 0.045 }); safeVibrate(10); }
/* Low descending tone for errors / invalid actions. */
function playError() { playTone([330, 220], { type: "triangle", gain: 0.08, step: 0.085, dur: 0.13 }); safeVibrate([25,30,25]); }

/* ---------------------------------------------------------
   Unified toast notifications — visual only; no data/state changes.
--------------------------------------------------------- */
function showToast(message, type = "success", icon = null) {
  try { window.dispatchEvent(new CustomEvent("morsoul:toast", { detail: { message, type, icon } })); } catch (e) {}
}
function ToastHost() {
  const [toast, setToast] = useState(null);
  useEffect(() => {
    let timer = null;
    const onToast = (e) => {
      const d = e.detail || {};
      setToast({ message: d.message || "", type: d.type || "success", icon: d.icon || (d.type === "error" ? "⚠" : "✓") });
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => setToast(null), 2600);
    };
    window.addEventListener("morsoul:toast", onToast);
    return () => { window.removeEventListener("morsoul:toast", onToast); if (timer) clearTimeout(timer); };
  }, []);
  if (!toast) return null;
  const tone = toast.type === "error" ? C.rust : toast.type === "warn" ? C.accent : C.olive;
  return <div className="toast-host" aria-live="polite" aria-atomic="true">
    <div className={`morsoul-toast ${toast.type}`}>
      <span className="toast-icon" style={{ background: toast.type === "error" ? C.rustSoft : toast.type === "warn" ? C.accentSoft : C.oliveSoft, color: tone }}>{toast.icon}</span>
      <span className="f-body text-sm" style={{ color: C.ink, fontWeight: 600, flex: 1 }}>{toast.message}</span>
    </div>
  </div>;
}

/* ---------------------------------------------------------
   Small helpers
--------------------------------------------------------- */
function normalizePhone(raw) {
  return (raw || "").replace(/[^0-9]/g, "");
}

/* Reads an uploaded image file, downsizes it, and returns a compressed
   JPEG data URL — small enough to store as a document field. */
function fileToCompressedDataUrl(file, maxDim = 480, quality = 0.6) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("bad image"));
      img.onload = () => {
        let { width, height } = img;
        if (width > height && width > maxDim) { height = Math.round((height * maxDim) / width); width = maxDim; }
        else if (height > maxDim) { width = Math.round((width * maxDim) / height); height = maxDim; }
        const canvas = document.createElement("canvas");
        canvas.width = width; canvas.height = height;
        canvas.getContext("2d").drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL("image/jpeg", quality));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

function ImagePicker({ label, value, onChange, height = 90 }) {
  const inputRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const pick = async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    setBusy(true);
    try {
      const dataUrl = await fileToCompressedDataUrl(file);
      onChange(dataUrl);
    } catch (err) {
      // silently ignore — picture stays as-is
    }
    setBusy(false);
  };
  return (
    <div>
      <input ref={inputRef} type="file" accept="image/*" onChange={pick} style={{ display: "none" }} />
      <button
        type="button"
        onClick={() => inputRef.current && inputRef.current.click()}
        className="flex items-center justify-center overflow-hidden"
        style={{ width: "100%", height, borderRadius: 12, border: `1px dashed ${C.hairline}`, background: value ? "transparent" : C.panel }}
      >
        {value ? (
          <img src={value} alt={label} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
        ) : (
          <span className="f-body text-xs" style={{ color: C.inkFaint }}>{busy ? "..." : (label || "زيد صورة")}</span>
        )}
      </button>
    </div>
  );
}

/* ---------------------------------------------------------
   db capability bootstrap
--------------------------------------------------------- */

/* ---------------------------------------------------------
   Supabase backend. The app talks to a Firestore-like API
   (collection / doc / where / orderBy / limit / onSnapshot);
   this adapter maps it onto the `docs` table from
   supabase/schema.sql, with live updates over Realtime.
--------------------------------------------------------- */
const CFG = window.MARSOOL_CONFIG || {};
const sb = CFG.supabaseUrl && CFG.supabaseAnonKey && window.supabase
  ? window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey, { auth: { persistSession: true, autoRefreshToken: true } })
  : null;
const PHONE_DOMAIN = "marsool.app";
function phoneEmail(phone) { return `${phone}@${PHONE_DOMAIN}`; }
function newId() { const a = "abcdefghijklmnopqrstuvwxyz0123456789"; let s = ""; for (let i = 0; i < 20; i++) s += a[Math.floor(Math.random() * a.length)]; return s; }
function sbCheck({ data, error }) { if (error) throw error; return data; }

let __chan = 0;
function makeSupabaseDb(client) {
  const snapDoc = (id, data) => ({ id, exists: data != null, data: () => data });
  const watch = (collection, onChange) => {
    let t = null;
    const ch = client.channel(`docs-${collection}-${++__chan}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "docs", filter: `collection=eq.${collection}` }, (payload) => {
        clearTimeout(t); t = setTimeout(() => onChange(payload), 120);
      })
      .subscribe();
    return () => { clearTimeout(t); client.removeChannel(ch); };
  };
  const query = (collection, filters = [], order = null, lim = null) => {
    const run = async () => {
      let q = client.from("docs").select("id,data").eq("collection", collection);
      for (const [f, op, v] of filters) {
        if (op === "==") q = q.contains("data", { [f]: v });
        else if (op === "!=") q = q.not(`data->>${f}`, "eq", String(v));
        else throw new Error("unsupported op " + op);
      }
      if (order) q = q.order(`data->${order[0]}`, { ascending: order[1] !== "desc" });
      if (lim) q = q.limit(lim);
      const rows = sbCheck(await q);
      return { docs: rows.map((r) => snapDoc(r.id, r.data)), empty: rows.length === 0, size: rows.length };
    };
    return {
      where: (f, op, v) => query(collection, [...filters, [f, op, v]], order, lim),
      orderBy: (f, dir) => query(collection, filters, [f, dir || "asc"], lim),
      limit: (n) => query(collection, filters, order, n),
      get: run,
      onSnapshot: (cb, onErr) => {
        let alive = true;
        const refresh = () => run().then((r) => alive && cb(r)).catch((e) => alive && onErr && onErr(e));
        refresh();
        const stop = watch(collection, refresh);
        return () => { alive = false; stop(); };
      },
      add: async (data) => { const id = newId(); sbCheck(await client.from("docs").insert({ collection, id, data })); return { id }; },
      doc: (id) => docRef(collection, id),
    };
  };
  const docRef = (collection, id) => {
    const get = async () => {
      const rows = sbCheck(await client.from("docs").select("data").eq("collection", collection).eq("id", id).limit(1));
      return snapDoc(id, rows.length ? rows[0].data : null);
    };
    return {
      id,
      get,
      set: async (data) => { sbCheck(await client.from("docs").upsert({ collection, id, data, updated_at: new Date().toISOString() })); },
      update: async (patch) => {
        const ok = sbCheck(await client.rpc("doc_merge", { c: collection, i: id, patch }));
        if (!ok) throw new Error("document not found: " + collection + "/" + id);
      },
      delete: async () => { sbCheck(await client.from("docs").delete().eq("collection", collection).eq("id", id)); },
      onSnapshot: (cb, onErr) => {
        let alive = true;
        const refresh = () => get().then((r) => alive && cb(r)).catch((e) => alive && onErr && onErr(e));
        refresh();
        const stop = watch(collection, (payload) => {
          const rowId = (payload.new && payload.new.id) || (payload.old && payload.old.id);
          if (!rowId || rowId === id) refresh();
        });
        return () => { alive = false; stop(); };
      },
    };
  };
  const split = (path) => { const i = path.lastIndexOf("/"); return [path.slice(0, i), path.slice(i + 1)]; };
  return {
    collection: (path) => query(path),
    doc: (path) => { const [c, id] = split(path); return docRef(c, id); },
  };
}

function useDb() {
  // undefined=loading, null=unavailable (not configured), object=ready
  const [db] = useState(() => (sb ? makeSupabaseDb(sb) : null));
  return db;
}

/* Auth on Supabase: the phone number is the login, as before. */
const AUTH_ERRORS = {
  "Invalid login credentials": "رقم الهاتف أو كلمة السر غير صحيحة.",
  "User already registered": "هاد الرقم مسجل من قبل. جرب تسجيل الدخول.",
  "Password should be at least 6 characters.": "كلمة السر خاصها تكون 6 حروف ولا أرقام على الأقل.",
};
function authMessage(e) {
  const m = (e && e.message) || "";
  for (const k of Object.keys(AUTH_ERRORS)) if (m.includes(k)) return AUTH_ERRORS[k];
  if (m.includes("bad driver code")) return "رمز الدخول غير صحيح.";
  if (m.includes("owner exists")) return "عندنا مالك مسجل من قبل. سجّل الدخول بحسابك.";
  return "وقع مشكل، عاود المحاولة.";
}
async function loadProfile(db, phone) {
  const snap = await db.doc("users/" + phone).get();
  return snap.exists ? { name: snap.data().name, phone, role: snap.data().role } : null;
}
/* Signs up (or, if the auth account already exists from an earlier wipe,
   signs in) and creates the profile document through register_profile. */
async function signUpWithProfile(db, phone, password, name, role, code) {
  const email = phoneEmail(phone);
  const up = await sb.auth.signUp({ email, password });
  if (up.error) {
    if (!String(up.error.message).includes("already registered")) throw up.error;
    const inn = await sb.auth.signInWithPassword({ email, password });
    if (inn.error) throw up.error;
    if (await loadProfile(db, phone)) { await sb.auth.signOut(); throw up.error; }
  } else if (!up.data.session) {
    throw new Error("Email confirmation is on: turn off Confirm email in Supabase > Authentication > Providers > Email.");
  }
  const r = await sb.rpc("register_profile", { p_name: name, p_role: role, p_code: code || null });
  if (r.error) { await sb.auth.signOut(); throw r.error; }
  return { name, phone, role };
}
async function signInWithPhone(db, phone, password) {
  const r = await sb.auth.signInWithPassword({ email: phoneEmail(phone), password });
  if (r.error) throw r.error;
  const prof = await loadProfile(db, phone);
  if (!prof) { await sb.auth.signOut(); throw new Error("Invalid login credentials"); }
  return prof;
}

/* Subscribe to a collection query. `build` receives the collection ref
   and should return the query (or the collection itself). Re-subscribes
   only when `depsKey` changes. */
function useCollection(db, path, build, depsKey) {
  const [docs, setDocs] = useState([]);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!db) return;
    setReady(false);
    const col = db.collection(path);
    const q = build ? build(col) : col;
    const unsub = q.onSnapshot(
      (snap) => {
        setDocs(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
        setReady(true);
      },
      () => setReady(true)
    );
    return unsub;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, path, depsKey]);
  return { docs, ready };
}

function useDoc(db, path) {
  const [data, setData] = useState(undefined); // undefined=loading, null=missing
  useEffect(() => {
    if (!db || !path) { setData(null); return; }
    const ref = db.doc(path);
    const unsub = ref.onSnapshot(
      (snap) => setData(snap.exists ? { id: snap.id, ...snap.data() } : null),
      () => setData(null)
    );
    return unsub;
  }, [db, path]);
  return data;
}

/* ---------------------------------------------------------
   Auth screen — real signup/login backed by db
--------------------------------------------------------- */
function AuthScreen({ db, onLogin, lockRole }) {
  const [mode, setMode] = useState("login"); // 'login' | 'signup'
  const [role, setRole] = useState(lockRole || "customer"); // 'customer' | 'driver'
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setError("");
    const p = normalizePhone(phone);
    if (mode === "signup" && !name.trim()) { playError(); return setError("دخلي سميتك كاملة."); }
    if (!p) { playError(); return setError("دخلي رقم الهاتف ديالك."); }
    if (!password.trim()) { playError(); return setError("دخلي كلمة السر."); }

    setBusy(true);
    try {
      if (password.trim().length < 6) { setBusy(false); playError(); return setError("كلمة السر خاصها تكون 6 حروف ولا أرقام على الأقل."); }
      if (mode === "signup") {
        if (role === "driver") {
          const ok = await sb.rpc("check_driver_code", { p_code: code.trim() });
          if (ok.error || !ok.data) { setBusy(false); playError(); return setError("رمز الدخول غير صحيح."); }
        }
        const prof = await signUpWithProfile(db, p, password.trim(), name.trim(), role, code.trim());
        playSuccess();
        onLogin(prof);
      } else {
        const prof = await signInWithPhone(db, p, password.trim());
        playSuccess();
        onLogin(prof);
      }
    } catch (e) {
      playError();
      setError(authMessage(e));
    }
    setBusy(false);
  };

  return (
    <div className="flex flex-col h-full px-6 pt-14 pb-8" dir="rtl">
      <div className="flex-1 overflow-y-auto">
        <div
          className="zellige flex items-center justify-center f-display mb-5"
          style={{ width: 64, height: 64, borderRadius: 20, color: "#fff", fontSize: 30, fontWeight: 700 }}
        >
          {BRAND[0]}
        </div>
        <h1 className="f-display" style={{ color: C.ink, fontSize: 30, fontWeight: 700 }}>
          {mode === "login" ? "مرحبا بيك من جديد" : "أنشئ حسابك"}
        </h1>
        <p className="f-body text-sm mt-1.5" style={{ color: C.inkMuted }}>
          {mode === "login" ? `سجّل الدخول باش تكمل مع ${BRAND}` : `يشتغل حاليا فـ ${SERVICE_CITY}`}
        </p>

        {mode === "signup" && !lockRole && (
          <div className="flex items-center relative mt-6" style={{ background: C.panelRaised, borderRadius: 999, padding: 3, border: `1px solid ${C.hairline}` }}>
            <button
              onClick={() => setRole("customer")}
              className="relative f-body flex-1 py-2 text-sm"
              style={{ borderRadius: 999, background: role === "customer" ? C.accent : "transparent", color: role === "customer" ? C.void : C.inkMuted, fontWeight: 600 }}
            >زبون</button>
            <button
              onClick={() => setRole("driver")}
              className="relative f-body flex-1 py-2 text-sm"
              style={{ borderRadius: 999, background: role === "driver" ? C.accent : "transparent", color: role === "driver" ? C.void : C.inkMuted, fontWeight: 600 }}
            >سائق</button>
          </div>
        )}
        {lockRole && (
          <div className="inline-flex items-center mt-5 px-3 py-1.5" style={{ background: C.accentSoft, borderRadius: 999 }}>
            <span className="f-body text-xs" style={{ color: C.accent, fontWeight: 600 }}>
              {lockRole === "driver" ? "تسجيل كسائق" : "تسجيل كزبون"}
            </span>
          </div>
        )}

        <div className="flex flex-col gap-3 mt-6">
          {mode === "signup" && (
            <div className="flex items-center gap-2 px-4" style={fieldStyle}>
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="الاسم الكامل"
                className="input-polished f-body bg-transparent outline-none w-full text-sm" style={{ color: C.ink }} />
            </div>
          )}
          <div className="flex items-center gap-2 px-4" style={fieldStyle}>
            <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="رقم الهاتف" inputMode="tel"
              className="input-polished f-body bg-transparent outline-none w-full text-sm" style={{ color: C.ink }} />
          </div>
          <div className="flex items-center gap-2 px-4" style={fieldStyle}>
            <input value={password} onChange={(e) => setPassword(e.target.value)} placeholder="كلمة السر"
              type={showPassword ? "text" : "password"}
              className="input-polished f-body bg-transparent outline-none w-full text-sm" style={{ color: C.ink }} />
            <button onClick={() => setShowPassword((s) => !s)} className="f-body text-xs" style={{ color: C.inkFaint }}>
              {showPassword ? "إخفاء" : "عرض"}
            </button>
          </div>
          {mode === "signup" && role === "driver" && (
            <div className="flex items-center gap-2 px-4" style={fieldStyle}>
              <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="رمز الدخول من صاحب التطبيق"
                className="input-polished f-body bg-transparent outline-none w-full text-sm" style={{ color: C.ink }} />
            </div>
          )}
          {error && <p className="f-body text-xs" style={{ color: C.rust }}>{error}</p>}
        </div>
      </div>

      <div className="flex flex-col gap-4">
        <button
          onClick={submit}
          disabled={busy}
          className="w-full f-body text-sm"
          style={{ background: C.accent, color: C.void, borderRadius: 14, height: 50, fontWeight: 700, opacity: busy ? 0.7 : 1 }}
        >
          {busy ? "..." : mode === "login" ? "تسجيل الدخول" : "إنشاء الحساب"}
        </button>
        <p className="f-body text-sm text-center" style={{ color: C.inkMuted }}>
          {mode === "login" ? "ما عندكش حساب؟" : "عندك حساب من قبل؟"}{" "}
          <button onClick={() => { setMode(mode === "login" ? "signup" : "login"); setError(""); }} style={{ color: C.accent, fontWeight: 600 }}>
            {mode === "login" ? "أنشئ واحد" : "سجّل الدخول"}
          </button>
        </p>
        <p className="f-body text-xs text-center" style={{ color: C.inkFaint }}>
          صاحب التطبيق؟ <a href="#owner" style={{ color: C.inkFaint, textDecoration: "underline" }}>ادخل من هنا</a>
          {" · "}
          <a href="#ussd" style={{ color: C.inkFaint, textDecoration: "underline" }}>جرب USSD (بلا أنترنت)</a>
        </p>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------
   Owner auth (separate lightweight entry via #owner)
--------------------------------------------------------- */
function OwnerAuthScreen({ db, onLogin, onBack }) {
  const [mode, setMode] = useState("login");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setError("");
    const p = normalizePhone(phone);
    if (mode === "signup" && !name.trim()) { playError(); return setError("دخل سميتك كاملة."); }
    if (!p) { playError(); return setError("دخل رقم الهاتف ديالك."); }
    if (!password.trim()) { playError(); return setError("دخل كلمة السر."); }
    setBusy(true);
    try {
      if (password.trim().length < 6) { setBusy(false); playError(); return setError("كلمة السر خاصها تكون 6 حروف ولا أرقام على الأقل."); }
      if (mode === "signup") {
        const ex = await sb.rpc("owner_exists");
        if (ex.data) { setBusy(false); playError(); return setError("عندنا مالك مسجل من قبل. سجّل الدخول بحسابك."); }
        const prof = await signUpWithProfile(db, p, password.trim(), name.trim(), "owner", null);
        playSuccess();
        onLogin(prof);
      } else {
        const prof = await signInWithPhone(db, p, password.trim());
        if (prof.role !== "owner") { await sb.auth.signOut(); setBusy(false); playError(); return setError("رقم الهاتف أو كلمة السر غير صحيحة."); }
        playSuccess();
        onLogin(prof);
      }
    } catch (e) {
      playError();
      setError(authMessage(e));
    }
    setBusy(false);
  };

  return (
    <div className="w-full h-full flex items-center justify-center" style={{ background: C.void, minHeight: 640 }}>
      <div className="f-body" dir="rtl" style={{ width: 380, padding: 8 }}>
        <div className="zellige flex items-center justify-center f-display mb-5" style={{ width: 60, height: 60, borderRadius: 18, color: "#fff", fontSize: 28, fontWeight: 700 }}>
          {BRAND[0]}
        </div>
        <h1 className="f-display" style={{ color: C.ink, fontSize: 24, fontWeight: 700 }}>
          {mode === "signup" ? `أنشئ حساب مالك ${BRAND}` : `لوحة تحكم ${BRAND}`}
        </h1>
        <p className="f-body text-sm mt-1.5" style={{ color: C.inkMuted }}>
          {mode === "signup" ? "هاد أول حساب مالك للمنصة" : "سجّل الدخول باش تدير المطاعم والسائقين والطلبات"}
        </p>
        <div className="flex flex-col gap-3 mt-7">
          {mode === "signup" && (
            <div className="flex items-center px-4" style={fieldStyle}>
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="الاسم الكامل" className="input-polished f-body bg-transparent outline-none w-full text-sm" style={{ color: C.ink }} />
            </div>
          )}
          <div className="flex items-center px-4" style={fieldStyle}>
            <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="رقم الهاتف" inputMode="tel" className="input-polished f-body bg-transparent outline-none w-full text-sm" style={{ color: C.ink }} />
          </div>
          <div className="flex items-center px-4" style={fieldStyle}>
            <input value={password} onChange={(e) => setPassword(e.target.value)} placeholder="كلمة السر" type="password" className="input-polished f-body bg-transparent outline-none w-full text-sm" style={{ color: C.ink }} />
          </div>
          {error && <p className="f-body text-xs" style={{ color: C.rust }}>{error}</p>}
        </div>
        <button onClick={submit} disabled={busy} className="w-full f-body text-sm mt-6" style={{ background: C.accent, color: C.void, borderRadius: 12, height: 48, fontWeight: 700, opacity: busy ? 0.7 : 1 }}>
          {busy ? "..." : mode === "signup" ? "إنشاء الحساب" : "تسجيل الدخول"}
        </button>
        <p className="f-body text-sm text-center mt-4" style={{ color: C.inkMuted }}>
          <button onClick={() => { setMode(mode === "login" ? "signup" : "login"); setError(""); }} style={{ color: C.accent, fontWeight: 600 }}>
            {mode === "login" ? "إنشاء حساب مالك جديد" : "سجّل الدخول بحساب موجود"}
          </button>
        </p>
        <p className="f-body text-xs text-center mt-3">
          <button onClick={onBack} style={{ color: C.inkFaint, textDecoration: "underline" }}>رجوع لتسجيل الزبون / السائق</button>
        </p>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------
   Shared bits: TopBar / BottomNav / SectionTitle
--------------------------------------------------------- */
function TopBar({ title, sub, onLogout }) {
  return (
    <div className="topbar-polished flex items-center justify-between gap-3 px-5" style={{ paddingTop: "max(14px, env(safe-area-inset-top))", paddingBottom: 12 }}>
      <div className="flex items-center gap-3 min-w-0">
        <div className="zellige flex items-center justify-center f-display shrink-0" style={{ width: 42, height: 42, borderRadius: 14, color: "#fff", fontSize: 22, fontWeight: 700 }}>م</div>
        <div className="min-w-0">
          <div className="f-display" style={{ color: C.ink, fontSize: 22, fontWeight: 700, lineHeight: 1.1 }}>{title}</div>
          {sub && <p className="f-body text-xs truncate" style={{ color: C.inkMuted }}>📍 {sub}</p>}
        </div>
      </div>
      {onLogout && (
        <button onClick={onLogout} className="tap f-body text-xs px-3" style={{ color: C.inkMuted, border: `1px solid ${C.hairline}`, borderRadius: 999, height: 34 }}>خروج</button>
      )}
    </div>
  );
}
function BottomNav({ items, active, onChange }) {
  return (
    <div className="bottom-nav-polished flex items-center justify-around px-2 pt-2" style={{ borderTop: `1px solid ${C.hairline}`, background: C.panel, paddingBottom: "max(10px, env(safe-area-inset-bottom))" }}>
      {items.map((it) => {
        const isActive = active === it.id;
        return (
          <button key={it.id} onClick={() => { onChange(it.id); playTick(); }} aria-current={isActive ? "page" : undefined} className={`nav-item-polished flex flex-col items-center gap-0.5 py-1 px-2 ${isActive ? "is-active" : ""}`}>
            <span className="nav-icon-polished" style={{ fontSize: 20, filter: isActive ? "none" : "grayscale(.6)", opacity: isActive ? 1 : 0.75 }}>{it.emoji}</span>
            <span className="f-body" style={{ fontSize: 12, color: isActive ? C.accent : C.inkMuted, fontWeight: isActive ? 700 : 500 }}>{it.label}</span>
          </button>
        );
      })}
    </div>
  );
}
function SectionTitle({ children, sub }) {
  return (
    <div className="px-5 mb-3 flex items-baseline justify-between">
      <h2 className="f-display" style={{ color: C.ink, fontSize: 20, fontWeight: 700 }}>{children}</h2>
      {sub && <span className="f-body text-xs" style={{ color: C.inkFaint }}>{sub}</span>}
    </div>
  );
}
function Empty({ text }) {
  return (
    <div className="flex flex-col items-center gap-2 py-12">
      <p className="f-body text-sm text-center" style={{ color: C.inkFaint, maxWidth: 260 }}>{text}</p>
    </div>
  );
}

/* ---------------------------------------------------------
   MAP: an in-app vector map of Beni Mellal and its region.
   The artifact frame blocks remote images (so no map tiles)
   and device location, so the map is drawn here as SVG from
   approximate coordinates, and drivers set their position by
   tapping it.
--------------------------------------------------------- */
const CITY_CENTER = { lat: 32.3373, lng: -6.3498 };
// Beni Mellal-Khenifra area: Fquih Ben Salah to El Ksiba, Kasba Tadla to Azilal.
const REGION_BOUNDS = [[31.90, -7.05], [32.80, -5.80]];
function hasGeo(p) { return p && typeof p.lat === "number" && typeof p.lng === "number"; }
function distKm(a, b) {
  const R = 6371, r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
function fmtKm(km) { return km < 1 ? `${Math.round(km * 1000)} م` : `${km.toFixed(km < 10 ? 1 : 0)} كلم`; }
function esc(t) { return String(t == null ? "" : t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }

/* Real map: OpenStreetMap tiles through Leaflet.
   markers: [{ id, lat, lng, label, color, glyph, onClick }]
   onPick(lat, lng): called when the map is tapped.
   Search uses OpenStreetMap's Nominatim, limited to the region,
   and only when the user presses Enter (its usage policy). */
function CityMap({ markers = [], extraPlaces = [], onPick, picked, height = 420, startZoom = "city", hint }) {
  const el = useRef(null);
  const mapRef = useRef(null);
  const layerRef = useRef(null);
  const pickRef = useRef(onPick);
  const markersRef = useRef(markers);
  pickRef.current = onPick;
  markersRef.current = markers;
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    if (!window.L || !el.current) return;
    const m = L.map(el.current, { zoomControl: false });
    if (startZoom === "region") m.fitBounds(REGION_BOUNDS); else m.setView([CITY_CENTER.lat, CITY_CENTER.lng], 14);
    L.control.zoom({ position: "bottomleft" }).addTo(m);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
    }).addTo(m);
    layerRef.current = L.layerGroup().addTo(m);
    m.on("click", (e) => { if (pickRef.current) pickRef.current(+e.latlng.lat.toFixed(6), +e.latlng.lng.toFixed(6)); });
    mapRef.current = m;
    const t = setTimeout(() => m.invalidateSize(), 80);
    return () => { clearTimeout(t); m.remove(); mapRef.current = null; };
  }, []);

  const layerKey = JSON.stringify([
    markers.filter(hasGeo).map((x) => [x.id, x.lat, x.lng, x.label, x.color, x.glyph]),
    extraPlaces.filter(hasGeo).map((x) => [x.id, x.name, x.lat, x.lng]),
    hasGeo(picked) ? [picked.lat, picked.lng] : null,
  ]);
  useEffect(() => {
    const g = layerRef.current; if (!g) return;
    g.clearLayers();
    extraPlaces.filter(hasGeo).forEach((p) => {
      L.circleMarker([p.lat, p.lng], { radius: 5, color: "#0B1220", weight: 2, fillColor: "#3FB88B", fillOpacity: 1 })
        .bindTooltip(esc(p.name), { direction: "top", offset: [0, -4] }).addTo(g);
    });
    if (hasGeo(picked)) {
      L.circle([picked.lat, picked.lng], { radius: 60, color: "#4C8DFF", weight: 1, fillOpacity: 0.15 }).addTo(g);
      L.circleMarker([picked.lat, picked.lng], { radius: 8, color: "#fff", weight: 3, fillColor: "#4C8DFF", fillOpacity: 1 }).addTo(g);
    }
    markersRef.current.filter(hasGeo).forEach((mk) => {
      const icon = L.divIcon({
        className: "",
        iconSize: [34, 34], iconAnchor: [17, 17],
        html: `<div style="width:34px;height:34px;border-radius:999px;background:${esc(mk.color || "#4C8DFF")};border:3px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,.35);display:flex;align-items:center;justify-content:center;font-size:16px">${esc(mk.glyph || "•")}</div>`,
      });
      const marker = L.marker([mk.lat, mk.lng], { icon }).addTo(g);
      if (mk.label) marker.bindTooltip(esc(mk.label), { direction: "top", offset: [0, -16], permanent: markersRef.current.length <= 12 });
      if (mk.onClick) marker.on("click", () => { const cur = markersRef.current.find((x) => x.id === mk.id); cur && cur.onClick && cur.onClick(); });
    });
  }, [layerKey]);

  const search = async () => {
    const q = query.trim(); if (!q) return;
    setSearching(true);
    const own = extraPlaces.filter((p) => hasGeo(p) && p.name.includes(q)).map((p) => ({ name: p.name, lat: p.lat, lng: p.lng }));
    let found = [];
    try {
      const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&accept-language=ar&bounded=1&viewbox=-7.05,32.80,-5.80,31.90&q=${encodeURIComponent(q)}`;
      const r = await fetch(url);
      found = (await r.json()).map((x) => ({ name: x.display_name.split("،")[0].split(",")[0], full: x.display_name, lat: +x.lat, lng: +x.lon }));
    } catch (e) {}
    setResults([...own, ...found]);
    setSearching(false);
  };
  const goTo = (p) => { mapRef.current && mapRef.current.setView([p.lat, p.lng], 16); setResults([]); };
  const btn = { height: 36, padding: "0 10px", borderRadius: 10, background: C.panel, border: `1px solid ${C.hairline}`, color: C.ink, fontSize: 12, fontWeight: 600 };

  return (
    <div className="relative" style={{ borderRadius: 16, overflow: "hidden", border: `1px solid ${C.hairline}`, isolation: "isolate" }}>
      <div ref={el} style={{ height, width: "100%", background: "#dfe6ee", cursor: onPick ? "crosshair" : "" }} />
      <div className="absolute flex gap-2" style={{ top: 10, right: 10, left: 10, zIndex: 1000 }}>
        <form className="flex-1" onSubmit={(e) => { e.preventDefault(); search(); }}>
          <input value={query} onChange={(e) => { setQuery(e.target.value); if (!e.target.value) setResults([]); }} placeholder="قلب على حي، زنقة، بلاصة..."
            className="f-body w-full px-3 outline-none" style={{ height: 36, borderRadius: 10, background: C.panel, border: `1px solid ${C.hairline}`, color: C.ink, fontSize: 16 }} />
          {(results.length > 0 || searching) && (
            <div className="mt-1 flex flex-col" style={{ background: C.panel, border: `1px solid ${C.hairline}`, borderRadius: 10, overflow: "hidden", maxHeight: 220, overflowY: "auto" }}>
              {searching && <p className="f-body text-xs px-3 py-2" style={{ color: C.inkMuted }}>كنقلب...</p>}
              {results.map((p, i) => (
                <button type="button" key={i} onClick={() => goTo(p)} className="f-body text-xs text-right px-3 py-2" style={{ color: C.ink, borderBottom: `1px solid ${C.hairline}` }}>
                  {p.name}{p.full && p.full !== p.name ? <span style={{ color: C.inkFaint }}> · {p.full.split(",").slice(1, 3).join("،")}</span> : null}
                </button>
              ))}
            </div>
          )}
        </form>
        <button style={btn} onClick={() => mapRef.current && mapRef.current.setView([CITY_CENTER.lat, CITY_CENTER.lng], 14)}>بني ملال</button>
        <button style={btn} onClick={() => mapRef.current && mapRef.current.fitBounds(REGION_BOUNDS)}>الجهة</button>
      </div>
      {hint && (
        <div className="absolute f-body px-3 py-1.5" style={{ bottom: 22, right: 8, left: 56, zIndex: 1000, background: "rgba(43,29,20,.82)", borderRadius: 8, color: "#fff", fontSize: 12 }}>{hint}</div>
      )}
    </div>
  );
}

/* ---------------------------------------------------------
   SHIFTS + NEAREST-DRIVER DISPATCH
   driverLocations/{phone}: { name, lat, lng, updatedAt, onDuty, busy, shiftId }
   settings/shifts: { list: [{ id, name, start: "HH:MM", end: "HH:MM" }] }
   An order is offered first to the nearest on-duty, free driver
   (distance to the restaurant). Every OFFER_WINDOW_MS it widens to
   the next nearest, until every on-duty driver can see it.
--------------------------------------------------------- */
const OFFER_WINDOW_MS = 45000;
const DEFAULT_SHIFTS = [
  { id: "morning", name: "صباحي", start: "08:00", end: "16:00" },
  { id: "evening", name: "مسائي", start: "16:00", end: "00:00" },
  { id: "night", name: "ليلي", start: "00:00", end: "08:00" },
];
function shiftList(doc) { return doc && Array.isArray(doc.list) && doc.list.length ? doc.list : DEFAULT_SHIFTS; }
function hm(str) { const [h, m] = String(str || "0:0").split(":").map(Number); return (h || 0) * 60 + (m || 0); }
function inShiftNow(shift, now = Date.now()) {
  if (!shift) return true; // no shift assigned: free to work anytime
  const d = new Date(now); const t = d.getHours() * 60 + d.getMinutes();
  const a = hm(shift.start), b = hm(shift.end);
  if (a === b) return true;
  return a < b ? t >= a && t < b : t >= a || t < b;
}
function useNow(ms) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t); }, [ms]);
  return now;
}
function eligibleDrivers(locs, shifts, now) {
  return locs.filter((l) => l.onDuty && !l.busy && hasGeo(l) && now - (l.updatedAt || 0) < 12 * 3600 * 1000
    && inShiftNow(shifts.find((s) => s.id === l.shiftId), now));
}
/* Returns { visible, rank, total, km, visibleAt } for one driver and one order. */
function offerFor(order, me, restaurantsById, locs, shifts, now) {
  const r = pickupPoint(order, restaurantsById);
  if (!hasGeo(r)) return { visible: true, rank: 0, total: 0, km: null, visibleAt: order.createdAt };
  const ranked = eligibleDrivers(locs, shifts, now)
    .map((l) => ({ id: l.id, km: distKm(l, r) }))
    .sort((a, b) => a.km - b.km);
  let rank = ranked.findIndex((x) => x.id === me);
  if (rank < 0) rank = ranked.length;
  const visibleAt = (order.createdAt || 0) + rank * OFFER_WINDOW_MS;
  const myLoc = locs.find((l) => l.id === me);
  return { visible: now >= visibleAt, rank, total: ranked.length, km: hasGeo(myLoc) ? distKm(myLoc, r) : null, visibleAt };
}

/* Rings and vibrates every few seconds while `active` is true,
   so a driver whose phone is in a pocket still notices. */
function notifyOrder() {
  try {
    if (document.hidden && "Notification" in window && Notification.permission === "granted") {
      new Notification("مرسول · طلبية جديدة", { body: "كاينة طلبية جديدة ليك. حل التطبيق باش تقبلها.", tag: "marsool-order", renotify: true });
    }
  } catch (e) {}
}
function askNotificationPermission() {
  try { if ("Notification" in window && Notification.permission === "default") Notification.requestPermission(); } catch (e) {}
}
function useRepeatingAlert(active) {
  useEffect(() => {
    if (!active) return;
    notifyOrder();
    triggerOrderAlert();
    const t = setInterval(triggerOrderAlert, 4000);
    return () => clearInterval(t);
  }, [active]);
}

function CustomerMap({ restaurants, places, onOpenRestaurant }) {
  const located = restaurants.filter(hasGeo);
  return (
    <div className="px-5 pb-4 anim-fade-slide">
      <div className="pt-1 pb-3">
        <h1 className="f-display" style={{ color: C.ink, fontSize: 20, fontWeight: 700 }}>خريطة بني ملال</h1>
        <p className="f-body text-xs mt-1" style={{ color: C.inkMuted }}>{located.length} مطعم على الخريطة · ضغط على مطعم باش تشوف الأطباق</p>
      </div>
      <CityMap height={460} extraPlaces={places}
        markers={located.map((r) => ({ id: r.id, lat: r.lat, lng: r.lng, label: r.name, glyph: "🍽️", color: C.accent, onClick: () => onOpenRestaurant(r) }))} />
    </div>
  );
}

function DriverMapScreen({ myLoc, restaurants, places, onSetLocation }) {
  const [saving, setSaving] = useState(false);
  const [gpsMsg, setGpsMsg] = useState("");
  const useGps = () => {
    if (!navigator.geolocation) { setGpsMsg("هاد التيليفون ما فيهش GPS فالمتصفح."); return; }
    setGpsMsg("كنقلب على بلاصتك...");
    navigator.geolocation.getCurrentPosition(
      async (pos) => { await onSetLocation(+pos.coords.latitude.toFixed(6), +pos.coords.longitude.toFixed(6)); setGpsMsg(""); playTick(); showToast("تحدّثات بلاصتك من GPS", "success", "📍"); },
      () => setGpsMsg("ما قدرناش نجيبو البلاصة. سمح للتطبيق بالموقع، ولا ضغط على الخريطة."),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 }
    );
  };
  return (
    <div className="px-5 pb-4 anim-fade-slide">
      <div className="pt-1 pb-3">
        <h1 className="f-display" style={{ color: C.ink, fontSize: 20, fontWeight: 700 }}>بلاصتي</h1>
        <p className="f-body text-xs mt-1" style={{ color: C.inkMuted }}>
          الطلبيات كتمشي أولا للسائق الأقرب للمطعم. وانت فالشيفت، البلاصة كتحدّث بوحدها من GPS.
          {hasGeo(myLoc) && myLoc.updatedAt ? ` آخر تحديث: ${new Date(myLoc.updatedAt).toLocaleTimeString("ar-MA", { hour: "2-digit", minute: "2-digit" })}` : ""}
        </p>
      </div>
      <button onClick={useGps} className="btn-press w-full mb-3 f-body text-sm" style={{ background: C.accent, color: C.void, borderRadius: 12, height: 44, fontWeight: 700 }}>📍 جيب بلاصتي من GPS</button>
      {gpsMsg && <p className="f-body text-xs mb-2" style={{ color: C.inkMuted }}>{gpsMsg}</p>}
      <CityMap height={420} extraPlaces={places} picked={hasGeo(myLoc) ? myLoc : null}
        hint={saving ? "كنحفظ البلاصة..." : "ولا ضغط على الخريطة فين كاين دابا"}
        onPick={async (lat, lng) => { setSaving(true); await onSetLocation(lat, lng); setSaving(false); playTick(); showToast("تحدّثات بلاصتك", "success", "📍"); }}
        markers={restaurants.filter(hasGeo).map((r) => ({ id: r.id, lat: r.lat, lng: r.lng, glyph: "🍽️", label: r.name, color: "#2B3A55" }))} />
    </div>
  );
}

function ShiftCard({ shift, myLoc, onStart, onEnd, now }) {
  const inside = inShiftNow(shift, now);
  const onDuty = !!(myLoc && myLoc.onDuty) && inside;
  return (
    <div className="mx-5 mb-4 p-4" style={{ background: onDuty ? C.oliveSoft : C.panel, borderRadius: 14, border: `1px solid ${onDuty ? C.olive : C.hairline}` }}>
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="f-body text-sm" style={{ color: C.ink, fontWeight: 700 }}>{onDuty ? "🟢 نتا فالخدمة" : "⚪ خارج الخدمة"}</p>
          <p className="f-body text-xs mt-0.5" style={{ color: C.inkMuted }}>
            {shift ? `الشيفت ديالك: ${shift.name} ${shift.start}–${shift.end}` : "ما عندكش شيفت محدد: تقدر تخدم فأي وقت"}
          </p>
          {!inside && <p className="f-body text-xs mt-0.5" style={{ color: C.rust }}>دابا برا وقت الشيفت ديالك، ما غاتوصلكش طلبيات.</p>}
          {!hasGeo(myLoc) && <p className="f-body text-xs mt-0.5" style={{ color: C.inkFaint }}>غادي نجيبو بلاصتك من GPS ملي تبدا.</p>}
        </div>
        {onDuty ? (
          <button onClick={onEnd} className="btn-press f-body text-xs px-4 shrink-0" style={{ border: `1px solid ${C.hairline}`, color: C.ink, borderRadius: 10, height: 40, fontWeight: 700 }}>سالي الشيفت</button>
        ) : (
          <button onClick={onStart} disabled={!inside} className="btn-press f-body text-xs px-4 shrink-0"
            style={{ background: C.olive, color: C.void, borderRadius: 10, height: 40, fontWeight: 700, opacity: inside ? 1 : 0.45 }}>بدا الشيفت</button>
        )}
      </div>
    </div>
  );
}

function OwnerMap({ db, restaurants, driverLocs, drivers, places, shifts }) {
  const [mode, setMode] = useState("view"); // view | restaurant | place
  const [restId, setRestId] = useState("");
  const [placeName, setPlaceName] = useState("");
  const now = useNow(15000);
  const pick = async (lat, lng) => {
    if (mode === "restaurant" && restId) {
      await db.doc("restaurants/" + restId).update({ lat, lng });
      showToast("تحدد موقع المطعم", "success", "📍");
    } else if (mode === "place" && placeName.trim()) {
      await db.collection("places").add({ name: placeName.trim(), lat, lng, kind: "spot", createdAt: Date.now() });
      setPlaceName(""); showToast("تزادت البلاصة للخريطة", "success", "📍");
    }
  };
  const live = driverLocs.filter((l) => hasGeo(l) && l.onDuty);
  const tabBtn = (id, label) => (
    <button onClick={() => setMode(id)} className="f-body text-xs px-3" style={{ height: 34, borderRadius: 8, background: mode === id ? C.accentSoft : "transparent", color: mode === id ? C.accent : C.inkMuted, border: `1px solid ${mode === id ? C.accent : C.hairline}` }}>{label}</button>
  );
  return (
    <div>
      <h1 className="f-display" style={{ color: C.ink, fontSize: 24, fontWeight: 700, marginBottom: 8 }}>الخريطة</h1>
      <p className="f-body text-sm mb-4" style={{ color: C.inkMuted }}>{restaurants.filter(hasGeo).length}/{restaurants.length} مطعم محدد · {live.length} سائق فالخدمة دابا</p>
      <div className="flex flex-wrap items-center gap-2 mb-3">
        {tabBtn("view", "عرض")}
        {tabBtn("restaurant", "حدد موقع مطعم")}
        {tabBtn("place", "زيد بلاصة")}
        {mode === "restaurant" && (
          <select value={restId} onChange={(e) => setRestId(e.target.value)} className="f-body text-xs px-2" style={{ height: 34, borderRadius: 8, background: C.panel, color: C.ink, border: `1px solid ${C.hairline}` }}>
            <option value="">اختار المطعم...</option>
            {restaurants.map((r) => <option key={r.id} value={r.id}>{r.name}{hasGeo(r) ? " ✓" : ""}</option>)}
          </select>
        )}
        {mode === "place" && (
          <input value={placeName} onChange={(e) => setPlaceName(e.target.value)} placeholder="سمية البلاصة (حي، دوار، معلمة...)"
            className="f-body text-xs px-3 outline-none" style={{ height: 34, borderRadius: 8, background: C.panel, color: C.ink, border: `1px solid ${C.hairline}`, width: 260 }} />
        )}
      </div>
      <CityMap height={560} extraPlaces={places} onPick={mode === "view" ? null : pick}
        hint={mode === "restaurant" ? (restId ? "ضغط على البلاصة ديال المطعم" : "اختار مطعم أولا") : mode === "place" ? (placeName.trim() ? "ضغط فين كاينة البلاصة" : "كتب السمية أولا") : undefined}
        markers={[
          ...restaurants.filter(hasGeo).map((r) => ({ id: "r" + r.id, lat: r.lat, lng: r.lng, glyph: "🍽️", label: r.name, color: C.accent })),
          ...live.map((l) => ({ id: "d" + l.id, lat: l.lat, lng: l.lng, glyph: "🏍️", label: l.name + (l.busy ? " (مشغول)" : ""), color: l.busy ? C.rust : C.olive })),
        ]} />
      {places.length > 0 && (
        <div className="mt-5">
          <p className="f-body text-sm mb-2" style={{ color: C.ink, fontWeight: 600 }}>بلايص زدتيهم</p>
          <div className="flex flex-wrap gap-2">
            {places.map((p) => (
              <span key={p.id} className="f-body text-xs px-3 py-1.5 flex items-center gap-2" style={{ background: C.panel, border: `1px solid ${C.hairline}`, borderRadius: 999, color: C.inkMuted }}>
                {p.name}<button onClick={() => db.doc("places/" + p.id).delete()} style={{ color: C.rust }}>✕</button>
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------------------------------------------------------
   CUSTOMER
--------------------------------------------------------- */
function CustomerApp({ db, session, onLogout }) {
  const [tab, setTab] = useState("home");
  const [overlay, setOverlay] = useState(null); // null | 'restaurant' | 'cart'
  const [selectedRestaurant, setSelectedRestaurant] = useState(null);
  const [cart, setCart] = useState({});
  const [activeOrderId, setActiveOrderId] = useState(null);

  const { docs: restaurants } = useCollection(db, "restaurants", (c) => c.orderBy("name"), "all");
  const { docs: myOrders } = useCollection(db, "orders", (c) => c.where("customerPhone", "==", session.phone).orderBy("createdAt", "desc").limit(20), session.phone);
  const { docs: places } = useCollection(db, "places", null, "places");
  const pricing = pricingOf(useDoc(db, "settings/pricing"));
  const order = useDoc(db, activeOrderId ? "orders/" + activeOrderId : null);

  // Recover the ongoing order (or the most recent one) after reloads —
  // activeOrderId set at checkout only covers this tab's own session.
  useEffect(() => {
    if (activeOrderId) return; // don't override a freshly-placed order
    const ongoing = myOrders.find((o) => o.status !== "delivered" && o.status !== "cancelled");
    if (ongoing) setActiveOrderId(ongoing.id);
    else if (myOrders.length) setActiveOrderId(myOrders[0].id);
  }, [myOrders]);

  const baseOrder = () => ({
    customerPhone: session.phone,
    customerName: session.name,
    status: "placed",
    assigned: false,
    driverPhone: null,
    driverName: null,
    customerRating: null,
    driverRating: null,
    source: "web",
    createdAt: Date.now(),
  });
  const afterPlaced = (id) => {
    setActiveOrderId(id);
    setCart({});
    setOverlay(null);
    setTab("orders");
    playSuccess();
    showToast("تم تأكيد طلبك 🎉", "success", "✓");
  };
  const placeOrder = async (address, note) => {
    const lines = cartLines(selectedRestaurant, cart);
    const subtotal = lines.reduce((s, l) => s + lineUnit(l.item, l) * l.qty, 0);
    const fee = Number(selectedRestaurant.fee || 0);
    const ref = await db.collection("orders").add({
      ...baseOrder(),
      kind: selectedRestaurant.kind === "shop" ? "shop" : "food",
      restaurantId: selectedRestaurant.id,
      restaurantName: selectedRestaurant.name,
      items: lines.map((l) => ({ name: l.item.name, price: lineUnit(l.item, l), qty: l.qty, options: choicesText(l.choices) })),
      note: note || "",
      deliveryFee: fee,
      total: subtotal + fee,
      deliveryAddress: address || "",
    });
    afterPlaced(ref.id);
  };
  const placeErrand = async ({ list, budget, address, pin, fee }) => {
    const ref = await db.collection("orders").add({
      ...baseOrder(),
      kind: "errand",
      restaurantId: null,
      restaurantName: "📝 مشتريات من السوق",
      items: [{ name: list, price: 0, qty: 1 }],
      shoppingList: list,
      budget,
      dropoff: { name: session.name, phone: session.phone, address, ...(pin || {}) },
      deliveryFee: fee,
      total: fee,
      deliveryAddress: address,
    });
    afterPlaced(ref.id);
  };
  const placeCourier = async ({ mode, desc, pickup, dropoff, fee }) => {
    const ref = await db.collection("orders").add({
      ...baseOrder(),
      kind: "courier",
      courierMode: mode,
      restaurantId: null,
      restaurantName: "📦 مرسول: " + desc,
      items: [{ name: desc, price: 0, qty: 1 }],
      itemDesc: desc,
      pickup,
      dropoff,
      deliveryFee: fee,
      total: fee,
      deliveryAddress: dropoff.address,
    });
    afterPlaced(ref.id);
  };

  const cancelOrder = async () => {
    if (!order || order.status !== "placed") return;
    await db.doc("orders/" + order.id).update({ status: "cancelled" });
    playCancel();
    showToast("تم إلغاء الطلب", "warn", "↩");
  };

  const rateOrder = async ({ restaurantStars, driverStars }) => {
    if (!order) return;
    const updates = {};
    if (restaurantStars) {
      updates.customerRating = restaurantStars;
      const rSnap = order.restaurantId ? await db.doc("restaurants/" + order.restaurantId).get() : null;
      if (rSnap && rSnap.exists) {
        const r = rSnap.data();
        await db.doc("restaurants/" + order.restaurantId).update({
          ratingSum: (r.ratingSum || 0) + restaurantStars,
          ratingCount: (r.ratingCount || 0) + 1,
        });
      }
    }
    if (driverStars && order.driverPhone) {
      updates.driverRating = driverStars;
      const dSnap = await db.doc("users/" + order.driverPhone).get();
      if (dSnap.exists) {
        const d = dSnap.data();
        await db.doc("users/" + order.driverPhone).update({
          ratingSum: (d.ratingSum || 0) + driverStars,
          ratingCount: (d.ratingCount || 0) + 1,
        });
      }
    }
    if (Object.keys(updates).length) { await db.doc("orders/" + order.id).update(updates); playSuccess(); showToast("تم حفظ تقييمك ✓", "success", "★"); }
  };

  const pastOrders = myOrders.filter((o) => o.id !== activeOrderId && (o.status === "delivered" || o.status === "cancelled"));

  return (
    <>
      <TopBar title={BRAND} sub={`زبون · ${SERVICE_CITY}`} onLogout={onLogout} />
      <div className="flex-1 overflow-y-auto flex flex-col" style={{ minHeight: 0 }}>
        {overlay === "restaurant" && selectedRestaurant && (
          <RestaurantDetail restaurant={selectedRestaurant} cart={cart} setCart={setCart}
            onBack={() => setOverlay(null)} onOpenCart={() => setOverlay("cart")} />
        )}
        {overlay === "errand" && <ErrandScreen pricing={pricing} places={places} onBack={() => setOverlay(null)} onSubmit={placeErrand} />}
        {overlay === "courier" && <CourierScreen pricing={pricing} places={places} session={session} onBack={() => setOverlay(null)} onSubmit={placeCourier} />}
        {overlay === "cart" && selectedRestaurant && (
          <CartScreen restaurant={selectedRestaurant} cart={cart} onBack={() => setOverlay("restaurant")} onCheckout={placeOrder} />
        )}
        {!overlay && tab === "home" && (
          <CustomerHome restaurants={restaurants} pricing={pricing} onErrand={() => setOverlay("errand")} onCourier={() => setOverlay("courier")}
            onOpenRestaurant={(r) => { setSelectedRestaurant(r); setCart({}); setOverlay("restaurant"); }} />
        )}
        {!overlay && tab === "map" && (
          <CustomerMap restaurants={restaurants} places={places} onOpenRestaurant={(r) => { setSelectedRestaurant(r); setCart({}); setOverlay("restaurant"); }} />
        )}
        {!overlay && tab === "orders" && (
          <OrderTracking order={order} hasOrder={!!activeOrderId} pastOrders={pastOrders} onCancel={cancelOrder} onRate={rateOrder} />
        )}
        {!overlay && tab === "profile" && <ProfileScreen name={session.name} sub={"زبون · " + session.phone} />}
      </div>
      {!overlay && (
        <BottomNav
          items={[{ id: "home", label: "الرئيسية", emoji: "🏠" }, { id: "map", label: "الخريطة", emoji: "🗺️" }, { id: "orders", label: "طلباتي", emoji: "🧾" }, { id: "profile", label: "حسابي", emoji: "👤" }]}
          active={tab} onChange={setTab}
        />
      )}
    </>
  );
}

/* ---------------------------------------------------------
   ORDER KINDS
   food    : from a restaurant menu (default, older orders have no kind)
   shop    : from a shop's product list (groceries, vegetables, milk...)
   errand  : a free shopping list; the driver buys, the customer pays
             the goods on delivery plus the errand fee
   courier : pick something up from one person, drop it at another
--------------------------------------------------------- */
const DEFAULT_PRICING = { courierBase: 10, courierPerKm: 3, errandFee: 20 };
function pricingOf(doc) { return { ...DEFAULT_PRICING, ...(doc || {}) }; }
function courierFee(p, a, b) {
  if (!hasGeo(a) || !hasGeo(b)) return Number(p.courierBase) || 0;
  return Math.round(Number(p.courierBase) + Number(p.courierPerKm) * distKm(a, b));
}
function orderKind(o) { return (o && o.kind) || "food"; }
// Driver share: 15% of a food/shop order; 80% of the fee of an errand or courier job.
function driverPay(o) {
  const k = orderKind(o);
  if (k === "courier" || k === "errand") return Math.round(Number(o.deliveryFee != null ? o.deliveryFee : o.total || 0) * 0.8);
  return Math.round(Number(o.total || 0) * 0.15);
}
function pickupPoint(order, restaurantsById) {
  if (hasGeo(order.pickup)) return order.pickup;
  return restaurantsById[order.restaurantId];
}
const KIND_LABEL = { food: "🍽️ ماكلة", shop: "🛒 سوق", errand: "📝 مشتريات", courier: "📦 مرسول" };

/* Cart lines: { [key]: { itemId, qty, choices: [{ g, n, p }] } } */
function lineUnit(item, line) { return Number(item.price || 0) + (line.choices || []).reduce((s, c) => s + Number(c.p || 0), 0); }
function cartLines(restaurant, cart) {
  const byId = Object.fromEntries((restaurant.items || []).map((i) => [i.id, i]));
  return Object.entries(cart).map(([key, l]) => ({ key, ...l, item: byId[l.itemId] })).filter((l) => l.item && l.qty > 0);
}
function cartQtyFor(cart, itemId) { return Object.values(cart).filter((l) => l.itemId === itemId).reduce((a, l) => a + l.qty, 0); }
function choicesText(choices) { return (choices || []).map((c) => c.n).join("، "); }

function TelLink({ phone, label }) {
  if (!phone) return null;
  return (
    <a href={`tel:${phone}`} className="inline-flex items-center gap-1 f-body text-xs px-3 py-1.5" style={{ background: C.oliveSoft, color: C.olive, borderRadius: 999, fontWeight: 700 }}>
      📞 {label} · <span dir="ltr">{phone}</span>
    </a>
  );
}

/* What the order is: dishes with their options, the shopping list, or the
   pickup and drop-off of a courier job. */
function OrderSummary({ order, contacts = false }) {
  const k = orderKind(order);
  if (k === "courier") {
    const leg = (title, p) => p && (
      <div className="p-3" style={{ background: C.panelRaised, borderRadius: 12 }}>
        <p className="f-body text-xs" style={{ color: C.inkFaint, fontWeight: 700 }}>{title}</p>
        <p className="f-body text-sm" style={{ color: C.ink, fontWeight: 600 }}>{p.name || "—"}</p>
        {p.address && <p className="f-body text-xs" style={{ color: C.inkMuted }}>📍 {p.address}</p>}
        {contacts && <div className="mt-1.5"><TelLink phone={p.phone} label="اتصل" /></div>}
      </div>
    );
    return (
      <div className="flex flex-col gap-2">
        {order.itemDesc && <p className="f-body text-sm" style={{ color: C.ink }}>📦 {order.itemDesc}</p>}
        {leg("الاستلام من", order.pickup)}
        {leg("التسليم لـ", order.dropoff)}
      </div>
    );
  }
  if (k === "errand") {
    return (
      <div className="flex flex-col gap-1.5">
        <p className="f-body text-sm" style={{ color: C.ink, whiteSpace: "pre-wrap" }}>{order.shoppingList}</p>
        {order.budget ? <p className="f-body text-xs" style={{ color: C.inkMuted }}>الميزانية التقريبية: <Money value={order.budget} /> · كتتخلص عند التسليم مع الفاتورة</p> : <p className="f-body text-xs" style={{ color: C.inkMuted }}>ثمن المشتريات كيتخلص عند التسليم مع الفاتورة</p>}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-1">
      {(order.items || []).map((it, i) => (
        <div key={i} className="flex items-start justify-between gap-2">
          <div>
            <p className="f-body text-sm" style={{ color: C.ink, fontWeight: 600 }}>{it.qty} × {it.name}</p>
            {it.options && <p className="f-body text-xs" style={{ color: C.inkMuted }}>{it.options}</p>}
          </div>
          <span className="f-body text-xs" style={{ color: C.inkMuted }}><Money value={it.price * it.qty} /></span>
        </div>
      ))}
      {order.note && <p className="f-body text-xs mt-1" style={{ color: C.inkMuted }}>📝 {order.note}</p>}
    </div>
  );
}

/* Bottom sheet to choose a dish's options before adding it to the cart. */
function OptionsSheet({ item, onClose, onAdd }) {
  const groups = item.options || [];
  const [sel, setSel] = useState({}); // groupId -> [choiceId]
  const [qty, setQty] = useState(1);
  const toggle = (g, c) => setSel((s) => {
    const cur = s[g.id] || [];
    if (g.type === "single") return { ...s, [g.id]: [c.id] };
    return { ...s, [g.id]: cur.includes(c.id) ? cur.filter((x) => x !== c.id) : [...cur, c.id] };
  });
  const missing = groups.filter((g) => g.required && !(sel[g.id] || []).length);
  const choices = groups.flatMap((g) => (g.choices || []).filter((c) => (sel[g.id] || []).includes(c.id)).map((c) => ({ g: g.name, n: c.name, p: Number(c.price || 0) })));
  const unit = Number(item.price || 0) + choices.reduce((s, c) => s + c.p, 0);
  return (
    <div className="absolute inset-0 flex flex-col justify-end anim-fade" style={{ zIndex: 50, background: "rgba(43,29,20,.45)" }} onClick={onClose}>
      <div className="anim-slide-up flex flex-col" style={{ background: C.void, borderRadius: "24px 24px 0 0", maxHeight: "88%" }} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3 p-4" style={{ borderBottom: `1px solid ${C.hairline}` }}>
          {item.imageUrl && <img src={item.imageUrl} alt="" style={{ width: 56, height: 56, borderRadius: 14, objectFit: "cover" }} />}
          <div className="flex-1 min-w-0">
            <p className="f-display" style={{ color: C.ink, fontSize: 20, fontWeight: 700 }}>{item.name}</p>
            {item.desc && <p className="f-body text-xs" style={{ color: C.inkMuted }}>{item.desc}</p>}
          </div>
          <button onClick={onClose} aria-label="سد" className="tap flex items-center justify-center" style={{ width: 40, height: 40, borderRadius: 999, background: C.panelRaised, color: C.ink, fontSize: 18 }}>✕</button>
        </div>
        <div className="overflow-y-auto p-4 flex flex-col gap-5">
          {groups.map((g) => (
            <div key={g.id}>
              <div className="flex items-baseline justify-between mb-2">
                <p className="f-body" style={{ color: C.ink, fontSize: 17, fontWeight: 700 }}>{g.name}</p>
                <span className="f-body text-xs px-2 py-0.5" style={{ borderRadius: 999, background: g.required ? C.accentSoft : C.panelRaised, color: g.required ? C.accent : C.inkMuted, fontWeight: 600 }}>
                  {g.required ? "ضروري" : "اختياري"} · {g.type === "single" ? "اختار واحد" : "اختار اللي بغيتي"}
                </span>
              </div>
              <div className="flex flex-col gap-2">
                {(g.choices || []).map((c) => {
                  const on = (sel[g.id] || []).includes(c.id);
                  return (
                    <button key={c.id} onClick={() => toggle(g, c)} className="tap flex items-center justify-between px-4 text-right"
                      style={{ minHeight: 50, borderRadius: 14, background: C.panel, border: `2px solid ${on ? C.accent : C.hairline}` }}>
                      <span className="flex items-center gap-3">
                        <span className="flex items-center justify-center" style={{ width: 22, height: 22, borderRadius: g.type === "single" ? 999 : 6, border: `2px solid ${on ? C.accent : C.inkFaint}`, background: on ? C.accent : "transparent", color: "#fff", fontSize: 13 }}>{on ? "✓" : ""}</span>
                        <span className="f-body" style={{ color: C.ink, fontSize: 16, fontWeight: on ? 700 : 500 }}>{c.name}</span>
                      </span>
                      {Number(c.price) > 0 && <span className="f-body text-sm" style={{ color: C.inkMuted }}>+<Money value={c.price} /></span>}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
        <div className="p-4 flex items-center gap-3" style={{ borderTop: `1px solid ${C.hairline}`, paddingBottom: "max(16px, env(safe-area-inset-bottom))" }}>
          <div className="flex items-center gap-2" style={{ background: C.panelRaised, borderRadius: 999, padding: 4 }}>
            <button onClick={() => setQty((q) => Math.max(1, q - 1))} aria-label="نقص" className="tap flex items-center justify-center" style={{ width: 38, height: 38, borderRadius: 999, background: "#fff", color: C.ink, fontSize: 20, fontWeight: 700 }}>−</button>
            <span className="f-display" style={{ minWidth: 18, textAlign: "center", fontSize: 18, fontWeight: 700, color: C.ink }}>{qty}</span>
            <button onClick={() => setQty((q) => q + 1)} aria-label="زيد" className="tap flex items-center justify-center" style={{ width: 38, height: 38, borderRadius: 999, background: C.accent, color: "#fff", fontSize: 20, fontWeight: 700 }}>+</button>
          </div>
          <button disabled={missing.length > 0} onClick={() => onAdd(choices, qty)} className="btn-press flex-1 flex items-center justify-between px-4"
            style={{ height: 50, borderRadius: 16, background: C.accent, color: "#fff", fontWeight: 700, fontSize: 16 }}>
            <span>{missing.length ? `اختار ${missing[0].name}` : "زيد للسلة"}</span>
            <span className="f-display"><Money value={unit * qty} /></span>
          </button>
        </div>
      </div>
    </div>
  );
}

function ScreenHeader({ title, sub, onBack }) {
  return (
    <div className="px-4 pt-4 pb-3 flex items-center gap-3">
      <button onClick={onBack} aria-label="رجوع" className="tap flex items-center justify-center shrink-0" style={{ width: 44, height: 44, borderRadius: 999, background: C.panel, border: `1px solid ${C.hairline}`, color: C.ink, fontSize: 20 }}>→</button>
      <div className="min-w-0">
        <h2 className="f-display" style={{ color: C.ink, fontSize: 24, fontWeight: 700, lineHeight: 1.15 }}>{title}</h2>
        {sub && <p className="f-body text-xs" style={{ color: C.inkMuted }}>{sub}</p>}
      </div>
    </div>
  );
}
function Field({ label, children }) {
  return (
    <label className="block">
      <span className="f-body text-sm block mb-1.5" style={{ color: C.ink, fontWeight: 700 }}>{label}</span>
      {children}
    </label>
  );
}
const inputStyle = { width: "100%", background: C.panel, border: `1px solid ${C.hairline}`, borderRadius: 14, padding: "12px 14px", fontSize: 16, color: C.ink, outline: "none" };

/* Free shopping list: the driver buys from the market and brings it. */
function ErrandScreen({ pricing, places, onBack, onSubmit }) {
  const [list, setList] = useState("");
  const [budget, setBudget] = useState("");
  const [address, setAddress] = useState("");
  const [pin, setPin] = useState(null);
  const [busy, setBusy] = useState(false);
  const fee = Number(pricing.errandFee) || 0;
  const ok = list.trim() && address.trim();
  return (
    <div className="flex flex-col anim-fade-slide pb-4">
      <ScreenHeader title="جيب لي من السوق" sub="كتب شنو بغيتي، والسائق يشريه ويجيبو ليك" onBack={onBack} />
      <div className="px-4 flex flex-col gap-4">
        <Field label="ليستة المشتريات">
          <textarea value={list} onChange={(e) => setList(e.target.value)} rows={6} placeholder={"مثلا:\n2 كيلو ماطيشة\n1 كيلو بصلة\n3 لتر ديال الحليب\nخبز 4"} style={{ ...inputStyle, resize: "vertical", lineHeight: 1.7 }} />
        </Field>
        <Field label="الميزانية التقريبية (اختياري)">
          <input value={budget} onChange={(e) => setBudget(e.target.value.replace(/[^0-9]/g, ""))} inputMode="numeric" placeholder="بالدرهم" style={inputStyle} />
        </Field>
        <Field label="عنوان التوصيل">
          <input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="الحي، الزنقة، رقم الدار..." style={inputStyle} />
        </Field>
        <div>
          <p className="f-body text-sm mb-1.5" style={{ color: C.ink, fontWeight: 700 }}>بلاصتك على الخريطة (اختياري)</p>
          <CityMap height={220} extraPlaces={places} picked={pin} onPick={(lat, lng) => setPin({ lat, lng })} hint={pin ? "تحددات البلاصة ✓" : "ضغط فين كاينة الدار"} />
        </div>
        <div className="p-4" style={{ background: C.saffronSoft, borderRadius: 16 }}>
          <div className="flex justify-between f-body" style={{ color: C.ink, fontWeight: 700 }}><span>ثمن الخدمة</span><span><Money value={fee} /></span></div>
          <p className="f-body text-xs mt-1" style={{ color: C.inkMuted }}>ثمن المشتريات كتخلصو للسائق ملي يوصل، على حساب الفاتورة.</p>
        </div>
        <button disabled={!ok || busy} onClick={async () => { setBusy(true); await onSubmit({ list: list.trim(), budget: Number(budget) || 0, address: address.trim(), pin, fee }); setBusy(false); }}
          className="btn-press w-full" style={{ height: 56, borderRadius: 18, background: C.accent, color: "#fff", fontWeight: 700, fontSize: 17 }}>
          {busy ? "..." : "صيفط الطلب"}
        </button>
      </div>
    </div>
  );
}

/* Courier: send something to someone, or fetch something from someone. */
function CourierScreen({ pricing, places, session, onBack, onSubmit }) {
  const [mode, setMode] = useState("send"); // send | fetch
  const [desc, setDesc] = useState("");
  const [myAddress, setMyAddress] = useState("");
  const [myPin, setMyPin] = useState(null);
  const [otherName, setOtherName] = useState("");
  const [otherPhone, setOtherPhone] = useState("");
  const [otherAddress, setOtherAddress] = useState("");
  const [otherPin, setOtherPin] = useState(null);
  const [busy, setBusy] = useState(false);
  const me = { name: session.name, phone: session.phone, address: myAddress.trim(), ...(myPin || {}) };
  const other = { name: otherName.trim(), phone: normalizePhone(otherPhone), address: otherAddress.trim(), ...(otherPin || {}) };
  const pickup = mode === "send" ? me : other;
  const dropoff = mode === "send" ? other : me;
  const fee = courierFee(pricing, pickup, dropoff);
  const km = hasGeo(pickup) && hasGeo(dropoff) ? distKm(pickup, dropoff) : null;
  const ok = desc.trim() && myAddress.trim() && otherAddress.trim() && otherName.trim() && other.phone;
  const tab = (id, label) => (
    <button onClick={() => setMode(id)} className="tap flex-1 f-body" style={{ height: 48, borderRadius: 14, background: mode === id ? C.accent : "transparent", color: mode === id ? "#fff" : C.inkMuted, fontWeight: 700, fontSize: 15 }}>{label}</button>
  );
  return (
    <div className="flex flex-col anim-fade-slide pb-4">
      <ScreenHeader title="مرسول" sub="صيفط حاجة لشي واحد، ولا جيبها من عندو" onBack={onBack} />
      <div className="px-4 flex flex-col gap-4">
        <div className="flex p-1" style={{ background: C.panelRaised, borderRadius: 16 }}>
          {tab("send", "📤 صيفط حاجة")}
          {tab("fetch", "📥 جيب حاجة")}
        </div>
        <Field label="شنو هي الحاجة؟">
          <input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="مثلا: ساروت، وراق، كادو صغير..." style={inputStyle} />
        </Field>
        <div className="p-4 flex flex-col gap-3" style={{ background: C.panel, borderRadius: 18, border: `1px solid ${C.hairline}` }}>
          <p className="f-display" style={{ color: C.ink, fontSize: 18, fontWeight: 700 }}>{mode === "send" ? "📤 من عندك" : "📥 لعندك"}</p>
          <input value={myAddress} onChange={(e) => setMyAddress(e.target.value)} placeholder="العنوان ديالك: الحي، الزنقة، الدار..." style={inputStyle} />
          <CityMap height={200} extraPlaces={places} picked={myPin} onPick={(lat, lng) => setMyPin({ lat, lng })} hint={myPin ? "تحددات البلاصة ديالك ✓" : "ضغط فين كاين"} />
        </div>
        <div className="p-4 flex flex-col gap-3" style={{ background: C.panel, borderRadius: 18, border: `1px solid ${C.hairline}` }}>
          <p className="f-display" style={{ color: C.ink, fontSize: 18, fontWeight: 700 }}>{mode === "send" ? "📍 لعند" : "📍 من عند"}</p>
          <input value={otherName} onChange={(e) => setOtherName(e.target.value)} placeholder="السمية" style={inputStyle} />
          <input value={otherPhone} onChange={(e) => setOtherPhone(e.target.value)} inputMode="tel" placeholder="رقم الهاتف" style={inputStyle} />
          <input value={otherAddress} onChange={(e) => setOtherAddress(e.target.value)} placeholder="العنوان ديالو: الحي، الزنقة، الدار..." style={inputStyle} />
          <CityMap height={200} extraPlaces={places} picked={otherPin} onPick={(lat, lng) => setOtherPin({ lat, lng })} hint={otherPin ? "تحددات البلاصة ديالو ✓" : "ضغط فين كاين"} />
        </div>
        <div className="p-4" style={{ background: C.saffronSoft, borderRadius: 16 }}>
          <div className="flex justify-between f-body" style={{ color: C.ink, fontWeight: 700, fontSize: 17 }}><span>ثمن التوصيل</span><span><Money value={fee} /></span></div>
          <p className="f-body text-xs mt-1" style={{ color: C.inkMuted }}>
            {km != null ? `${fmtKm(km)} · ${pricing.courierBase} د.م. + ${pricing.courierPerKm} د.م. لكل كلم` : "حدد جوج البلايص على الخريطة باش يتحسب الثمن على حساب المسافة."}
          </p>
        </div>
        <button disabled={!ok || busy} onClick={async () => { setBusy(true); await onSubmit({ mode, desc: desc.trim(), pickup, dropoff, fee }); setBusy(false); }}
          className="btn-press w-full" style={{ height: 56, borderRadius: 18, background: C.accent, color: "#fff", fontWeight: 700, fontSize: 17 }}>
          {busy ? "..." : `صيفط المرسول · ${fee} د.م.`}
        </button>
      </div>
    </div>
  );
}

const CUISINE_ICONS = { "خضرة": "🥬", "خضر وفواكه": "🥬", "بقالة": "🛒", "مواد غذائية": "🛒", "حليب": "🥛", "ألبان": "🥛", "جزارة": "🥩", "مخبزة": "🥖", "مغربي": "🍲", "بيدزا": "🍕", "بيتزا": "🍕", "مشويات": "🔥", "تاكوس": "🌯", "حوت": "🐟", "برغر": "🍔", "حلويات": "🍰", "قهوة": "☕" };
function cuisineIcon(c) { return CUISINE_ICONS[c] || "🍽️"; }

function CustomerHome({ restaurants, pricing, onOpenRestaurant, onErrand, onCourier }) {
  const [query, setQuery] = useState("");
  const [cuisine, setCuisine] = useState("all");
  const [section, setSection] = useState("food"); // food | shop
  const pool = restaurants.filter((r) => (r.kind === "shop" ? "shop" : "food") === section);
  const cuisines = ["all", ...Array.from(new Set(pool.map((r) => r.cuisine).filter(Boolean)))];
  const list = pool
    .filter((r) => !query || r.name.includes(query) || (r.cuisine || "").includes(query) || (r.items || []).some((it) => it.name.includes(query)))
    .filter((r) => cuisine === "all" || r.cuisine === cuisine);
  return (
    <div className="pb-6 anim-fade-slide">
      <div className="px-4 pt-4">
        <div className="zellige relative overflow-hidden" style={{ borderRadius: 22, padding: "22px 20px 20px" }}>
          <p className="f-body text-sm" style={{ color: "rgba(255,255,255,.9)" }}>التوصيل متاح فـ {SERVICE_CITY}</p>
          <h1 className="f-display" style={{ color: "#fff", fontSize: 30, fontWeight: 700, lineHeight: 1.15, marginTop: 4 }}>{section === "shop" ? <>شنو خاصك<br />من السوق؟</> : <>شنو بغيتي<br />تاكل اليوم؟</>}</h1>
          <div className="flex items-center gap-2 px-4 mt-4" style={{ background: "#fff", borderRadius: 14, height: 50, boxShadow: "0 6px 18px rgba(0,0,0,.12)" }}>
            <span style={{ fontSize: 18 }}>🔍</span>
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={section === "shop" ? "قلب على محل ولا سلعة" : "قلب على مطعم ولا طبق"}
              className="f-body bg-transparent outline-none w-full" style={{ color: C.ink, fontSize: 16 }} />
          </div>
        </div>
      </div>
      <div className="grid grid-cols-3 gap-2 px-4 mt-4">
        {[
          { id: "food", icon: "🍽️", label: "ماكلة", on: () => { setSection("food"); setCuisine("all"); } },
          { id: "shop", icon: "🛒", label: "السوق", on: () => { setSection("shop"); setCuisine("all"); } },
          { id: "courier", icon: "📦", label: "مرسول", on: onCourier },
        ].map((b) => {
          const active = section === b.id;
          return (
            <button key={b.id} onClick={b.on} className="tap flex flex-col items-center justify-center gap-1" style={{ height: 84, borderRadius: 18, background: active ? C.ink : C.panel, border: `1px solid ${active ? C.ink : C.hairline}`, boxShadow: "0 2px 10px rgba(97,52,23,.06)" }}>
              <span style={{ fontSize: 28 }}>{b.icon}</span>
              <span className="f-body" style={{ fontSize: 15, fontWeight: 700, color: active ? "#fff" : C.ink }}>{b.label}</span>
            </button>
          );
        })}
      </div>
      {section === "shop" && (
        <div className="px-4 mt-4">
          <button onClick={onErrand} className="card-tap w-full flex items-center gap-3 p-4 text-right" style={{ background: C.saffronSoft, borderRadius: 18, border: `1px solid ${C.saffron}` }}>
            <span className="flex items-center justify-center shrink-0" style={{ width: 54, height: 54, borderRadius: 16, background: C.saffron, fontSize: 28 }}>📝</span>
            <span className="flex-1 min-w-0">
              <span className="f-display block" style={{ color: C.ink, fontSize: 19, fontWeight: 700 }}>جيب لي من السوق</span>
              <span className="f-body text-xs block" style={{ color: C.inkMuted }}>كتب الليستة ديالك (خضرة، حليب، مواد غذائية...) والسائق يشريها · الخدمة <Money value={pricing ? pricing.errandFee : 0} /></span>
            </span>
            <span style={{ color: C.ink, fontSize: 20 }}>←</span>
          </button>
        </div>
      )}
      {cuisines.length > 2 && (
        <div className="flex gap-3 px-4 mt-5 mb-1 overflow-x-auto" style={{ scrollbarWidth: "none" }}>
          {cuisines.map((c) => {
            const active = cuisine === c;
            return (
              <button key={c} onClick={() => setCuisine(c)} className="tap flex flex-col items-center gap-1.5 shrink-0" style={{ width: 70 }}>
                <span className="flex items-center justify-center" style={{ width: 62, height: 62, borderRadius: 20, fontSize: 28, background: active ? C.accent : C.panelRaised, border: `2px solid ${active ? C.accent : C.hairline}`, boxShadow: active ? "0 6px 16px rgba(212,66,42,.28)" : "none" }}>
                  {c === "all" ? "✨" : cuisineIcon(c)}
                </span>
                <span className="f-body" style={{ fontSize: 13, color: active ? C.accent : C.inkMuted, fontWeight: active ? 700 : 600 }}>{c === "all" ? "الكل" : c}</span>
              </button>
            );
          })}
        </div>
      )}
      <div className="px-4 mt-5 mb-3 flex items-baseline justify-between">
        <h2 className="f-display" style={{ color: C.ink, fontSize: 22, fontWeight: 700 }}>{section === "shop" ? "المحلات" : "المطاعم"}</h2>
        <span className="f-body text-sm" style={{ color: C.inkMuted }}>{list.length} {section === "shop" ? "محل" : "مطعم"}</span>
      </div>
      <div className="px-4 flex flex-col gap-4">
        {list.length === 0 && <Empty text={pool.length ? "ما لقينا والو بهاد البحث." : section === "shop" ? "مازال ما كاين حتى محل مسجل. تقدر تطلب بالليستة من «جيب لي من السوق»." : "ما كاين حتى مطعم مسجل دابا. صاحب التطبيق خاصو يزيد المطاعم من لوحة التحكم."} />}
        {list.map((r, idx) => {
          const avg = avgRating(r.ratingSum, r.ratingCount);
          const dishes = (r.items || []).filter((it) => it.imageUrl).slice(0, 4);
          return (
          <button key={r.id} onClick={() => onOpenRestaurant(r)} className="card-tap anim-fade-slide text-right overflow-hidden"
            style={{ background: C.panel, borderRadius: 20, border: `1px solid ${C.hairline}`, animationDelay: `${Math.min(idx, 6) * 0.04}s` }}>
            <div className="relative" style={{ height: 150, background: C.panelRaised }}>
              {r.imageUrl ? (
                <img src={r.imageUrl} alt={r.name} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
              ) : (
                <div className="zellige w-full h-full flex items-center justify-center" style={{ fontSize: 54 }}>{cuisineIcon(r.cuisine)}</div>
              )}
              {dishes.length > 0 && (
                <div className="absolute flex gap-1.5" style={{ bottom: 10, left: 10 }}>
                  {dishes.map((it) => <img key={it.id} src={it.imageUrl} alt="" style={{ width: 40, height: 40, borderRadius: 12, objectFit: "cover", border: "2px solid #fff", boxShadow: "0 2px 8px rgba(0,0,0,.18)" }} />)}
                </div>
              )}
              {avg && <span className="absolute f-body" style={{ top: 10, right: 10, background: "#fff", color: C.ink, borderRadius: 999, padding: "3px 10px", fontSize: 13, fontWeight: 700 }}><span style={{ color: C.saffron }}>★</span> {avg}</span>}
            </div>
            <div className="px-4 py-3">
              <p className="f-display" style={{ color: C.ink, fontSize: 20, fontWeight: 700 }}>{r.name}</p>
              <div className="flex flex-wrap items-center gap-2 mt-1.5">
                <span className="f-body text-xs px-2.5 py-1" style={{ background: C.panelRaised, color: C.inkMuted, borderRadius: 999, fontWeight: 600 }}>{cuisineIcon(r.cuisine)} {r.cuisine || "—"}</span>
                <span className="f-body text-xs px-2.5 py-1" style={{ background: C.oliveSoft, color: C.olive, borderRadius: 999, fontWeight: 600 }}>🛵 التوصيل <Money value={r.fee} /></span>
                {r.minOrder ? <span className="f-body text-xs" style={{ color: C.inkFaint }}>أقل طلب {r.minOrder} د.م.</span> : null}
              </div>
            </div>
          </button>
          );
        })}
      </div>
    </div>
  );
}

function RestaurantDetail({ restaurant, cart, setCart, onBack, onOpenCart }) {
  const items = restaurant.items || [];
  const lines = cartLines(restaurant, cart);
  const cartCount = lines.reduce((a, l) => a + l.qty, 0);
  const cartTotal = lines.reduce((s, l) => s + lineUnit(l.item, l) * l.qty, 0);
  const [optItem, setOptItem] = useState(null);
  const byId = Object.fromEntries(items.map((i) => [i.id, i]));
  const addLine = (itemId, choices, qty) => setCart((c) => {
    const key = itemId + (choices.length ? "|" + choices.map((x) => x.g + ":" + x.n).join(",") : "");
    const cur = c[key];
    return { ...c, [key]: { itemId, choices, qty: (cur ? cur.qty : 0) + qty } };
  });
  // Dishes with options open the options sheet; plain ones go straight in.
  const add = (id) => { const it = byId[id]; if (it && (it.options || []).length) setOptItem(it); else addLine(id, [], 1); };
  const remove = (id) => setCart((c) => {
    const keys = Object.keys(c).filter((k) => c[k].itemId === id);
    const k = keys[keys.length - 1]; if (!k) return c;
    const n = { ...c, [k]: { ...c[k], qty: c[k].qty - 1 } };
    if (n[k].qty <= 0) delete n[k];
    return n;
  });
  const qtyOf = (id) => cartQtyFor(cart, id);

  return (
    <div className="flex flex-col h-full anim-fade-slide">
      <div className="relative shrink-0" style={{ height: 190, background: C.panelRaised }}>
        {restaurant.imageUrl ? (
          <img src={restaurant.imageUrl} alt={restaurant.name} className="anim-fade" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
        ) : (
          <div className="zellige w-full h-full flex items-center justify-center" style={{ fontSize: 64 }}>{cuisineIcon(restaurant.cuisine)}</div>
        )}
        <button onClick={onBack} aria-label="رجوع" className="tap absolute flex items-center justify-center" style={{ top: 12, right: 12, width: 44, height: 44, borderRadius: 999, background: "#fff", color: C.ink, fontSize: 22, boxShadow: "0 4px 14px rgba(0,0,0,.18)" }}>→</button>
      </div>
      <div className="px-4 relative" style={{ marginTop: -28 }}>
        <div style={{ background: C.panel, borderRadius: 20, padding: "14px 16px", border: `1px solid ${C.hairline}`, boxShadow: "0 8px 24px rgba(97,52,23,.10)" }}>
          <h2 className="f-display" style={{ color: C.ink, fontSize: 24, fontWeight: 700, lineHeight: 1.2 }}>{restaurant.name}</h2>
          <div className="flex flex-wrap items-center gap-2 mt-1.5">
            <span className="f-body text-xs px-2.5 py-1" style={{ background: C.panelRaised, color: C.inkMuted, borderRadius: 999, fontWeight: 600 }}>{cuisineIcon(restaurant.cuisine)} {restaurant.cuisine || "—"}</span>
            <span className="f-body text-xs px-2.5 py-1" style={{ background: C.oliveSoft, color: C.olive, borderRadius: 999, fontWeight: 600 }}>🛵 <Money value={restaurant.fee} /></span>
            {restaurant.minOrder ? <span className="f-body text-xs" style={{ color: C.inkFaint }}>أقل طلب {restaurant.minOrder} د.م.</span> : null}
          </div>
        </div>
      </div>
      <div className="pt-3" />
      {(restaurant.address || restaurant.phone || restaurant.website) && (
        <div className="px-5 pb-4 flex flex-col gap-1.5">
          {restaurant.address && <p className="f-body text-xs" style={{ color: C.inkMuted }}>📍 {restaurant.address}</p>}
          <div className="flex items-center gap-3">
            {restaurant.phone && (
              <a href={`tel:${restaurant.phone}`} className="f-body text-xs px-3 py-1.5" style={{ background: C.accentSoft, color: C.accent, borderRadius: 8, fontWeight: 600 }}>📞 اتصل بالمطعم</a>
            )}
            {restaurant.website && (
              <a href={restaurant.website.startsWith("http") ? restaurant.website : `https://${restaurant.website}`} target="_blank" rel="noopener noreferrer"
                className="f-body text-xs px-3 py-1.5" style={{ border: `1px solid ${C.hairline}`, color: C.inkMuted, borderRadius: 8 }}>🌐 الموقع الإلكتروني</a>
            )}
          </div>
        </div>
      )}
      <div className="flex-1 px-4 pb-4 flex flex-col gap-3">
        {items.length === 0 && <Empty text="هاد المطعم ماعندوش أطباق مسجلة بعد." />}
        {items.length > 0 && <h3 className="f-display" style={{ color: C.ink, fontSize: 20, fontWeight: 700 }}>المينيو</h3>}
        {items.map((it) => (
          <div key={it.id} className="flex items-center justify-between gap-3 p-3" style={{ background: C.panel, borderRadius: 18, border: `1px solid ${C.hairline}`, boxShadow: qtyOf(it.id) ? `0 0 0 2px ${C.accent}` : "0 2px 10px rgba(97,52,23,.05)" }}>
            {it.imageUrl ? (
              <img src={it.imageUrl} alt={it.name} className="shrink-0" style={{ width: 92, height: 92, borderRadius: 14, objectFit: "cover" }} />
            ) : (
              <div className="shrink-0 flex items-center justify-center" style={{ width: 92, height: 92, borderRadius: 14, background: C.panelRaised, fontSize: 34 }}>🍽️</div>
            )}
            <div className="flex-1 min-w-0">
              <p className="f-body" style={{ color: C.ink, fontSize: 17, fontWeight: 700, lineHeight: 1.3 }}>{it.name}</p>
              {it.desc && <p className="f-body text-xs mt-0.5" style={{ color: C.inkMuted }}>{it.desc}</p>}
              {(it.options || []).length > 0 && <p className="f-body text-xs mt-0.5" style={{ color: C.zellige, fontWeight: 600 }}>✚ فيه خيارات: {it.options.map((g) => g.name).join("، ")}</p>}
              <div className="flex items-center justify-between gap-2 mt-2">
                <p className="f-display" style={{ color: C.accent, fontSize: 18, fontWeight: 700 }}><Money value={it.price} /></p>
                {qtyOf(it.id) ? (
                  <div className="flex items-center gap-2" style={{ background: C.panelRaised, borderRadius: 999, padding: 3 }}>
                    <button onClick={() => remove(it.id)} aria-label="نقص" className="tap flex items-center justify-center" style={{ width: 34, height: 34, borderRadius: 999, background: "#fff", color: C.ink, fontSize: 20, fontWeight: 700 }}>−</button>
                    <span key={qtyOf(it.id)} className="f-display anim-pop" style={{ color: C.ink, minWidth: 16, textAlign: "center", fontSize: 17, fontWeight: 700 }}>{qtyOf(it.id)}</span>
                    <button onClick={() => { add(it.id); playTick(); }} aria-label="زيد" className="tap flex items-center justify-center" style={{ width: 34, height: 34, borderRadius: 999, background: C.accent, color: "#fff", fontSize: 20, fontWeight: 700 }}>+</button>
                  </div>
                ) : (
                  <button onClick={() => { add(it.id); playTick(); }} aria-label="زيد للسلة" className="tap flex items-center justify-center shrink-0" style={{ width: 40, height: 40, borderRadius: 999, background: C.accent, color: "#fff", fontSize: 22, fontWeight: 700, boxShadow: "0 4px 12px rgba(212,66,42,.3)" }}>+</button>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>
      {cartCount > 0 && (
        <div className="px-4 pb-4 pt-6 anim-fade-slide" style={{ position: "sticky", bottom: 0, background: `linear-gradient(to top, ${C.void} 65%, rgba(255,248,241,0))` }}>
          <button onClick={onOpenCart} className="btn-press w-full flex items-center justify-between px-5" style={{ background: C.accent, borderRadius: 18, height: 58, boxShadow: "0 8px 22px rgba(212,66,42,.32)" }}>
            <span className="f-body" style={{ color: "#fff", fontWeight: 700, fontSize: 16 }}>🛒 شوف السلة · {cartCount}</span>
            <span className="f-display" style={{ color: "#fff", fontWeight: 700, fontSize: 18 }}><Money value={cartTotal} /></span>
          </button>
        </div>
      )}
      {optItem && <OptionsSheet item={optItem} onClose={() => setOptItem(null)} onAdd={(choices, qty) => { addLine(optItem.id, choices, qty); setOptItem(null); playTick(); showToast("تزاد للسلة", "success", "🛒"); }} />}
    </div>
  );
}

function CartScreen({ restaurant, cart, onBack, onCheckout }) {
  const lines = cartLines(restaurant, cart);
  const subtotal = lines.reduce((s, l) => s + lineUnit(l.item, l) * l.qty, 0);
  const total = subtotal + Number(restaurant.fee || 0);
  const [placing, setPlacing] = useState(false);
  const [address, setAddress] = useState("");
  const [note, setNote] = useState("");
  const minOrder = Number(restaurant.minOrder || 0);
  const belowMin = minOrder > subtotal;
  return (
    <div className="flex flex-col h-full anim-fade-slide">
      <div className="px-5 pt-5 pb-4 flex items-center gap-3">
        <button onClick={onBack} className="tap p-1 -ml-1" style={{ color: C.ink }}>→</button>
        <h2 className="f-display" style={{ color: C.ink, fontSize: 18, fontWeight: 700 }}>سلتك</h2>
      </div>
      <div className="flex-1 overflow-y-auto px-5 flex flex-col gap-3">
        {lines.map((l) => (
          <div key={l.key} className="flex items-center justify-between gap-3 py-3 anim-fade" style={{ borderBottom: `1px solid ${C.hairline}` }}>
            {l.item.imageUrl && <img src={l.item.imageUrl} alt="" className="shrink-0" style={{ width: 52, height: 52, borderRadius: 12, objectFit: "cover" }} />}
            <div className="flex-1 min-w-0">
              <p className="f-body" style={{ color: C.ink, fontWeight: 700, fontSize: 16 }}>{l.qty} × {l.item.name}</p>
              {l.choices && l.choices.length > 0 && <p className="f-body text-xs" style={{ color: C.inkMuted }}>{choicesText(l.choices)}</p>}
            </div>
            <span className="f-display" style={{ color: C.ink, fontWeight: 700, fontSize: 16 }}><Money value={lineUnit(l.item, l) * l.qty} /></span>
          </div>
        ))}
        <div className="mt-2 flex flex-col gap-2">
          <div className="flex justify-between f-body text-sm" style={{ color: C.inkMuted }}><span>المجموع الفرعي</span><span><Money value={subtotal} /></span></div>
          <div className="flex justify-between f-body text-sm" style={{ color: C.inkMuted }}><span>رسوم التوصيل</span><span><Money value={restaurant.fee} /></span></div>
          <div className="flex justify-between f-display text-base pt-2" style={{ color: C.ink, fontWeight: 700, borderTop: `1px solid ${C.hairline}` }}>
            <span>الإجمالي</span><span style={{ color: C.accent }}><Money value={total} /></span>
          </div>
        </div>
        {belowMin && (
          <p className="f-body text-xs shake" style={{ color: C.rust }}>أقل طلب فهاد المطعم هو {minOrder} د.م. — زيد شي طبق باش توصل.</p>
        )}
        <div className="mt-2">
          <p className="f-body text-xs mb-1.5" style={{ color: C.inkMuted }}>عنوان التوصيل</p>
          <div className="flex items-center px-4" style={{ ...fieldStyle, height: 46 }}>
            <input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="الحي، الزنقة، رقم الدار..."
              className="input-polished f-body bg-transparent outline-none w-full text-sm" style={{ color: C.ink }} />
          </div>
        </div>
        <div>
          <p className="f-body text-xs mb-1.5" style={{ color: C.inkMuted }}>ملاحظة (اختياري)</p>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="مثلا: بلا ملحة بزاف، ضرب الجرس مرتين..."
            className="input-polished f-body outline-none w-full px-4 py-3" style={{ ...fieldStyle, height: "auto", color: C.ink, fontSize: 16, resize: "none" }} />
        </div>
      </div>
      <div className="px-5 py-4">
        <button onClick={async () => { setPlacing(true); await onCheckout(address, note.trim()); setPlacing(false); }}
          disabled={placing || belowMin || !address.trim()} data-loading={placing ? "true" : "false"} className="btn-press w-full f-body text-sm"
          style={{ background: C.accent, color: C.void, borderRadius: 14, height: 52, fontWeight: 700, opacity: (placing || belowMin || !address.trim()) ? 0.5 : 1 }}>
          {placing ? "..." : "تأكيد الطلب"}
        </button>
      </div>
    </div>
  );
}

const ORDER_STEPS = [
  { key: "placed", label: "تم تأكيد طلبك" },
  { key: "accepted", label: "سائق قبل الطلب" },
  { key: "picked_up", label: "السائق فالطريق إليك" },
  { key: "delivered", label: "تم التوصيل" },
];
function stepIndex(status) { const i = ORDER_STEPS.findIndex((s) => s.key === status); return i < 0 ? 0 : i; }

/* ===========================================================
   USSD layer
   -----------------------------------------------------------
   This lets a customer with no internet use مرسول over a plain
   USSD session (dial a short code, navigate a text menu by
   phone keypad). It writes to the SAME "orders" collection as
   the web app — no separate order system — tagging each order
   with source: "ussd" so it's indistinguishable to drivers and
   shows up with a badge for the owner.

   handleUssdRequest() below is written in the exact shape a
   real telecom USSD gateway calls a webhook with (sessionId,
   phoneNumber, text — the same contract Africa's Talking,
   Infobip and most Moroccan aggregators use): so this function
   can be lifted almost as-is into a real server endpoint later.
   See USSD_PROVIDER_CONFIG below for what's still missing to
   go live with a real operator.
=========================================================== */

/* NOT a real credential. No API key belongs in client-side code
   like this file — a live integration needs a server endpoint
   that holds the operator's credentials and forwards requests
   to handleUssdRequest(). This object only documents the shape
   future config would take; nothing here is read by any network
   call. Replace `connected: false` only once that server exists. */
const USSD_PROVIDER_CONFIG = {
  connected: false,
  shortCode: "*123#", // placeholder — assigned by the operator/aggregator, not chosen by us
  provider: null,     // "inwi" | "orange" | "iam" | "aggregator" (e.g. Africa's Talking) — set once contracted
  webhookUrl: null,   // the HTTPS endpoint the operator will POST to — must be a real backend, not this page
};

/* In-memory session store for the simulator only — intentionally
   NOT persisted (not localStorage, not the db). A real deployment
   would keep this server-side (e.g. a sessions table or Redis),
   since a browser tab has no relationship to a real USSD session. */
const ussdSessions = new Map();

function ussdNewSession() {
  return { step: "MAIN", restaurantId: null, pendingItemId: null, cart: {}, cancelOrderId: null };
}

async function handleUssdRequest({ sessionId, phoneNumber, text, db }) {
  const phone = normalizePhone(phoneNumber);
  const parts = (text || "").split("*").filter((p) => p !== "");
  const input = parts.length ? parts[parts.length - 1].trim() : "";

  if (!text) ussdSessions.set(sessionId, ussdNewSession());
  let s = ussdSessions.get(sessionId) || ussdNewSession();

  const end = (message) => { ussdSessions.delete(sessionId); return { type: "END", message }; };
  const con = (message) => { ussdSessions.set(sessionId, s); return { type: "CON", message }; };

  const customerName = async () => {
    try {
      const u = await db.doc("users/" + phone).get();
      return u.exists ? u.data().name : "زبون (USSD)";
    } catch (e) { return "زبون (USSD)"; }
  };

  const findOngoingOrder = async () => {
    const snap = await db.collection("orders").where("customerPhone", "==", phone).orderBy("createdAt", "desc").limit(20).get();
    return snap.docs.map((d) => ({ id: d.id, ...d.data() })).find((o) => o.status !== "delivered" && o.status !== "cancelled");
  };

  // ---- MAIN MENU ----
  if (s.step === "MAIN") {
    if (!text) {
      return con(`مرحبا بيك فـ ${BRAND}\n1. طلب جديد\n2. تتبع الطلب\n3. طلباتي\n4. إلغاء طلب\n0. خروج`);
    }
    if (input === "1") {
      try {
        const snap = await db.collection("restaurants").orderBy("name").get();
        const restaurants = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        if (!restaurants.length) return end("ماكاين حتى مطعم متاح دابا. عاود حاول من بعد.");
        s.restaurantsCache = restaurants;
        s.step = "PICK_RESTAURANT";
        const page = restaurants.slice(0, 5);
        const lines = page.map((r, i) => `${i + 1}. ${r.name}`).join("\n");
        return con(`اختار المطعم:\n${lines}`);
      } catch (e) { return end("وقع مشكل تقني. عاود حاول من بعد."); }
    }
    if (input === "2") {
      const o = await findOngoingOrder();
      if (!o) return end("ما عندكش طلب جاري دابا.");
      const label = ORDER_STEPS.find((st) => st.key === o.status);
      return end(`طلبك من ${o.restaurantName}:\nالحالة: ${label ? label.label : o.status}`);
    }
    if (input === "3") {
      const snap = await db.collection("orders").where("customerPhone", "==", phone).orderBy("createdAt", "desc").limit(5).get();
      const list = snap.docs.map((d) => d.data());
      if (!list.length) return end("ماعندكش طلبات بعد.");
      const lines = list.map((o, i) => `${i + 1}. ${o.restaurantName} - ${o.total}د.م - ${o.status}`).join("\n");
      return end(`آخر طلباتك:\n${lines}`);
    }
    if (input === "4") {
      const snap = await db.collection("orders").where("customerPhone", "==", phone).where("status", "==", "placed").orderBy("createdAt", "desc").limit(1).get();
      if (snap.empty) return end("ماكاين حتى طلب قابل للإلغاء دابا.");
      const o = { id: snap.docs[0].id, ...snap.docs[0].data() };
      s.cancelOrderId = o.id;
      s.step = "CANCEL_CONFIRM";
      return con(`إلغاء الطلب من ${o.restaurantName} (${o.total} د.م)؟\n1. نعم\n2. لا`);
    }
    if (input === "0") return end("مع السلامة 👋");
    return con(`اختيار غير صحيح.\n1. طلب جديد\n2. تتبع الطلب\n3. طلباتي\n4. إلغاء طلب\n0. خروج`);
  }

  // ---- NEW ORDER: pick restaurant ----
  if (s.step === "PICK_RESTAURANT") {
    const idx = Number(input) - 1;
    const r = s.restaurantsCache && s.restaurantsCache[idx];
    if (!r) return con("رقم غير صحيح. عاود اختار المطعم من اللائحة.");
    s.restaurantId = r.id;
    s.restaurantName = r.name;
    s.itemsCache = r.items || [];
    if (!s.itemsCache.length) { s.step = "MAIN"; return end("هاد المطعم ماعندوش أطباق مسجلة بعد."); }
    s.step = "PICK_ITEM";
    const lines = s.itemsCache.slice(0, 5).map((it, i) => `${i + 1}. ${it.name} - ${it.price}د.م`).join("\n");
    return con(`أطباق ${r.name}:\n${lines}`);
  }

  // ---- NEW ORDER: pick item ----
  if (s.step === "PICK_ITEM") {
    const idx = Number(input) - 1;
    const it = s.itemsCache && s.itemsCache[idx];
    if (!it) return con("رقم غير صحيح. عاود اختار الطبق.");
    s.pendingItemId = it.id;
    s.step = "ENTER_QTY";
    return con(`شحال بغيتي من "${it.name}"؟\nدخل العدد:`);
  }

  // ---- NEW ORDER: quantity ----
  if (s.step === "ENTER_QTY") {
    const qty = parseInt(input, 10);
    if (!qty || qty < 1) return con("دخل رقم صحيح للعدد.");
    s.cart[s.pendingItemId] = (s.cart[s.pendingItemId] || 0) + qty;
    s.step = "ADD_MORE";
    return con("1. زيد طبق آخر\n2. أكمل الطلب");
  }

  // ---- NEW ORDER: add another item or move on ----
  if (s.step === "ADD_MORE") {
    if (input === "1") {
      s.step = "PICK_ITEM";
      const lines = s.itemsCache.slice(0, 5).map((it, i) => `${i + 1}. ${it.name} - ${it.price}د.م`).join("\n");
      return con(`أطباق ${s.restaurantName}:\n${lines}`);
    }
    if (input === "2") {
      s.step = "ENTER_ADDRESS";
      return con("دخل عنوان التوصيل (الحي، الزنقة):");
    }
    return con("اختيار غير صحيح.\n1. زيد طبق آخر\n2. أكمل الطلب");
  }

  // ---- NEW ORDER: address ----
  if (s.step === "ENTER_ADDRESS") {
    if (!input.trim()) return con("دخل عنوان التوصيل:");
    s.address = input.trim();
    s.step = "CONFIRM";
    const items = Object.entries(s.cart).map(([id, qty]) => {
      const it = s.itemsCache.find((x) => x.id === id);
      return { it, qty };
    });
    const subtotal = items.reduce((sum, { it, qty }) => sum + (it ? it.price * qty : 0), 0);
    const restSnap = s.restaurantsCache.find((r) => r.id === s.restaurantId);
    const fee = (restSnap && restSnap.fee) || 0;
    s.total = subtotal + fee;
    const lines = items.map(({ it, qty }) => `${it ? it.name : "?"} x${qty}`).join(", ");
    return con(`تأكيد الطلب:\n${lines}\nالمجموع: ${s.total} د.م\n1. تأكيد\n2. إلغاء`);
  }

  // ---- NEW ORDER: confirm & write to the SAME orders collection ----
  if (s.step === "CONFIRM") {
    if (input === "2") { s.step = "MAIN"; return end("تم إلغاء الطلب."); }
    if (input !== "1") return con("اختيار غير صحيح.\n1. تأكيد\n2. إلغاء");
    try {
      const items = Object.entries(s.cart).map(([id, qty]) => {
        const it = s.itemsCache.find((x) => x.id === id);
        return { name: it ? it.name : "طبق", price: it ? it.price : 0, qty };
      });
      const name = await customerName();
      await db.collection("orders").add({
        customerPhone: phone,
        customerName: name,
        restaurantId: s.restaurantId,
        restaurantName: s.restaurantName,
        items,
        total: s.total,
        deliveryAddress: s.address,
        status: "placed",
        assigned: false,
        driverPhone: null,
        driverName: null,
        customerRating: null,
        driverRating: null,
        source: "ussd",
        createdAt: Date.now(),
      });
      return end(`تم تسجيل طلبك بنجاح!\nالمجموع: ${s.total} د.م\nغادي توصلك مكالمة من السائق.`);
    } catch (e) {
      return end("وقع مشكل وما تسجلش الطلب. عاود حاول من بعد.");
    }
  }

  // ---- CANCEL confirm ----
  if (s.step === "CANCEL_CONFIRM") {
    if (input === "1") {
      try {
        await db.doc("orders/" + s.cancelOrderId).update({ status: "cancelled" });
        return end("تم إلغاء الطلب.");
      } catch (e) { return end("وقع مشكل وما تلغاش الطلب."); }
    }
    return end("تم التراجع، الطلب باقي كيفما هو.");
  }

  return end("انتهت الجلسة.");
}

function OrderTracking({ order, hasOrder, pastOrders = [], onCancel, onRate }) {
  const [rStars, setRStars] = useState(0);
  const [dStars, setDStars] = useState(0);
  const [rated, setRated] = useState(false);
  const announcedDelivered = useRef(null);

  useEffect(() => {
    if (order && order.status === "delivered" && announcedDelivered.current !== order.id) {
      announcedDelivered.current = order.id;
      playDelivered();
      showToast("تم التوصيل 🎉", "success", "✓");
    }
  }, [order && order.status, order && order.id]);

  const history = pastOrders.length > 0 && (
    <div className="px-5 pt-2 pb-4">
      <SectionTitle>طلبات سابقة</SectionTitle>
      <div className="flex flex-col gap-2 px-0">
        {pastOrders.map((o) => (
          <div key={o.id} className="flex items-center justify-between py-2 px-1" style={{ borderBottom: `1px solid ${C.hairline}` }}>
            <div>
              <p className="f-body text-sm" style={{ color: C.ink }}>{o.restaurantName}</p>
              <p className="f-body text-xs" style={{ color: C.inkFaint }}>{o.status === "cancelled" ? "ملغي" : "توصل"} · {new Date(o.createdAt).toLocaleDateString("ar-MA")}</p>
            </div>
            <span className="f-body text-sm" style={{ color: C.inkMuted }}><Money value={o.total} /></span>
          </div>
        ))}
      </div>
    </div>
  );

  if (!hasOrder) return (<><Empty text="ما عندكش طلبات جارية دابا. اطلب شي حاجة باش تشوفها هنا." />{history}</>);
  if (order === undefined) return <Empty text="كنجيبو الطلب..." />;
  if (order === null) return (<><Empty text="ما لقيناش هاد الطلب." />{history}</>);

  if (order.status === "cancelled") {
    return (
      <div className="px-5 pt-5 pb-4 anim-fade-slide">
        <div className="text-center px-4 py-6 anim-scale-in" style={{ background: C.rustSoft, borderRadius: 14 }}>
          <p className="f-body text-sm" style={{ color: C.rust, fontWeight: 700 }}>تم إلغاء هاد الطلب</p>
        </div>
        {history}
      </div>
    );
  }

  const idx = stepIndex(order.status);
  const callHref = order.driverPhone ? `tel:${order.driverPhone}` : null;

  return (
    <div className="px-5 pt-5 pb-4 anim-fade-slide">
      <p className="f-body text-xs" style={{ color: C.inkMuted }}>{KIND_LABEL[orderKind(order)]}</p>
      <h2 className="f-display" style={{ color: C.ink, fontSize: 22, fontWeight: 700 }}>{order.restaurantName}</h2>
      {order.deliveryAddress && <p className="f-body text-xs mt-1" style={{ color: C.inkFaint }}>📍 {order.deliveryAddress}</p>}
      <div className="mt-4 p-4" style={{ background: C.panel, borderRadius: 16, border: `1px solid ${C.hairline}` }}>
        <OrderSummary order={order} />
        <div className="flex justify-between f-display mt-3 pt-3" style={{ borderTop: `1px solid ${C.hairline}`, color: C.ink, fontWeight: 700, fontSize: 17 }}>
          <span>{orderKind(order) === "errand" ? "ثمن الخدمة" : "الإجمالي"}</span><span style={{ color: C.accent }}><Money value={order.total} /></span>
        </div>
        {order.driverName && <div className="mt-3 flex items-center justify-between gap-2"><span className="f-body text-sm" style={{ color: C.ink }}>🛵 {order.driverName}</span><TelLink phone={order.driverPhone} label="السائق" /></div>}
      </div>

      <div className="mt-6 flex flex-col">
        {ORDER_STEPS.map((s, i) => {
          const done = i <= idx;
          const isLast = i === ORDER_STEPS.length - 1;
          return (
            <div key={s.key} className="timeline-step">
              <div className="timeline-rail">
                <div className={`timeline-dot ${done ? "done" : ""} ${i === idx ? "current" : ""}`}>{done && i < idx ? "✓" : ""}</div>
                {!isLast && <div className={`timeline-line ${i < idx ? "done" : ""}`} />}
              </div>
              <div className="pb-7">
                <p className="f-body text-sm" style={{ color: done ? C.ink : C.inkFaint, fontWeight: i === idx ? 700 : done ? 600 : 400, transition: "color .3s ease" }}>{s.label}</p>
                {i === idx && <span className="status-badge-new f-body inline-flex text-[10px] mt-1 px-2 py-1" style={{ color: C.accent, background: C.accentSoft, borderRadius: 999, fontWeight: 700 }}>جاري الآن</span>}
              </div>
            </div>
          );
        })}
      </div>

      {idx === 0 && onCancel && (
        <button onClick={onCancel} className="tap w-full f-body text-sm mb-2" style={{ border: `1px solid ${C.rust}`, color: C.rust, borderRadius: 12, height: 44, fontWeight: 600 }}>
          إلغاء الطلب
        </button>
      )}

      {order.driverName && idx >= 1 && idx < 3 && (
        <div className="flex items-center gap-3 px-4 py-3 mt-1 anim-fade-slide" style={{ background: C.panel, borderRadius: 14, border: `1px solid ${C.hairline}` }}>
          <div className="flex items-center justify-center" style={{ width: 40, height: 40, borderRadius: 999, background: C.oliveSoft }}>🏍️</div>
          <div className="flex-1">
            <p className="f-body text-sm" style={{ color: C.ink, fontWeight: 600 }}>{order.driverName}، سائقك</p>
            <p className="f-body text-xs" style={{ color: C.inkMuted }}>كيجهز الطلب ديالك</p>
          </div>
          {callHref && <a href={callHref} className="tap f-body text-xs px-3 py-2" style={{ background: C.accentSoft, color: C.accent, borderRadius: 8, fontWeight: 600 }}>📞 اتصل</a>}
        </div>
      )}

      {idx === 3 && (
        <div className="text-center mt-2 px-4 py-6 anim-pop" style={{ background: C.oliveSoft, borderRadius: 14 }}>
          <p className="f-body text-sm" style={{ color: C.olive, fontWeight: 700 }}>توصل طلبك، بالصحة!</p>
        </div>
      )}

      {idx === 3 && !order.customerRating && !rated && onRate && (
        <div className="mt-4 p-4 anim-scale-in" style={{ background: C.panel, borderRadius: 14, border: `1px solid ${C.hairline}` }}>
          <p className="f-body text-sm mb-2" style={{ color: C.ink, fontWeight: 600 }}>{order.restaurantId ? (orderKind(order) === "shop" ? "قيم المحل" : "قيم المطعم") : "قيم الخدمة"}</p>
          <StarRating value={rStars} onRate={setRStars} size={22} />
          {order.driverName && (
            <>
              <p className="f-body text-sm mt-4 mb-2" style={{ color: C.ink, fontWeight: 600 }}>قيم السائق</p>
              <StarRating value={dStars} onRate={setDStars} size={22} />
            </>
          )}
          <button
            onClick={async () => { await onRate({ restaurantStars: rStars, driverStars: dStars }); setRated(true); }}
            disabled={!rStars}
            className="btn-press w-full f-body text-sm mt-4"
            style={{ background: C.accent, color: C.void, borderRadius: 10, height: 42, fontWeight: 700, opacity: rStars ? 1 : 0.5 }}
          >
            إرسال التقييم
          </button>
        </div>
      )}
      {(order.customerRating || rated) && idx === 3 && (
        <p className="f-body text-xs text-center mt-3 anim-fade" style={{ color: C.inkFaint }}>شكرا على تقييمك 🙏</p>
      )}

      {history}
    </div>
  );
}

function ProfileScreen({ name, sub }) {
  const [sound, setSound] = useState(() => localStorage.getItem("morsoul_sound") !== "off");
  const [haptic, setHaptic] = useState(() => localStorage.getItem("morsoul_haptic") !== "off");
  const toggleSound = () => { const next = !sound; setSound(next); setSoundEnabled(next); if (next) playTick(); };
  const toggleHaptic = () => { const next = !haptic; setHaptic(next); setHapticEnabled(next); if (next && navigator.vibrate) navigator.vibrate(35); };
  const Toggle = ({ value, onClick }) => (
    <button onClick={onClick} className="tap" aria-pressed={value} style={{ width: 48, height: 28, borderRadius: 999, border: "none", background: value ? C.accent : C.hairline, padding: 3, transition: "background .2s ease" }}>
      <span style={{ display: "block", width: 22, height: 22, borderRadius: 999, background: "#fff", transform: value ? "translateX(-20px)" : "translateX(0)", transition: "transform .2s cubic-bezier(.2,.8,.2,1)" }} />
    </button>
  );
  return (
    <div className="px-5 pt-6 anim-fade-slide">
      <div className="surface-card flex items-center gap-3 mb-5 p-4" style={{ borderRadius: 18 }}>
        <div className="flex items-center justify-center f-display soft-glow" style={{ width: 54, height: 54, borderRadius: 999, background: C.accentSoft, color: C.accent, fontSize: 20, fontWeight: 700 }}>{name[0]}</div>
        <div>
          <p className="f-body" style={{ color: C.ink, fontSize: 16, fontWeight: 700 }}>{name}</p>
          <p className="f-body text-xs mt-0.5" style={{ color: C.inkMuted }}>{sub}</p>
        </div>
      </div>
      <div className="surface-card overflow-hidden card-tap" style={{ borderRadius: 18 }}>
        <div className="flex items-center justify-between p-4" style={{ borderBottom: `1px solid ${C.hairline}` }}>
          <div><p className="f-body text-sm" style={{ color: C.ink, fontWeight: 600 }}>الأصوات</p><p className="f-body text-xs mt-0.5" style={{ color: C.inkFaint }}>تنبيهات الطلبات والتأكيدات</p></div>
          <Toggle value={sound} onClick={toggleSound} />
        </div>
        <div className="flex items-center justify-between p-4">
          <div><p className="f-body text-sm" style={{ color: C.ink, fontWeight: 600 }}>الاهتزاز</p><p className="f-body text-xs mt-0.5" style={{ color: C.inkFaint }}>تنبيه لمسي عند الأحداث المهمة</p></div>
          <Toggle value={haptic} onClick={toggleHaptic} />
        </div>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------
   DRIVER
--------------------------------------------------------- */
function DriverApp({ db, session, onLogout }) {
  const [tab, setTab] = useState("deliveries");
  const [activeOrderId, setActiveOrderId] = useState(null);

  const { docs: available } = useCollection(db, "orders", (c) => c.where("assigned", "==", false).where("status", "!=", "cancelled").orderBy("createdAt", "desc").limit(30), "avail");
  const { docs: mine } = useCollection(db, "orders", (c) => c.where("driverPhone", "==", session.phone).orderBy("createdAt", "desc").limit(30), session.phone);
  const activeOrder = useDoc(db, activeOrderId ? "orders/" + activeOrderId : null);
  const myProfile = useDoc(db, "users/" + session.phone);
  const { docs: restaurants } = useCollection(db, "restaurants", null, "rests");
  const { docs: driverLocs } = useCollection(db, "driverLocations", null, "dlocs");
  const { docs: places } = useCollection(db, "places", null, "places");
  const shiftsDoc = useDoc(db, "settings/shifts");
  const shifts = shiftList(shiftsDoc);
  const now = useNow(5000);
  const myLoc = driverLocs.find((l) => l.id === session.phone) || null;
  const myShift = myProfile && myProfile.shiftId ? shifts.find((s) => s.id === myProfile.shiftId) || null : null;
  const onDuty = !!(myLoc && myLoc.onDuty) && inShiftNow(myShift, now);
  const restaurantsById = useMemo(() => Object.fromEntries(restaurants.map((r) => [r.id, r])), [restaurants]);
  const offers = available.map((o) => ({ order: o, offer: offerFor(o, session.phone, restaurantsById, driverLocs, shifts, now) }));
  const visibleOffers = onDuty ? offers.filter((x) => x.offer.visible).sort((a, b) => (a.offer.km ?? 1e9) - (b.offer.km ?? 1e9)) : [];
  const waitingNearer = onDuty ? offers.filter((x) => !x.offer.visible) : [];
  const visibleIds = visibleOffers.map((x) => x.order.id).join(",");
  const [seenIds, setSeenIds] = useState("");
  const unseen = visibleOffers.some((x) => !seenIds.split(",").includes(x.order.id));
  useRepeatingAlert(unseen && !activeOrderId);

  const writeLoc = async (patch) => {
    const base = myLoc ? (({ id, ...rest }) => rest)(myLoc) : { onDuty: false, busy: false };
    await db.doc("driverLocations/" + session.phone).set({ ...base, name: session.name, ...patch, updatedAt: Date.now() });
  };
  const setLocation = (lat, lng) => writeLoc({ lat, lng });
  // While on shift, follow the phone's GPS: write when moved 150 m or every 2 minutes.
  const lastGps = useRef(null);
  const writeLocRef = useRef(null);
  writeLocRef.current = writeLoc;
  useEffect(() => {
    if (!onDuty || !navigator.geolocation) return;
    const id = navigator.geolocation.watchPosition((pos) => {
      const p = { lat: +pos.coords.latitude.toFixed(6), lng: +pos.coords.longitude.toFixed(6), t: Date.now() };
      const prev = lastGps.current;
      if (!prev || distKm(prev, p) > 0.15 || p.t - prev.t > 120000) {
        lastGps.current = p;
        writeLocRef.current && writeLocRef.current({ lat: p.lat, lng: p.lng });
      }
    }, () => {}, { enableHighAccuracy: true, maximumAge: 30000, timeout: 30000 });
    return () => navigator.geolocation.clearWatch(id);
  }, [onDuty]);
  const gpsOnce = () => new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: +pos.coords.latitude.toFixed(6), lng: +pos.coords.longitude.toFixed(6) }),
      () => resolve(null), { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 });
  });
  const startShift = async () => {
    askNotificationPermission();
    const gps = await gpsOnce();
    if (!gps && !hasGeo(myLoc)) { playError(); showToast("ما لقيناش بلاصتك. سمح بالموقع ولا حددها فـ «بلاصتي».", "error", "📍"); return; }
    await writeLoc({ ...(gps || {}), onDuty: true, busy: !!activeOrderId, shiftId: myShift ? myShift.id : null, shiftStartedAt: Date.now() });
    playSuccess(); showToast("بديتي الشيفت · غادي توصلك الطلبيات", "success", "🟢");
  };
  const endShift = async () => { await writeLoc({ onDuty: false }); playTick(); showToast("سالا الشيفت", "success", "⚪"); };

  useEffect(() => {
    const ongoing = mine.find((o) => o.status !== "delivered" && o.status !== "cancelled");
    setActiveOrderId(ongoing ? ongoing.id : null);
  }, [mine]);


  const accept = async (order) => {
    await db.doc("orders/" + order.id).update({ assigned: true, driverPhone: session.phone, driverName: session.name, status: "accepted", acceptedAt: Date.now() });
    if (myLoc) await writeLoc({ busy: true });
    setActiveOrderId(order.id);
    playAccept();
    showToast("تم قبول الطلب", "success", "✓");
  };
  const advance = async () => {
    if (!activeOrder) return;
    const idx = stepIndex(activeOrder.status);
    const next = ORDER_STEPS[Math.min(idx + 1, ORDER_STEPS.length - 1)].key;
    await db.doc("orders/" + activeOrder.id).update({ status: next });
    if (next === "delivered" && myLoc) await writeLoc({ busy: false });
    if (next === "delivered") { playDelivered(); showToast("تم التوصيل 🎉", "success", "✓"); } else { playTick(); showToast("تم تحديث حالة الطلب", "success", "↻"); }
  };

  const todays = mine.filter((o) => o.status === "delivered");
  const earnings = todays.reduce((s, o) => s + driverPay(o), 0);

  return (
    <>
      <TopBar title={BRAND} sub={`سائق · ${SERVICE_CITY}`} onLogout={onLogout} />
      <div className="flex-1 overflow-y-auto flex flex-col" style={{ minHeight: 0 }}>
        {activeOrder ? (
          <DriverActive order={activeOrder} onAdvance={advance} />
        ) : (
          <>
            {tab === "deliveries" && (
              <>
                <ShiftCard shift={myShift} myLoc={myLoc} onStart={startShift} onEnd={endShift} now={now} />
                <DriverAvailable offers={visibleOffers} waiting={waitingNearer.length} onDuty={onDuty} onAccept={accept}
                  onSeen={() => setSeenIds(visibleIds)} unseen={unseen} />
              </>
            )}
            {tab === "map" && <DriverMapScreen myLoc={myLoc} restaurants={restaurants} places={places} onSetLocation={setLocation} />}
            {tab === "earnings" && <DriverEarnings count={todays.length} earnings={earnings} deliveries={todays} rating={avgRating(myProfile && myProfile.ratingSum, myProfile && myProfile.ratingCount)} />}
            {tab === "profile" && <ProfileScreen name={session.name} sub={"سائق · " + session.phone} />}
          </>
        )}
      </div>
      {!activeOrder && (
        <BottomNav
          items={[{ id: "deliveries", label: "الطلبات", emoji: "🏍️" }, { id: "map", label: "بلاصتي", emoji: "📍" }, { id: "earnings", label: "الأرباح", emoji: "💰" }, { id: "profile", label: "حسابي", emoji: "👤" }]}
          active={tab} onChange={setTab}
        />
      )}
    </>
  );
}

function DriverAvailable({ offers, waiting, onDuty, onAccept, onSeen, unseen }) {
  const [showTip, setShowTip] = useState(true);
  const orders = offers.map((x) => ({ ...x.order, _offer: x.offer }));
  return (
    <div className="pb-4">
      <div className="px-5 pt-5 pb-4">
        <h1 className="f-display" style={{ color: C.ink, fontSize: 20, fontWeight: 700 }}>طلبات متاحة</h1>
      </div>
      {showTip && (
        <div className="mx-5 mb-4 p-3 flex items-start gap-2" style={{ background: C.accentSoft, borderRadius: 12 }}>
          <span style={{ fontSize: 16 }}>🔔</span>
          <p className="f-body text-xs flex-1" style={{ color: C.ink }}>
            خلي هاد الصفحة محلولة (حتى فالخلفية) باش توصلك رنة واهتزاز أول ما يجي طلب جديد.
          </p>
          <button onClick={() => setShowTip(false)} className="f-body text-xs" style={{ color: C.inkFaint }}>✕</button>
        </div>
      )}
      <div className="px-5 flex flex-col gap-3">
        {unseen && (
          <button onClick={onSeen} className="btn-press w-full f-body text-sm" style={{ background: C.rust, color: "#fff", borderRadius: 12, height: 46, fontWeight: 700 }}>🔔 طلبية جديدة ليك · وقّف الرنة</button>
        )}
        {!onDuty && <Empty text="نتا خارج الخدمة. بدا الشيفت باش توصلك الطلبيات." />}
        {onDuty && waiting > 0 && <p className="f-body text-xs" style={{ color: C.inkFaint }}>{waiting} طلبية عند سائقين أقرب منك دابا. إلا ما قبلوهاش غادي توصلك.</p>}
        {onDuty && orders.length === 0 && <Empty text="ما كاين حتى طلب متاح دابا. غادي يبان هنا أول ما يوصل." />}
        {orders.map((o) => (
          <div key={o.id} className="card-tap p-4" style={{ background: C.panel, borderRadius: 16, border: `1px solid ${C.hairline}` }}>
            <div className="flex items-start justify-between">
              <div className="flex-1 min-w-0">
                <p className="f-body text-xs" style={{ color: C.inkMuted, fontWeight: 600 }}>{KIND_LABEL[orderKind(o)]}</p>
                <p className="f-body" style={{ color: C.ink, fontWeight: 700, fontSize: 16 }}>{o.restaurantName}</p>
                {orderKind(o) !== "courier" && o.deliveryAddress && <p className="f-body text-xs mt-0.5" style={{ color: C.inkFaint }}>📍 {o.deliveryAddress}</p>}
                {o._offer && o._offer.km != null && <p className="f-body text-xs mt-0.5" style={{ color: C.olive }}>🏍️ {orderKind(o) === "courier" ? "الاستلام" : "المطعم"} على بعد {fmtKm(o._offer.km)} منك{o._offer.rank === 0 ? " · نتا الأقرب" : ""}</p>}
              </div>
              <div className="flex flex-col items-end gap-1"><span className="status-badge-new f-body text-[10px] px-2 py-1" style={{ color: C.accent, background: C.accentSoft, borderRadius: 999, fontWeight: 700 }}>طلب جديد</span><p className="f-display text-base" style={{ color: C.accent, fontWeight: 700 }}><Money value={driverPay(o)} /></p></div>
            </div>
            <div className="mt-3 pt-3" style={{ borderTop: `1px solid ${C.hairline}` }}><OrderSummary order={o} /></div>
            <button onClick={() => onAccept(o)} className="btn-press w-full mt-3 f-body text-sm" style={{ background: C.accent, color: C.void, borderRadius: 10, height: 40, fontWeight: 700 }}>
              قبول الطلب
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

function DriverActive({ order, onAdvance }) {
  const idx = stepIndex(order.status);
  const isDone = idx >= ORDER_STEPS.length - 1;
  return (
    <div className="flex flex-col h-full">
      <div className="px-5 pt-5 pb-4"><h2 className="f-display" style={{ color: C.ink, fontSize: 18, fontWeight: 700 }}>توصيلة جارية</h2></div>
      <div className="px-5 flex-1">
        <div className="p-4 mb-5" style={{ background: C.panel, borderRadius: 14, border: `1px solid ${C.hairline}` }}>
          <div className="flex items-center justify-between">
            <p className="f-body text-sm" style={{ color: C.ink, fontWeight: 600 }}>{order.restaurantName}</p>
            <p className="f-display text-sm" style={{ color: C.accent, fontWeight: 700 }}><Money value={driverPay(order)} /></p>
          </div>
          <p className="f-body text-xs mt-1" style={{ color: C.inkMuted }}>{KIND_LABEL[orderKind(order)]} · الزبون: {order.customerName}</p>
          {orderKind(order) !== "courier" && order.deliveryAddress && <p className="f-body text-xs mt-1" style={{ color: C.inkFaint }}>📍 {order.deliveryAddress}</p>}
          <div className="mt-3 pt-3" style={{ borderTop: `1px solid ${C.hairline}` }}><OrderSummary order={order} contacts /></div>
          {orderKind(order) === "errand" && <p className="f-body text-xs mt-2 p-2" style={{ background: C.saffronSoft, borderRadius: 8, color: C.ink }}>خلص المشتريات وخلي الفاتورة. الزبون كيرجع لك ثمنها + <Money value={order.deliveryFee || order.total} /> ديال الخدمة.</p>}
          <div className="mt-2"><TelLink phone={order.customerPhone} label="الزبون" /></div>
        </div>
        <div className="flex flex-col">
          {ORDER_STEPS.map((s, i) => {
            const done = i <= idx; const isLast = i === ORDER_STEPS.length - 1;
            return (
              <div key={s.key} className="flex gap-3">
                <div className="flex flex-col items-center">
                  <div style={{ width: 18, height: 18, borderRadius: 999, background: done ? C.accent : "transparent", border: `2px solid ${done ? C.accent : C.hairline}` }} />
                  {!isLast && <div style={{ width: 2, flex: 1, minHeight: 26, background: i < idx ? C.accent : C.hairline }} />}
                </div>
                <div className="pb-6"><p className="f-body text-sm" style={{ color: done ? C.ink : C.inkFaint, fontWeight: done ? 600 : 400 }}>{s.label}</p></div>
              </div>
            );
          })}
        </div>
      </div>
      <div className="px-5 py-4">
        {!isDone ? (
          <button onClick={onAdvance} className="btn-press w-full f-body text-sm" style={{ background: C.accent, color: C.void, borderRadius: 14, height: 52, fontWeight: 700 }}>
            تأكيد: {ORDER_STEPS[idx].label}
          </button>
        ) : (
          <div className="success-surface text-center px-4 py-4 f-body text-sm" style={{ color: C.olive, borderRadius: 16, fontWeight: 700 }}><div className="success-checkmark mx-auto mb-2">✓</div>تم التسليم بنجاح</div>
        )}
      </div>
    </div>
  );
}

function DriverEarnings({ count, earnings, deliveries, rating }) {
  return (
    <div className="px-5 pt-5 pb-4">
      <h1 className="f-display" style={{ color: C.ink, fontSize: 20, fontWeight: 700, marginBottom: 16 }}>أرباحك</h1>
      <div className="grid grid-cols-3 gap-3 mb-6">
        <div className="p-4" style={{ background: C.panel, borderRadius: 14, border: `1px solid ${C.hairline}` }}>
          <p className="f-display text-xl" style={{ color: C.ink, fontWeight: 700 }}><Money value={earnings} /></p>
          <p className="f-body text-xs mt-1" style={{ color: C.inkMuted }}>إجمالي الأرباح</p>
        </div>
        <div className="p-4" style={{ background: C.panel, borderRadius: 14, border: `1px solid ${C.hairline}` }}>
          <p className="f-display text-xl" style={{ color: C.ink, fontWeight: 700 }}>{count}</p>
          <p className="f-body text-xs mt-1" style={{ color: C.inkMuted }}>توصيلات منجزة</p>
        </div>
        <div className="p-4" style={{ background: C.panel, borderRadius: 14, border: `1px solid ${C.hairline}` }}>
          <p className="f-display text-xl" style={{ color: C.ink, fontWeight: 700 }}>{rating ? `★ ${rating}` : "—"}</p>
          <p className="f-body text-xs mt-1" style={{ color: C.inkMuted }}>تقييمك</p>
        </div>
      </div>
      <SectionTitle>آخر التوصيلات</SectionTitle>
      {deliveries.length === 0 ? <Empty text="ماشي بعد داري حتى توصيلة." /> : (
        <div className="flex flex-col">
          {deliveries.map((d) => (
            <div key={d.id} className="flex items-center justify-between py-3" style={{ borderBottom: `1px solid ${C.hairline}` }}>
              <p className="f-body text-sm" style={{ color: C.ink, fontWeight: 600 }}>{d.restaurantName}</p>
              <span className="f-body text-sm" style={{ color: C.olive, fontWeight: 600 }}>+<Money value={driverPay(d)} /></span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------------------------------------------------------
   OWNER (desktop dashboard)
--------------------------------------------------------- */
function OwnerApp({ db, session, onLogout }) {
  const [page, setPage] = useState("overview");
  const { docs: restaurants } = useCollection(db, "restaurants", (c) => c.orderBy("name"), "all");
  const { docs: drivers } = useCollection(db, "users", (c) => c.where("role", "==", "driver"), "drivers");
  const { docs: orders } = useCollection(db, "orders", (c) => c.orderBy("createdAt", "desc").limit(50), "all-orders");
  const driverCodeDoc = useDoc(db, "settings/driverCode");
  const { docs: driverLocs } = useCollection(db, "driverLocations", null, "dlocs");
  const { docs: places } = useCollection(db, "places", null, "places");
  const shiftsDoc = useDoc(db, "settings/shifts");
  const shifts = shiftList(shiftsDoc);

  const items = [
    { id: "overview", label: "نظرة عامة" },
    { id: "orders", label: "الطلبات" },
    { id: "restaurants", label: "المطاعم" },
    { id: "drivers", label: "السائقين" },
    { id: "map", label: "الخريطة" },
    { id: "settings", label: "الإعدادات" },
  ];

  return (
    <div className="flex" style={{ minHeight: "100vh", background: C.void }}>
      <div className="flex flex-col shrink-0" style={{ width: 232, background: C.panel, borderLeft: `1px solid ${C.hairline}`, minHeight: "100vh" }}>
        <div className="px-6 pt-7 pb-6">
          <p className="f-display" style={{ color: C.ink, fontSize: 19, fontWeight: 700 }}>{BRAND}</p>
          <p className="f-body text-xs mt-0.5" style={{ color: C.inkFaint }}>لوحة التحكم · {SERVICE_CITY}</p>
        </div>
        <div className="flex flex-col gap-1 px-3">
          {items.map((it) => {
            const active = page === it.id;
            return (
              <button key={it.id} onClick={() => setPage(it.id)} className="flex items-center gap-3 px-3 py-2.5 f-body text-sm text-right"
                style={{ borderRadius: 10, background: active ? C.accentSoft : "transparent", color: active ? C.accent : C.inkMuted, fontWeight: active ? 600 : 400 }}>
                {it.label}
              </button>
            );
          })}
        </div>
        <div className="mt-auto px-3 pb-6">
          <div className="flex items-center gap-3 px-3 py-3" style={{ borderTop: `1px solid ${C.hairline}` }}>
            <div className="flex items-center justify-center f-display shrink-0" style={{ width: 34, height: 34, borderRadius: 999, background: C.accentSoft, color: C.accent, fontSize: 14, fontWeight: 700 }}>{session.name[0]}</div>
            <div className="flex-1 min-w-0"><p className="f-body text-sm truncate" style={{ color: C.ink, fontWeight: 600 }}>{session.name}</p></div>
            <button onClick={onLogout} className="f-body text-xs" style={{ color: C.rust }}>خروج</button>
          </div>
        </div>
      </div>
      <div className="f-body flex-1 px-10 py-8" style={{ maxWidth: 1040 }}>
        {page === "overview" && <OwnerOverview restaurants={restaurants} drivers={drivers} orders={orders} />}
        {page === "orders" && <OwnerOrders orders={orders} />}
        {page === "restaurants" && <OwnerRestaurants db={db} restaurants={restaurants} session={session} />}
        {page === "drivers" && <OwnerDrivers drivers={drivers} driverCodeDoc={driverCodeDoc} db={db} shifts={shifts} driverLocs={driverLocs} />}
        {page === "map" && <OwnerMap db={db} restaurants={restaurants} drivers={drivers} driverLocs={driverLocs} places={places} shifts={shifts} />}
        {page === "settings" && <OwnerSettings db={db} onLogout={onLogout} />}
      </div>
    </div>
  );
}

function OwnerOverview({ restaurants, drivers, orders }) {
  const today = new Date().toDateString();
  const todaysOrders = orders.filter((o) => new Date(o.createdAt).toDateString() === today);
  const revenue = todaysOrders.reduce((s, o) => s + Number(o.total || 0), 0);
  const stats = [
    { label: "طلبات اليوم", value: todaysOrders.length },
    { label: "إيرادات اليوم", value: <Money value={revenue} /> },
    { label: "مطاعم نشطة", value: restaurants.length },
    { label: "سائقين مسجلين", value: drivers.length },
  ];
  return (
    <div>
      <h1 className="f-display" style={{ color: C.ink, fontSize: 24, fontWeight: 700, marginBottom: 24 }}>نظرة عامة</h1>
      <div className="grid grid-cols-4 gap-4 mb-8">
        {stats.map((s) => (
          <div key={s.label} className="p-5" style={{ background: C.panel, borderRadius: 14, border: `1px solid ${C.hairline}` }}>
            <p className="f-display text-2xl" style={{ color: C.ink, fontWeight: 700 }}>{s.value}</p>
            <p className="f-body text-xs mt-1" style={{ color: C.inkMuted }}>{s.label}</p>
          </div>
        ))}
      </div>
      <div className="p-6" style={{ background: C.panel, borderRadius: 14, border: `1px solid ${C.hairline}` }}>
        <p className="f-body text-sm mb-3" style={{ color: C.ink, fontWeight: 600 }}>آخر الطلبات</p>
        {orders.length === 0 ? <Empty text="ما كاين حتى طلب دابا." /> : (
          <div className="flex flex-col gap-2">
            {orders.slice(0, 6).map((o) => (
              <div key={o.id} className="flex items-center justify-between py-2" style={{ borderBottom: `1px solid ${C.hairline}` }}>
                <span className="f-body text-sm" style={{ color: C.ink }}>{o.restaurantName} — {o.customerName}</span>
                <span className="f-body text-xs" style={{ color: C.inkMuted }}>{o.status}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function OwnerOrders({ orders }) {
  return (
    <div>
      <h1 className="f-display" style={{ color: C.ink, fontSize: 24, fontWeight: 700, marginBottom: 24 }}>الطلبات</h1>
      <div style={{ background: C.panel, borderRadius: 14, border: `1px solid ${C.hairline}`, overflow: "hidden" }}>
        <div className="grid grid-cols-7 px-5 py-3" style={{ borderBottom: `1px solid ${C.hairline}` }}>
          {["الطلب", "الزبون", "المصدر", "السائق", "الحالة", "المبلغ", "الوقت"].map((c) => (
            <span key={c} className="f-body text-xs" style={{ color: C.inkFaint }}>{c}</span>
          ))}
        </div>
        {orders.length === 0 ? <Empty text="لا توجد طلبات بعد." /> : orders.map((o) => (
          <div key={o.id} className="grid grid-cols-7 px-5 py-3 items-center anim-fade" style={{ borderBottom: `1px solid ${C.hairline}` }}>
            <span className="f-body text-sm" style={{ color: C.ink }}>{o.restaurantName}</span>
            <span className="f-body text-sm" style={{ color: C.inkMuted }}>{o.customerName}</span>
            <span>
              {o.source === "ussd" ? (
                <span className="f-body text-[10px] px-2 py-1" style={{ background: C.accentSoft, color: C.accent, borderRadius: 999, fontWeight: 700 }}>USSD</span>
              ) : (
                <span className="f-body text-[10px] px-2 py-1" style={{ background: C.panelRaised, color: C.inkFaint, borderRadius: 999 }}>ويب</span>
              )}
            </span>
            <span className="f-body text-sm" style={{ color: C.inkMuted }}>{o.driverName || "—"}</span>
            <span className="f-body text-xs" style={{ color: C.accent }}>{o.status}</span>
            <span className="f-body text-sm" style={{ color: C.ink }}><Money value={o.total} /></span>
            <span className="f-body text-xs" style={{ color: C.inkFaint }}>{new Date(o.createdAt).toLocaleTimeString("ar-MA")}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/* Owner: option groups for one dish, e.g. "الصوص" (single, required:
   حار / حلو) or "زيادات" (multi: فلفل +3، بصل +2). */
function ItemOptionsEditor({ item, onSave }) {
  const [groups, setGroups] = useState(item.options || []);
  const [gName, setGName] = useState(""); const [gType, setGType] = useState("single"); const [gReq, setGReq] = useState(true);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState({}); // groupId -> { n, p }
  const inp = { height: 34, borderRadius: 8, background: C.panel, color: C.ink, border: `1px solid ${C.hairline}`, padding: "0 10px", fontSize: 13 };
  const addGroup = () => {
    if (!gName.trim()) return;
    setGroups([...groups, { id: "g" + Date.now(), name: gName.trim(), type: gType, required: gReq, choices: [] }]);
    setGName("");
  };
  const addChoice = (g) => {
    const d = draft[g.id] || {}; if (!(d.n || "").trim()) return;
    setGroups(groups.map((x) => x.id === g.id ? { ...x, choices: [...(x.choices || []), { id: "c" + Date.now(), name: d.n.trim(), price: Number(d.p) || 0 }] } : x));
    setDraft({ ...draft, [g.id]: {} });
  };
  const dirty = JSON.stringify(groups) !== JSON.stringify(item.options || []);
  return (
    <div className="p-3 mt-2 mb-1" style={{ background: C.panelRaised, borderRadius: 12 }}>
      <p className="f-body text-xs mb-2" style={{ color: C.inkMuted }}>مثلا: «الصوص» (اختار واحد، ضروري: حار، حلو) ولا «زيادات» (اختار اللي بغيتي: فلفل +3، بصلة +2).</p>
      {groups.map((g) => (
        <div key={g.id} className="mb-3 p-2" style={{ background: C.panel, borderRadius: 10, border: `1px solid ${C.hairline}` }}>
          <div className="flex items-center justify-between">
            <span className="f-body text-sm" style={{ color: C.ink, fontWeight: 700 }}>{g.name} <span className="text-xs" style={{ color: C.inkMuted, fontWeight: 400 }}>· {g.type === "single" ? "اختار واحد" : "بزاف"} · {g.required ? "ضروري" : "اختياري"}</span></span>
            <button onClick={() => setGroups(groups.filter((x) => x.id !== g.id))} className="f-body text-xs" style={{ color: C.rust }}>حذف المجموعة</button>
          </div>
          <div className="flex flex-wrap gap-1.5 mt-2">
            {(g.choices || []).map((c) => (
              <span key={c.id} className="f-body text-xs px-2 py-1 flex items-center gap-1.5" style={{ background: C.panelRaised, borderRadius: 999, color: C.ink }}>
                {c.name}{Number(c.price) > 0 ? ` +${c.price}` : ""}
                <button onClick={() => setGroups(groups.map((x) => x.id === g.id ? { ...x, choices: x.choices.filter((y) => y.id !== c.id) } : x))} style={{ color: C.rust }}>✕</button>
              </span>
            ))}
          </div>
          <div className="flex gap-2 mt-2">
            <input value={(draft[g.id] || {}).n || ""} onChange={(e) => setDraft({ ...draft, [g.id]: { ...(draft[g.id] || {}), n: e.target.value } })} placeholder="خيار (مثلا: حار)" style={{ ...inp, flex: 1 }} />
            <input value={(draft[g.id] || {}).p || ""} onChange={(e) => setDraft({ ...draft, [g.id]: { ...(draft[g.id] || {}), p: e.target.value.replace(/[^0-9]/g, "") } })} placeholder="+ ثمن" inputMode="numeric" style={{ ...inp, width: 80 }} />
            <button onClick={() => addChoice(g)} className="f-body text-xs px-3" style={{ background: C.ink, color: "#fff", borderRadius: 8, height: 34 }}>زيد</button>
          </div>
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-2">
        <input value={gName} onChange={(e) => setGName(e.target.value)} placeholder="مجموعة جديدة (مثلا: الصوص)" style={{ ...inp, flex: 1, minWidth: 160 }} />
        <select value={gType} onChange={(e) => setGType(e.target.value)} style={inp}><option value="single">اختار واحد</option><option value="multi">اختار بزاف</option></select>
        <label className="f-body text-xs flex items-center gap-1" style={{ color: C.ink }}><input type="checkbox" checked={gReq} onChange={(e) => setGReq(e.target.checked)} /> ضروري</label>
        <button onClick={addGroup} className="f-body text-xs px-3" style={{ border: `1px solid ${C.hairline}`, color: C.ink, borderRadius: 8, height: 34, background: C.panel }}>+ مجموعة</button>
      </div>
      <button disabled={!dirty || saving} onClick={async () => { setSaving(true); await onSave(groups); setSaving(false); showToast("تحفظو الخيارات", "success", "✓"); }}
        className="f-body text-xs px-4 mt-3" style={{ background: C.accent, color: "#fff", borderRadius: 8, height: 34, fontWeight: 700, opacity: dirty ? 1 : 0.5 }}>{saving ? "..." : "حفظ الخيارات"}</button>
    </div>
  );
}

function PricingEditor({ db }) {
  const doc = useDoc(db, "settings/pricing");
  const cur = pricingOf(doc);
  const [v, setV] = useState(null);
  const val = v || cur;
  const set = (k, x) => setV({ ...val, [k]: x.replace(/[^0-9.]/g, "") });
  const inp = { height: 40, borderRadius: 10, background: C.panel, color: C.ink, border: `1px solid ${C.hairline}`, padding: "0 12px", width: 110, fontSize: 15 };
  return (
    <div className="p-5 mb-6" style={{ background: C.panel, borderRadius: 14, border: `1px solid ${C.hairline}` }}>
      <p className="f-body text-sm" style={{ color: C.ink, fontWeight: 700 }}>أثمنة المرسول والمشتريات</p>
      <p className="f-body text-xs mt-1 mb-3" style={{ color: C.inkMuted }}>المرسول = الثمن الأساسي + الثمن لكل كلم بين الاستلام والتسليم. السائق كياخد 80% من ثمن الخدمة فهاد الطلبيات، و15% من الطلبيات ديال المطاعم والمحلات.</p>
      <div className="flex flex-wrap items-end gap-4">
        <label className="f-body text-xs" style={{ color: C.inkMuted }}>المرسول: الثمن الأساسي<br /><input value={val.courierBase} onChange={(e) => set("courierBase", e.target.value)} inputMode="numeric" style={inp} /></label>
        <label className="f-body text-xs" style={{ color: C.inkMuted }}>المرسول: لكل كلم<br /><input value={val.courierPerKm} onChange={(e) => set("courierPerKm", e.target.value)} inputMode="decimal" style={inp} /></label>
        <label className="f-body text-xs" style={{ color: C.inkMuted }}>جيب لي من السوق<br /><input value={val.errandFee} onChange={(e) => set("errandFee", e.target.value)} inputMode="numeric" style={inp} /></label>
        <button disabled={!v} onClick={async () => { await db.doc("settings/pricing").set({ courierBase: Number(val.courierBase) || 0, courierPerKm: Number(val.courierPerKm) || 0, errandFee: Number(val.errandFee) || 0 }); setV(null); showToast("تحفظو الأثمنة", "success", "✓"); }}
          className="f-body text-sm px-4" style={{ background: C.accent, color: "#fff", borderRadius: 10, height: 40, fontWeight: 700, opacity: v ? 1 : 0.5 }}>حفظ</button>
      </div>
    </div>
  );
}

function RestaurantEditForm({ restaurant, db, onDone }) {
  const [name, setName] = useState(restaurant.name);
  const [cuisine, setCuisine] = useState(restaurant.cuisine || "");
  const [kind, setKind] = useState(restaurant.kind === "shop" ? "shop" : "food");
  const [fee, setFee] = useState(String(restaurant.fee || 0));
  const [minOrder, setMinOrder] = useState(String(restaurant.minOrder || 0));
  const [imageUrl, setImageUrl] = useState(restaurant.imageUrl || "");
  const [address, setAddress] = useState(restaurant.address || "");
  const [phone, setPhone] = useState(restaurant.phone || "");
  const [website, setWebsite] = useState(restaurant.website || "");
  const [saving, setSaving] = useState(false);
  const save = async () => {
    if (!name.trim()) return;
    setSaving(true);
    await db.doc("restaurants/" + restaurant.id).update({
      kind, name: name.trim(), cuisine: cuisine.trim(), fee: Number(fee) || 0, minOrder: Number(minOrder) || 0, imageUrl: imageUrl || null,
      address: address.trim(), phone: normalizePhone(phone), website: website.trim(),
    });
    setSaving(false);
    onDone();
  };
  return (
    <div className="p-4" style={{ background: C.panelRaised, borderTop: `1px solid ${C.hairline}` }}>
      <div className="grid grid-cols-5 gap-3">
        <ImagePicker label="صورة" value={imageUrl} onChange={setImageUrl} height={44} />
        <div className="flex items-center px-3" style={{ ...fieldStyle, height: 44 }}><input value={name} onChange={(e) => setName(e.target.value)} placeholder="اسم المطعم" className="f-body bg-transparent outline-none w-full text-xs" style={{ color: C.ink }} /></div>
        <div className="flex items-center px-3" style={{ ...fieldStyle, height: 44 }}><input value={cuisine} onChange={(e) => setCuisine(e.target.value)} placeholder="نوع المطبخ" className="f-body bg-transparent outline-none w-full text-xs" style={{ color: C.ink }} /></div>
        <div className="flex items-center px-3" style={{ ...fieldStyle, height: 44 }}><input value={fee} onChange={(e) => setFee(e.target.value)} placeholder="رسوم التوصيل" inputMode="numeric" className="f-body bg-transparent outline-none w-full text-xs" style={{ color: C.ink }} /></div>
        <div className="flex items-center px-3" style={{ ...fieldStyle, height: 44 }}><input value={minOrder} onChange={(e) => setMinOrder(e.target.value)} placeholder="أقل طلب" inputMode="numeric" className="f-body bg-transparent outline-none w-full text-xs" style={{ color: C.ink }} /></div>
      </div>
      <div className="grid grid-cols-3 gap-3 mt-3">
        <select value={kind} onChange={(e) => setKind(e.target.value)} className="f-body text-xs px-3" style={{ ...fieldStyle, height: 44, color: C.ink }}><option value="food">🍽️ مطعم</option><option value="shop">🛒 محل / سوق</option></select>
        <div className="flex items-center px-3" style={{ ...fieldStyle, height: 44 }}><input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="عنوان المطعم" className="f-body bg-transparent outline-none w-full text-xs" style={{ color: C.ink }} /></div>
        <div className="flex items-center px-3" style={{ ...fieldStyle, height: 44 }}><input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="رقم هاتف المطعم" inputMode="tel" className="f-body bg-transparent outline-none w-full text-xs" style={{ color: C.ink }} /></div>
        <div className="flex items-center px-3" style={{ ...fieldStyle, height: 44 }}><input value={website} onChange={(e) => setWebsite(e.target.value)} placeholder="الموقع الإلكتروني (اختياري)" className="f-body bg-transparent outline-none w-full text-xs" style={{ color: C.ink }} /></div>
      </div>
      <div className="flex gap-3 mt-3">
        <button onClick={save} disabled={saving} className="f-body text-xs px-4" style={{ background: C.accent, color: C.void, borderRadius: 8, height: 36, fontWeight: 700, opacity: saving ? 0.7 : 1 }}>{saving ? "..." : "حفظ التعديل"}</button>
        <button onClick={onDone} className="f-body text-xs px-4" style={{ border: `1px solid ${C.hairline}`, color: C.inkMuted, borderRadius: 8, height: 36 }}>إلغاء</button>
      </div>
    </div>
  );
}

function OwnerRestaurants({ db, restaurants, session }) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState(""); const [cuisine, setCuisine] = useState(""); const [fee, setFee] = useState(""); const [minOrder, setMinOrder] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [kind, setKind] = useState("food");
  const [address, setAddress] = useState(""); const [phone, setPhone] = useState(""); const [website, setWebsite] = useState("");
  const [expanded, setExpanded] = useState(null);
  const [optionsFor, setOptionsFor] = useState(null);
  const [itemDesc, setItemDesc] = useState("");
  const [editingId, setEditingId] = useState(null);
  const [itemName, setItemName] = useState(""); const [itemPrice, setItemPrice] = useState(""); const [itemImage, setItemImage] = useState("");

  const save = async () => {
    if (!name.trim()) return;
    await db.collection("restaurants").add({
      kind, name: name.trim(), cuisine: cuisine.trim(), fee: Number(fee) || 0, minOrder: Number(minOrder) || 0, imageUrl: imageUrl || null,
      address: address.trim(), phone: normalizePhone(phone), website: website.trim(),
      ratingSum: 0, ratingCount: 0, items: [], ownerPhone: session.phone, createdAt: Date.now(),
    });
    setName(""); setCuisine(""); setFee(""); setMinOrder(""); setImageUrl(""); setAddress(""); setPhone(""); setWebsite(""); setAdding(false);
  };
  const remove = async (id) => { await db.doc("restaurants/" + id).delete(); };
  const addItem = async (r) => {
    if (!itemName.trim()) return;
    const newItem = { id: "it_" + Date.now(), name: itemName.trim(), price: Number(itemPrice) || 0, desc: itemDesc.trim(), imageUrl: itemImage || null };
    await db.doc("restaurants/" + r.id).update({ items: [...(r.items || []), newItem] });
    setItemName(""); setItemPrice(""); setItemImage(""); setItemDesc("");
  };
  const saveOptions = async (r, itemId, options) => {
    await db.doc("restaurants/" + r.id).update({ items: (r.items || []).map((it) => (it.id === itemId ? { ...it, options } : it)) });
  };
  const removeItem = async (r, itemId) => {
    await db.doc("restaurants/" + r.id).update({ items: (r.items || []).filter((it) => it.id !== itemId) });
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <h1 className="f-display" style={{ color: C.ink, fontSize: 24, fontWeight: 700 }}>المطاعم</h1>
        {!adding && <button onClick={() => setAdding(true)} className="f-body text-sm px-4" style={{ background: C.accent, color: C.void, borderRadius: 10, height: 40, fontWeight: 700 }}>+ مطعم جديد</button>}
      </div>
      {adding && (
        <div className="p-5 mb-5" style={{ background: C.panelRaised, borderRadius: 14, border: `1px solid ${C.hairline}` }}>
          <div className="grid grid-cols-5 gap-3">
            <ImagePicker label="صورة المطعم" value={imageUrl} onChange={setImageUrl} />
            <div className="flex items-center px-4" style={fieldStyle}><input value={name} onChange={(e) => setName(e.target.value)} placeholder="اسم المطعم" className="input-polished f-body bg-transparent outline-none w-full text-sm" style={{ color: C.ink }} /></div>
            <div className="flex items-center px-4" style={fieldStyle}><input value={cuisine} onChange={(e) => setCuisine(e.target.value)} placeholder="نوع المطبخ" className="input-polished f-body bg-transparent outline-none w-full text-sm" style={{ color: C.ink }} /></div>
            <div className="flex items-center px-4" style={fieldStyle}><input value={fee} onChange={(e) => setFee(e.target.value)} placeholder="رسوم التوصيل" inputMode="numeric" className="input-polished f-body bg-transparent outline-none w-full text-sm" style={{ color: C.ink }} /></div>
            <div className="flex items-center px-4" style={fieldStyle}><input value={minOrder} onChange={(e) => setMinOrder(e.target.value)} placeholder="أقل طلب" inputMode="numeric" className="input-polished f-body bg-transparent outline-none w-full text-sm" style={{ color: C.ink }} /></div>
          </div>
          <div className="grid grid-cols-4 gap-3 mt-3">
            <select value={kind} onChange={(e) => setKind(e.target.value)} className="f-body text-sm px-3" style={{ ...fieldStyle, color: C.ink }}><option value="food">🍽️ مطعم</option><option value="shop">🛒 محل / سوق (خضرة، بقالة، حليب...)</option></select>
            <div className="flex items-center px-4" style={fieldStyle}><input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="عنوان المطعم" className="input-polished f-body bg-transparent outline-none w-full text-sm" style={{ color: C.ink }} /></div>
            <div className="flex items-center px-4" style={fieldStyle}><input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="رقم هاتف المطعم" inputMode="tel" className="input-polished f-body bg-transparent outline-none w-full text-sm" style={{ color: C.ink }} /></div>
            <div className="flex items-center px-4" style={fieldStyle}><input value={website} onChange={(e) => setWebsite(e.target.value)} placeholder="الموقع الإلكتروني (اختياري)" className="input-polished f-body bg-transparent outline-none w-full text-sm" style={{ color: C.ink }} /></div>
          </div>
          <div className="flex gap-3 mt-4">
            <button onClick={save} className="f-body text-sm px-5" style={{ background: C.accent, color: C.void, borderRadius: 10, height: 40, fontWeight: 700 }}>حفظ</button>
            <button onClick={() => setAdding(false)} className="f-body text-sm px-5" style={{ border: `1px solid ${C.hairline}`, color: C.inkMuted, borderRadius: 10, height: 40 }}>إلغاء</button>
          </div>
        </div>
      )}
      {restaurants.length === 0 ? <Empty text="ما زدتيش حتى مطعم بعد." /> : (
        <div className="flex flex-col gap-3">
          {restaurants.map((r) => {
            const avg = avgRating(r.ratingSum, r.ratingCount);
            return (
            <div key={r.id} style={{ background: C.panel, borderRadius: 14, border: `1px solid ${C.hairline}` }}>
              <div className="flex items-center justify-between p-4">
                <div className="flex items-center gap-3 cursor-pointer" onClick={() => setExpanded(expanded === r.id ? null : r.id)}>
                  {r.imageUrl ? (
                    <img src={r.imageUrl} alt={r.name} style={{ width: 40, height: 40, borderRadius: 10, objectFit: "cover" }} />
                  ) : (
                    <div className="flex items-center justify-center f-display" style={{ width: 40, height: 40, borderRadius: 10, background: C.accentSoft, color: C.accent, fontWeight: 700 }}>{r.name[0]}</div>
                  )}
                  <div>
                    <p className="f-body text-sm" style={{ color: C.ink, fontWeight: 600 }}>{r.name} {avg && <span style={{ color: C.accent }}>· ★ {avg}</span>}</p>
                    <p className="f-body text-xs" style={{ color: C.inkMuted }}>{r.cuisine || "—"} · {(r.items || []).length} أطباق{r.minOrder ? ` · أقل طلب ${r.minOrder}` : ""}{r.phone ? ` · ${r.phone}` : ""}</p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <button onClick={() => { setEditingId(editingId === r.id ? null : r.id); setExpanded(null); }} className="f-body text-xs" style={{ color: C.accent }}>تعديل</button>
                  <button onClick={() => remove(r.id)} className="f-body text-xs" style={{ color: C.rust }}>حذف</button>
                </div>
              </div>
              {editingId === r.id && <RestaurantEditForm restaurant={r} db={db} onDone={() => setEditingId(null)} />}
              {expanded === r.id && (
                <div className="px-4 pb-4">
                  {(r.items || []).map((it) => (
                    <div key={it.id} style={{ borderTop: `1px solid ${C.hairline}` }}>
                    <div className="flex items-center gap-3 py-2">
                      {it.imageUrl ? (
                        <img src={it.imageUrl} alt={it.name} style={{ width: 32, height: 32, borderRadius: 8, objectFit: "cover" }} />
                      ) : (
                        <div style={{ width: 32, height: 32, borderRadius: 8, background: C.panelRaised }} />
                      )}
                      <span className="f-body text-sm flex-1" style={{ color: C.ink }}>{it.name}{it.desc ? <span className="text-xs" style={{ color: C.inkFaint }}> · {it.desc}</span> : null}</span>
                      <span className="f-body text-sm" style={{ color: C.inkMuted }}><Money value={it.price} /></span>
                      <button onClick={() => setOptionsFor(optionsFor === it.id ? null : it.id)} className="f-body text-xs" style={{ color: C.zellige, fontWeight: 600 }}>خيارات{(it.options || []).length ? ` (${it.options.length})` : ""}</button>
                      <button onClick={() => removeItem(r, it.id)} className="f-body text-xs" style={{ color: C.rust }}>حذف</button>
                    </div>
                    {optionsFor === it.id && <ItemOptionsEditor key={it.id} item={it} onSave={(opts) => saveOptions(r, it.id, opts)} />}
                    </div>
                  ))}
                  <div className="flex items-end gap-2 mt-3">
                    <div style={{ width: 56 }}><ImagePicker label="صورة" value={itemImage} onChange={setItemImage} height={38} /></div>
                    <div className="flex items-center px-3 flex-1" style={{ ...fieldStyle, height: 38 }}><input value={itemName} onChange={(e) => setItemName(e.target.value)} placeholder={r.kind === "shop" ? "اسم السلعة" : "اسم الطبق"} className="f-body bg-transparent outline-none w-full text-xs" style={{ color: C.ink }} /></div>
                    <div className="flex items-center px-3" style={{ ...fieldStyle, height: 38, width: 170 }}><input value={itemDesc} onChange={(e) => setItemDesc(e.target.value)} placeholder={r.kind === "shop" ? "الوحدة (كيلو، لتر...)" : "الوصف (اختياري)"} className="f-body bg-transparent outline-none w-full text-xs" style={{ color: C.ink }} /></div>
                    <div className="flex items-center px-3" style={{ ...fieldStyle, height: 38, width: 100 }}><input value={itemPrice} onChange={(e) => setItemPrice(e.target.value)} placeholder="الثمن" inputMode="numeric" className="f-body bg-transparent outline-none w-full text-xs" style={{ color: C.ink }} /></div>
                    <button onClick={() => addItem(r)} className="f-body text-xs px-3" style={{ background: C.accent, color: C.void, borderRadius: 8, height: 38 }}>زيادة</button>
                  </div>
                </div>
              )}
            </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function OwnerSettings({ db, onLogout }) {
  const [confirmText, setConfirmText] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [done, setDone] = useState(false);
  const canDelete = confirmText.trim() === "حذف";

  const wipeAll = async () => {
    setBusy(true);
    try {
      const collections = ["restaurants", "orders", "driverLocations", "places"];
      for (const col of collections) {
        setProgress(`كنحذف ${col === "restaurants" ? "المطاعم" : col === "orders" ? "الطلبات" : "البلايص"}...`);
        const snap = await db.collection(col).get();
        for (const d of snap.docs) {
          await db.doc(col + "/" + d.id).delete();
        }
      }
      setProgress("كنحذف الإعدادات...");
      await db.doc("settings/driverCode").delete();
      await db.doc("settings/shifts").delete();
      // The owner's own profile goes last: deleting it ends their rights.
      setProgress("كنحذف الحسابات...");
      const users = (await db.collection("users").get()).docs;
      users.sort((a, b) => (a.data().role === "owner") - (b.data().role === "owner"));
      for (const d of users) await db.doc("users/" + d.id).delete();
      setDone(true);
      setProgress("");
      setTimeout(() => { onLogout(); }, 1200);
    } catch (e) {
      setProgress("وقع مشكل أثناء الحذف. عاود المحاولة.");
    }
    setBusy(false);
  };

  return (
    <div>
      <h1 className="f-display" style={{ color: C.ink, fontSize: 24, fontWeight: 700, marginBottom: 24 }}>الإعدادات</h1>
      <PricingEditor db={db} />
      <div className="p-6" style={{ background: C.rustSoft, borderRadius: 14, border: `1px solid ${C.rust}` }}>
        <p className="f-body text-sm" style={{ color: C.ink, fontWeight: 700 }}>منطقة الخطر</p>
        <p className="f-body text-sm mt-2" style={{ color: C.inkMuted, maxWidth: 480 }}>
          هاد الزر كيحذف نهائيا كل شيء من القاعدة: كل المطاعم، كل الطلبات، وكل الحسابات (زبناء، سائقين، وحسابك أنت كمالك). ما كاين حتى طريقة ترجع بيها البيانات بعد الحذف.
        </p>
        {!done ? (
          <div className="mt-4 flex flex-col gap-3" style={{ maxWidth: 380 }}>
            <div className="flex items-center px-4" style={{ background: C.panel, border: `1px solid ${C.hairline}`, borderRadius: 12, height: 44 }}>
              <input
                value={confirmText}
                onChange={(e) => setConfirmText(e.target.value)}
                placeholder='اكتب "حذف" باش تأكد'
                className="input-polished f-body bg-transparent outline-none w-full text-sm"
                style={{ color: C.ink }}
              />
            </div>
            <button
              onClick={wipeAll}
              disabled={!canDelete || busy}
              className="f-body text-sm px-5"
              style={{ background: C.rust, color: "#fff", borderRadius: 10, height: 42, fontWeight: 700, opacity: canDelete && !busy ? 1 : 0.5 }}
            >
              {busy ? (progress || "...") : "احذف كل البيانات نهائيا"}
            </button>
          </div>
        ) : (
          <p className="f-body text-sm mt-4" style={{ color: C.olive, fontWeight: 700 }}>تم حذف كل البيانات. غادي تخرج دابا...</p>
        )}
      </div>
    </div>
  );
}


function ShiftEditor({ db, shifts }) {
  const [list, setList] = useState(shifts);
  const [saved, setSaved] = useState(false);
  useEffect(() => { setList(shifts); }, [JSON.stringify(shifts)]);
  const upd = (i, k, v) => { setSaved(false); setList(list.map((s, j) => (j === i ? { ...s, [k]: v } : s))); };
  const save = async () => { await db.doc("settings/shifts").set({ list: list.filter((s) => s.name.trim()) }); setSaved(true); showToast("تحفظو الشيفتات", "success", "✓"); };
  const inp = { height: 36, borderRadius: 8, background: C.panel, color: C.ink, border: `1px solid ${C.hairline}` };
  return (
    <div className="p-5 mb-6" style={{ background: C.panelRaised, borderRadius: 14, border: `1px solid ${C.hairline}` }}>
      <p className="f-body text-sm mb-1" style={{ color: C.ink, fontWeight: 600 }}>الشيفتات</p>
      <p className="f-body text-xs mb-3" style={{ color: C.inkMuted }}>السائق ما كيوصلوه طلبيات غير فوقت الشيفت ديالو، ومن بعد ما يبدا الخدمة.</p>
      <div className="flex flex-col gap-2">
        {list.map((s, i) => (
          <div key={s.id} className="flex items-center gap-2">
            <input value={s.name} onChange={(e) => upd(i, "name", e.target.value)} className="f-body text-xs px-3 outline-none" style={{ ...inp, width: 140 }} />
            <span className="f-body text-xs" style={{ color: C.inkFaint }}>من</span>
            <input type="time" value={s.start} onChange={(e) => upd(i, "start", e.target.value)} className="f-body text-xs px-2 outline-none" style={inp} />
            <span className="f-body text-xs" style={{ color: C.inkFaint }}>حتى</span>
            <input type="time" value={s.end} onChange={(e) => upd(i, "end", e.target.value)} className="f-body text-xs px-2 outline-none" style={inp} />
            <button onClick={() => { setSaved(false); setList(list.filter((_, j) => j !== i)); }} className="f-body text-xs" style={{ color: C.rust }}>حذف</button>
          </div>
        ))}
      </div>
      <div className="flex gap-2 mt-3">
        <button onClick={() => { setSaved(false); setList([...list, { id: "s" + Date.now(), name: "شيفت جديد", start: "12:00", end: "20:00" }]); }} className="f-body text-xs px-3" style={{ border: `1px solid ${C.hairline}`, color: C.ink, borderRadius: 8, height: 34 }}>+ شيفت</button>
        <button onClick={save} className="f-body text-xs px-4" style={{ background: C.accent, color: C.void, borderRadius: 8, height: 34, fontWeight: 700 }}>{saved ? "تحفظ ✓" : "حفظ الشيفتات"}</button>
      </div>
    </div>
  );
}

function OwnerDrivers({ drivers, driverCodeDoc, db, shifts = DEFAULT_SHIFTS, driverLocs = [] }) {
  const [copied, setCopied] = useState(false);
  const code = driverCodeDoc ? driverCodeDoc.code : "...";
  const regenerate = async () => {
    const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
    await db.doc("settings/driverCode").set({ code: "MRS-" + rand });
    setCopied(false);
  };
  const copy = async () => { try { await navigator.clipboard.writeText(code); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch (e) {} };

  return (
    <div>
      <h1 className="f-display" style={{ color: C.ink, fontSize: 24, fontWeight: 700, marginBottom: 24 }}>السائقين</h1>
      <div className="flex items-center justify-between p-5 mb-6" style={{ background: C.accentSoft, borderRadius: 14, border: `1px solid ${C.hairline}` }}>
        <div>
          <p className="f-body text-sm" style={{ color: C.ink, fontWeight: 600 }}>رمز دخول السائقين الجدد</p>
          <p className="f-display text-lg mt-0.5" style={{ color: C.accent, fontWeight: 700, letterSpacing: 1 }}>{code}</p>
          <p className="f-body text-xs mt-1" style={{ color: C.inkMuted, maxWidth: 380 }}>عطي هاد الرمز لأي سائق باغي يسجّل. هاد الرمز محفوظ فالقاعدة الحقيقية وكيتبدل عند كل السائقين حالا.</p>
        </div>
        <div className="flex flex-col gap-2">
          <button onClick={copy} className="f-body text-xs px-3 py-2" style={{ border: `1px solid ${C.hairline}`, borderRadius: 8, color: C.ink }}>{copied ? "تم النسخ" : "نسخ"}</button>
          <button onClick={regenerate} className="f-body text-xs px-3 py-2" style={{ border: `1px solid ${C.hairline}`, borderRadius: 8, color: C.inkMuted }}>توليد رمز جديد</button>
        </div>
      </div>
      <ShiftEditor db={db} shifts={shifts} />
      {drivers.length === 0 ? <Empty text="ما زالش تسجل حتى سائق." /> : (
        <div className="flex flex-col gap-3">
          {drivers.map((d) => (
            <div key={d.id} className="flex items-center justify-between p-4" style={{ background: C.panel, borderRadius: 14, border: `1px solid ${C.hairline}` }}>
              <div className="flex items-center gap-3">
                <div className="flex items-center justify-center f-display" style={{ width: 40, height: 40, borderRadius: 999, background: C.oliveSoft, color: C.olive, fontWeight: 700 }}>{d.name[0]}</div>
                <div>
                  <p className="f-body text-sm" style={{ color: C.ink, fontWeight: 600 }}>{d.name}</p>
                  <p className="f-body text-xs" style={{ color: C.inkMuted }}>{d.phone}</p>
                </div>
              </div>
              <div className="flex items-center gap-3">
                {(() => { const l = driverLocs.find((x) => x.id === d.id); const on = l && l.onDuty && inShiftNow(shifts.find((s) => s.id === d.shiftId)); return (
                  <span className="f-body text-xs" style={{ color: on ? C.olive : C.inkFaint }}>{on ? (l.busy ? "🔴 فتوصيلة" : "🟢 فالخدمة") : "⚪ خارج الخدمة"}</span>
                ); })()}
                <select value={d.shiftId || ""} onChange={(e) => db.doc("users/" + d.id).update({ shiftId: e.target.value || null })}
                  className="f-body text-xs px-2" style={{ height: 34, borderRadius: 8, background: C.panelRaised, color: C.ink, border: `1px solid ${C.hairline}` }}>
                  <option value="">بلا شيفت (أي وقت)</option>
                  {shifts.map((s) => <option key={s.id} value={s.id}>{s.name} {s.start}–{s.end}</option>)}
                </select>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------------------------------------------------------
   Root
--------------------------------------------------------- */
function PhoneFrame({ children }) {
  return (
    <div className="phone-stage page-backdrop">
      <div className="phone-shell f-body flex flex-col overflow-hidden app-shell" dir="rtl">
        {children}
      </div>
    </div>
  );
}

function useOnlineStatus() {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const goOnline = () => setOnline(true);
    const goOffline = () => setOnline(false);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => { window.removeEventListener("online", goOnline); window.removeEventListener("offline", goOffline); };
  }, []);
  return online;
}

function OfflineBanner() {
  return (
    <div
      style={{
        position: "fixed", top: "calc(12px + env(safe-area-inset-top, 0px))", insetInlineStart: 12, insetInlineEnd: 12,
        zIndex: 9999, display: "flex", justifyContent: "center", pointerEvents: "none",
      }}
    >
      <div
        className="f-body anim-fade-slide surface-card"
        dir="rtl"
        style={{
          pointerEvents: "auto", display: "flex", alignItems: "center", gap: 10,
          maxWidth: 420, width: "100%", borderRadius: 16, padding: "12px 16px",
          border: `1px solid ${C.rust}`, boxShadow: "0 12px 28px rgba(0,0,0,0.35)",
        }}
      >
        <span className="soft-glow" style={{ fontSize: 18, flexShrink: 0 }}>📡</span>
        <span className="f-body text-xs" style={{ color: C.ink, lineHeight: 1.6 }}>
          <strong style={{ color: C.rust }}>ماكاينش اتصال بالأنترنت.</strong> الطلبات والتحديثات ما غاديش تتسجل حتى يرجع الاتصال.
        </span>
      </div>
    </div>
  );
}

function UssdSimulator({ db }) {
  const [phone, setPhone] = useState("");
  const [dialed, setDialed] = useState(false);
  const [sessionId, setSessionId] = useState(null);
  const [text, setText] = useState("");
  const [screen, setScreen] = useState(null); // { type, message }
  const [inputValue, setInputValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState([]); // raw request/response trace, for transparency

  const dial = async () => {
    const p = normalizePhone(phone);
    if (!p) return;
    const sid = "sim_" + Math.random().toString(36).slice(2, 10);
    setSessionId(sid);
    setDialed(true);
    setText("");
    setBusy(true);
    const res = await handleUssdRequest({ sessionId: sid, phoneNumber: p, text: "", db });
    setLog([{ dir: "in", text: USSD_PROVIDER_CONFIG.shortCode }, { dir: "out", text: res.message }]);
    setScreen(res);
    setBusy(false);
  };

  const send = async () => {
    if (!inputValue.trim() || !screen || screen.type !== "CON") return;
    const newText = text ? text + "*" + inputValue.trim() : inputValue.trim();
    setBusy(true);
    const res = await handleUssdRequest({ sessionId, phoneNumber: phone, text: newText, db });
    setLog((l) => [...l, { dir: "in", text: inputValue.trim() }, { dir: "out", text: res.message }]);
    setText(newText);
    setScreen(res);
    setInputValue("");
    setBusy(false);
    if (res.type === "END") playSuccess();
  };

  const reset = () => {
    setDialed(false); setSessionId(null); setText(""); setScreen(null); setInputValue(""); setLog([]);
  };

  const messageLines = screen?.message ? String(screen.message).split("\n") : [];
  const isEnd = screen?.type === "END";

  return (
    <div className="w-full min-h-screen flex items-center justify-center px-4 py-8" style={{ background: `radial-gradient(circle at 50% 0%, #182844 0%, ${C.void} 62%)` }} dir="rtl">
      <div className="f-body" style={{ width: 430, maxWidth: "100%" }}>
        {/* USSD header */}
        <div className="text-center mb-5 anim-fade">
          <div className="inline-flex items-center justify-center mb-3" style={{ width: 54, height: 54, borderRadius: 18, background: `linear-gradient(145deg, ${C.accent}, #3166C7)`, color: "#fff", boxShadow: `0 14px 30px ${C.accentSoft}` }}>
            <span style={{ fontSize: 25, fontWeight: 800 }}>*6</span>
          </div>
          <h1 className="f-display" style={{ color: C.ink, fontSize: 22, fontWeight: 800 }}>مرسول USSD</h1>
          <p className="f-body text-xs mt-1.5" style={{ color: C.inkMuted }}>تجربة طلب مرسول بدون إنترنت</p>
        </div>

        {/* Phone-style USSD device */}
        <div className="anim-scale-in" style={{ background: "linear-gradient(145deg, #101827, #080D16)", borderRadius: 30, border: `1px solid ${C.hairline}`, padding: 10, boxShadow: "0 28px 70px rgba(0,0,0,.48)" }}>
          <div style={{ background: "#03070B", borderRadius: 23, padding: "9px 9px 14px", border: "1px solid rgba(255,255,255,.06)" }}>
            {/* Status bar */}
            <div className="flex items-center justify-between px-3 mb-2" style={{ height: 24, color: "#A9B8CC", fontSize: 10 }}>
              <span>{dialed ? "مرسول" : "USSD"}</span>
              <span className="flex items-center gap-2">
                <span style={{ color: dialed ? C.olive : C.inkFaint }}>●</span>
                <span>▮▮▮</span>
                <span>▰</span>
              </span>
            </div>

            {/* Actual USSD screen */}
            <div className="relative overflow-hidden" style={{ background: "linear-gradient(180deg, #07131B, #041016)", borderRadius: 17, minHeight: 300, padding: 18, border: "1px solid rgba(103,229,157,.12)", boxShadow: "inset 0 0 35px rgba(64,194,129,.05)" }}>
              <div style={{ position: "absolute", inset: 0, pointerEvents: "none", background: "repeating-linear-gradient(0deg, rgba(255,255,255,.012) 0px, rgba(255,255,255,.012) 1px, transparent 1px, transparent 4px)" }} />
              <div className="relative" style={{ color: "#B8FFD2", fontFamily: "monospace", fontSize: 14, lineHeight: 1.85, textAlign: "right", whiteSpace: "pre-wrap", minHeight: 260 }}>
                {!dialed ? (
                  <div className="flex flex-col items-center justify-center text-center" style={{ minHeight: 260 }}>
                    <div style={{ color: "#73E6A0", fontSize: 32, marginBottom: 10 }}>⌁</div>
                    <div style={{ color: "#D5FFE3", fontWeight: 700, fontSize: 16 }}>مرسول</div>
                    <div style={{ color: "#7EA58E", fontSize: 12, marginTop: 5 }}>أدخل رقم الهاتف للبدء</div>
                  </div>
                ) : busy ? (
                  <div className="flex items-center justify-center" style={{ minHeight: 260, color: "#73E6A0" }}>
                    <span className="anim-pulse">جاري الاتصال بـ MORSOUL...</span>
                  </div>
                ) : (
                  <div className="anim-fade">
                    <div className="flex items-center justify-between mb-4" style={{ borderBottom: "1px solid rgba(115,230,160,.14)", paddingBottom: 8 }}>
                      <span style={{ color: "#6F9A82", fontSize: 10 }}>{isEnd ? "END" : "CON"}</span>
                      <span style={{ color: "#D5FFE3", fontWeight: 700 }}>MORSOUL</span>
                    </div>
                    {messageLines.map((line, i) => (
                      <div key={i} style={{ color: i === 0 ? "#E3FFEC" : "#A8D9B8", fontWeight: i === 0 ? 700 : 400 }}>{line || " "}</div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* USSD network / session strip — visual only */}
            <div className="flex items-center justify-between mt-3 px-3" style={{ height: 34, background: "rgba(255,255,255,.035)", border: "1px solid rgba(255,255,255,.06)", borderRadius: 11 }}>
              <div className="flex items-center gap-2">
                <span className={dialed && busy ? "anim-pulse" : ""} style={{ width: 7, height: 7, borderRadius: 99, background: dialed ? C.olive : C.inkFaint, boxShadow: dialed ? `0 0 10px ${C.olive}` : "none" }} />
                <span style={{ color: dialed ? "#A8D9B8" : "#718096", fontSize: 10, fontWeight: 700 }}>{dialed ? (busy ? "جاري الاتصال" : "الجلسة نشطة") : "في انتظار الاتصال"}</span>
              </div>
              <div className="flex items-center gap-1" style={{ color: dialed ? "#A8D9B8" : "#718096", fontSize: 10 }}>
                <span>الشبكة</span><span style={{ letterSpacing: 1 }}>▮▮▮▮</span>
              </div>
            </div>

            {/* Phone controls */}
            {!dialed ? (
              <div className="mt-3 anim-slide-up">
                <div className="flex gap-2">
                  <div className="flex items-center px-3 flex-1" style={{ ...fieldStyle, height: 46, background: C.panel, borderRadius: 13 }}>
                    <span className="ml-2" style={{ color: C.inkFaint }}>📱</span>
                    <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="06XXXXXXXX" inputMode="tel"
                      className="input-polished f-body bg-transparent outline-none w-full text-sm" style={{ color: C.ink }} />
                  </div>
                  <button onClick={dial} disabled={!phone.trim()} aria-label="بدء جلسة USSD" className="btn-press f-body text-sm px-4"
                    style={{ background: C.olive, color: C.void, borderRadius: 13, height: 46, fontWeight: 800, opacity: phone.trim() ? 1 : 0.45 }}>
                    اتصال
                  </button>
                </div>
                <div className="text-center mt-3" style={{ color: C.inkFaint, fontSize: 10 }}>محاكاة محلية لواجهة USSD</div>
              </div>
            ) : screen && screen.type === "CON" ? (
              <div className="mt-3 anim-slide-up">
                {/* Simple-phone USSD keypad */}
                <div style={{ background: "#080D13", border: "1px solid rgba(255,255,255,.07)", borderRadius: 16, padding: 10 }}>
                  <div style={{ background: "#111923", border: "1px solid rgba(255,255,255,.06)", borderRadius: 9, height: 38, display: "flex", alignItems: "center", justifyContent: "center", marginBottom: 9, fontFamily: "monospace", color: "#D9FFE5", fontSize: 16, letterSpacing: 2 }}>
                    {inputValue || <span style={{ color: "#53616F", fontSize: 11, letterSpacing: 0 }}>اختَر رقمًا من لوحة الهاتف</span>}
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 7, direction: "ltr" }}>
                    {["1","2","3","4","5","6","7","8","9","*","0","#"].map((key) => (
                      <button key={key} onClick={() => { if (!busy) { setInputValue(v => v + key); playTick(); } }} disabled={busy} className="btn-press"
                        style={{ height: 39, borderRadius: 9, border: "1px solid #273341", background: "linear-gradient(180deg,#18212B,#111821)", color: "#E7F0F5", fontFamily: "monospace", fontSize: 15, fontWeight: 700, opacity: busy ? .55 : 1 }}>
                        {key}
                      </button>
                    ))}
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 7, marginTop: 7, direction: "ltr" }}>
                    <button onClick={() => setInputValue(v => v.slice(0,-1))} disabled={busy || !inputValue} className="btn-press" style={{ height: 35, borderRadius: 8, border: "1px solid #273341", background: "#121A23", color: "#AAB7C2", fontSize: 11, fontWeight: 700 }}>⌫ حذف</button>
                    <button onClick={() => { setInputValue(""); playTick(); }} disabled={busy || !inputValue} className="btn-press" style={{ height: 35, borderRadius: 8, border: "1px solid #273341", background: "#121A23", color: "#AAB7C2", fontSize: 11, fontWeight: 700 }}>مسح</button>
                    <button onClick={send} disabled={busy || !inputValue.trim()} className="btn-press" style={{ height: 35, borderRadius: 8, border: "1px solid rgba(63,184,139,.35)", background: C.olive, color: C.void, fontSize: 11, fontWeight: 900, opacity: (busy || !inputValue.trim()) ? .45 : 1 }}>إرسال</button>
                  </div>
                </div>
                <div className="text-center mt-2" style={{ color: C.inkFaint, fontSize: 9 }}>استعمل لوحة الأرقام كما في هاتف بسيط</div>
              </div>
            ) : (
              <button onClick={reset} className="btn-press w-full f-body text-sm mt-3" style={{ background: C.rust, color: "#fff", borderRadius: 13, height: 46, fontWeight: 800 }}>
                جلسة جديدة
              </button>
            )}
          </div>
        </div>

        {/* Session state */}
        <div className="mt-4 flex items-center justify-between px-4 py-3 anim-fade" style={{ background: C.panel, border: `1px solid ${C.hairline}`, borderRadius: 15 }}>
          <div className="flex items-center gap-2">
            <span style={{ color: dialed ? C.olive : C.inkFaint, fontSize: 12 }}>●</span>
            <span className="f-body" style={{ color: C.inkMuted, fontSize: 11 }}>{dialed ? (isEnd ? "انتهت جلسة USSD" : "جلسة USSD مفتوحة") : "لم تبدأ الجلسة بعد"}</span>
          </div>
          <span className="f-body" style={{ color: dialed ? C.accent : C.inkFaint, fontSize: 10, fontWeight: 800 }}>{dialed ? (isEnd ? "END" : "CON") : "IDLE"}</span>
        </div>

        {/* Session trace */}
        {log.length > 0 && (
          <div className="mt-4 p-4 anim-fade" style={{ background: C.panel, borderRadius: 17, border: `1px solid ${C.hairline}`, maxHeight: 190, overflowY: "auto", boxShadow: "0 12px 30px rgba(0,0,0,.18)" }}>
            <div className="flex items-center justify-between mb-3">
              <p className="f-body text-xs" style={{ color: C.ink, fontWeight: 700 }}>سجل جلسة USSD</p>
              <span style={{ color: C.olive, fontSize: 10, fontWeight: 700 }}>LIVE SIMULATION</span>
            </div>
            {log.map((l, i) => (
              <div key={i} className="flex items-start gap-2 mb-2" style={{ fontSize: 10 }}>
                <span style={{ color: l.dir === "in" ? C.accent : C.olive, fontWeight: 800, minWidth: 28 }}>{l.dir === "in" ? "→" : "←"}</span>
                <span style={{ color: C.inkMuted, lineHeight: 1.55 }}>{l.text.replace(/\n/g, " / ")}</span>
              </div>
            ))}
          </div>
        )}

        <div className="text-center mt-5">
          <div className="inline-flex items-center gap-2 px-3 py-1.5" style={{ background: C.rustSoft, borderRadius: 999 }}>
            <span style={{ color: C.rust, fontSize: 10 }}>●</span>
            <span className="f-body" style={{ color: C.rust, fontSize: 10 }}>محاكي فقط — غير متصل بمشغل اتصالات حقيقي</span>
          </div>
          <p className="f-body text-xs mt-3" style={{ color: C.inkFaint }}>
            <a href="#customer" style={{ color: C.inkFaint, textDecoration: "underline" }}>رجوع لتطبيق الزبون</a>
          </p>
        </div>
      </div>
    </div>
  );
}

function DbUnavailable() {
  const [retrying, setRetrying] = useState(false);
  return (
    <div
      className="w-full h-full flex items-center justify-center"
      style={{ minHeight: "100vh", background: C.void, padding: "24px 12px" }}
      dir="rtl"
    >
      <div className="f-body text-center anim-scale-in surface-card px-8 py-10" style={{ maxWidth: 380, borderRadius: 24 }}>
        <div
          className="flex items-center justify-center f-display mx-auto mb-5 soft-glow"
          style={{ width: 64, height: 64, borderRadius: 18, background: C.rustSoft, color: C.rust, fontSize: 26 }}
        >
          📡
        </div>
        <p className="f-display" style={{ color: C.ink, fontSize: 20, fontWeight: 700 }}>القاعدة ما مربوطاش</p>
        <p className="f-body text-sm mt-3" style={{ color: C.inkMuted, lineHeight: 1.7 }}>
          التطبيق ما لقاش الإعدادات ديال Supabase. خاص SUPABASE_URL و SUPABASE_ANON_KEY يكونو محطوطين فـ Netlify، ومن بعد عاود النشر.
        </p>
        <button
          onClick={() => { setRetrying(true); window.location.reload(); }}
          disabled={retrying}
          className="btn-press f-body text-sm mt-6 w-full"
          style={{ background: C.accent, color: C.void, borderRadius: 14, height: 48, fontWeight: 700, opacity: retrying ? 0.7 : 1 }}
        >
          {retrying ? "..." : "🔄 عاود المحاولة"}
        </button>
      </div>
    </div>
  );
}

function App() {
  const db = useDb();
  const isOnline = useOnlineStatus();
  const [session, setSession] = useState(undefined); // undefined=checking, null=logged out, object=logged in
  const ENTRY_VALUES = ["owner", "driver", "customer", "ussd"];
  const initialHash = window.location.hash.replace("#", "");
  const [entry, setEntry] = useState(ENTRY_VALUES.includes(initialHash) ? initialHash : null);

  useEffect(() => {
    const onHashChange = () => {
      const h = window.location.hash.replace("#", "");
      setEntry(ENTRY_VALUES.includes(h) ? h : null);
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  useEffect(() => {
    if (db === undefined || db === null) return;
    (async () => {
      try {
        const { data } = await sb.auth.getSession();
        const email = data.session && data.session.user && data.session.user.email;
        const phone = email ? email.split("@")[0] : null;
        setSession(phone ? await loadProfile(db, phone) : null);
      } catch (e) { setSession(null); }
    })();
  }, [db]);

  const logout = async () => { try { await sb.auth.signOut(); } catch (e) {} setSession(null); };

  let content;
  if (db === null) {
    content = <DbUnavailable />;
  } else if (db === undefined || session === undefined) {
    content = <div style={{ minHeight: "100vh", background: C.void }} />;
  } else if (entry === "ussd" && session && session.role === "owner") {
    // The USSD simulator is a testing tool, so it is only open to the owner.
    content = <UssdSimulator db={db} />;
  } else if (entry === "ussd") {
    content = <OwnerAuthScreen db={db} onLogin={setSession} onBack={() => { window.location.hash = ""; }} />;
  } else if (!session) {
    if (entry === "owner") {
      content = <OwnerAuthScreen db={db} onLogin={setSession} onBack={() => { window.location.hash = ""; }} />;
    } else {
      const lockRole = entry === "driver" ? "driver" : entry === "customer" ? "customer" : null;
      content = <PhoneFrame><AuthScreen db={db} onLogin={setSession} lockRole={lockRole} /></PhoneFrame>;
    }
  } else if (session.role === "owner") {
    content = <OwnerApp db={db} session={session} onLogout={logout} />;
  } else if (session.role === "driver") {
    content = <PhoneFrame><DriverApp db={db} session={session} onLogout={logout} /></PhoneFrame>;
  } else {
    content = <PhoneFrame><CustomerApp db={db} session={session} onLogout={logout} /></PhoneFrame>;
  }

  return (
    <>
      {!isOnline && <OfflineBanner />}
      {content}
      <ToastHost />
    </>
  );
}

ReactDOM.createRoot(document.getElementById("root")).render(<App />);
