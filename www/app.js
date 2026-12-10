/* وذَكِّر — منطق التطبيق */

const KEY = "wadhakkir.v2";
const LEGACY_KEY = "wadhakkir.v1";
const DAY_NAMES = ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
const DEFAULT_WIRD = ["subhan100", "istighfar", "salawat", "tahlilShort"];

let S = {
  onboarded: false,
  wird: DEFAULT_WIRD.slice(),
  settings: { freq: 10, dailyTime: "06:30", notifyOn: false, customTimes: [] },
  days: {},
  goals: [],
  goalsDone: {},
  fired: {},
  lastPromptAt: 0,
  lastNudge: "",
  current: "subhan100"
};

/* ---------------- storage ---------------- */
function load() {
  try {
    const raw = localStorage.getItem(KEY) || localStorage.getItem(LEGACY_KEY);
    if (!raw) return;
    const p = JSON.parse(raw);
    if (Array.isArray(p.wird)) S.wird = p.wird;
    if (Array.isArray(p.days)) S.days = {};
    if (p.days && !Array.isArray(p.days)) S.days = p.days;
    if (Array.isArray(p.goals)) S.goals = p.goals;
    if (p.goalsDone) S.goalsDone = p.goalsDone;
    if (p.fired) S.fired = p.fired;
    if (p.settings) S.settings = Object.assign(S.settings, p.settings);
    if (typeof p.onboarded === "boolean") S.onboarded = p.onboarded;
    if (p.current) S.current = p.current;
    if (p.lastNudge) S.lastNudge = p.lastNudge;
    if (p.lastPromptAt) S.lastPromptAt = p.lastPromptAt;
    // ترقية من النسخة القديمة: لو كان فيه ذكر مسجّل، نعتبره مستخدم قبل كده
    if (typeof p.onboarded !== "boolean" && Object.keys(S.days).length) S.onboarded = true;
  } catch (e) {}
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {}
}

/* ---------------- helpers ---------------- */
const fmt = (n) => Number(n).toLocaleString("ar-EG");
function dayKey(d = new Date()) {
  const y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, "0"), dd = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${dd}`;
}
function todayCounts() {
  const k = dayKey();
  if (!S.days[k]) S.days[k] = {};
  return S.days[k];
}
function countOf(id) { return todayCounts()[id] || 0; }
function totalToday() { return Object.values(todayCounts()).reduce((a, b) => a + b, 0); }
function dhikrById(id) { return ADHKAR.find((d) => d.id === id) || ADHKAR[0]; }
function wirdList() { return (S.wird.length ? S.wird : DEFAULT_WIRD).map(dhikrById); }
function wirdDone() { return wirdList().filter((d) => countOf(d.id) >= d.target).length; }
function firedToday() { const k = dayKey(); if (!S.fired[k]) S.fired[k] = {}; return S.fired[k]; }
function goalsDoneToday() { const k = dayKey(); if (!S.goalsDone[k]) S.goalsDone[k] = {}; return S.goalsDone[k]; }

function streak() {
  let n = 0;
  const d = new Date();
  for (let i = 0; i < 400; i++) {
    const key = dayKey(d);
    const c = S.days[key] || {};
    const tot = Object.values(c).reduce((a, b) => a + b, 0);
    if (tot > 0) { n++; d.setDate(d.getDate() - 1); }
    else if (i === 0) { d.setDate(d.getDate() - 1); }
    else break;
  }
  return n;
}

function dayLabel(key) {
  const today = new Date(dayKey());
  const d = new Date(key);
  const diff = Math.round((today - d) / 86400000);
  if (diff === 0) return "النهاردة";
  if (diff === 1) return "امبارح";
  return DAY_NAMES[d.getDay()] + " " + fmt(d.getDate());
}

/* ---------------- Arabic normalisation & matching ---------------- */
const HARAKAT = /[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;
function normalize(s) {
  return String(s)
    .replace(HARAKAT, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .replace(/ء/g, "")
    .replace(/[^\u0621-\u064A\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
const squash = (s) => normalize(s).replace(/\s/g, "");

function countSub(hay, needle) {
  if (!needle || !hay) return 0;
  let c = 0, i = 0;
  while ((i = hay.indexOf(needle, i)) !== -1) { c++; i += needle.length; }
  return c;
}

function lev(a, b) {
  if (a === b) return 0;
  const m = a.length, n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prev = new Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[n];
}

/* ---------------- مطابقة الأذكار ----------------
   بتعد كل مرة اتقال فيها الذكر جوه النص، وبتطابق كمان أول الذكر
   لو المتعرف قطع آخره («استغفر» بدل «استغفر الله»). */
function tokenize(s) { return normalize(s).split(" ").filter(Boolean); }
function tokEq(t, p) { return t === p || (p.length >= 4 && lev(t, p) <= 1); }
function runEq(toks, i, ph) {
  for (let j = 0; j < ph.length; j++) if (!tokEq(toks[i + j], ph[j])) return false;
  return true;
}
function freeRun(used, i, n) {
  for (let j = 0; j < n; j++) if (used[i + j]) return false;
  return true;
}

let PATS = null;
function buildPatterns() {
  const pats = [], stems = {};
  for (const d of ADHKAR) {
    const cands = [d.arabic].concat(d.aliases || []);
    for (const c of cands) {
      const toks = tokenize(c);
      if (!toks.length) continue;
      if (toks.length > 1) pats.push({ id: d.id, toks });
      const head = toks[0];
      if (toks.length > 1 && head && head.length >= 5) {
        (stems[head] = stems[head] || []).push({ id: d.id, len: toks.length });
      }
    }
  }
  pats.sort((a, b) => b.toks.length - a.toks.length);
  PATS = { pats, stems };
}

/* كل جملة تتعد مرة واحدة بس، والأطول الأول */
function analyze(text) {
  if (!PATS) buildPatterns();
  const toks = tokenize(text);
  const used = new Array(toks.length).fill(false);
  const out = {};
  const cur = dhikrById(S.current);
  const curPats = cur ? [cur.arabic].concat(cur.aliases || []).map(tokenize).filter((t) => t.length) : [];

  const at = (i) => {
    /* ١) الذكر المختار الأول */
    for (const ph of curPats) {
      if (i + ph.length > toks.length) continue;
      if (freeRun(used, i, ph.length) && runEq(toks, i, ph)) return { id: cur.id, len: ph.length };
    }
    /* ١ب) أول الذكر لو الكلام اتقطع */
    for (const ph of curPats) {
      for (let L = ph.length - 1; L >= 1; L--) {
        const seg = ph.slice(0, L);
        if (seg.join("").length < 5 || i + L > toks.length) continue;
        if (freeRun(used, i, L) && runEq(toks, i, seg)) return { id: cur.id, len: L };
      }
    }
    /* ٢) أي ذكر تاني كامل */
    for (const p of PATS.pats) {
      const L = p.toks.length;
      if (i + L > toks.length) continue;
      if (freeRun(used, i, L) && runEq(toks, i, p.toks)) return { id: p.id, len: L };
    }
    /* ٣) بذرة ذكر مميزة */
    for (const head in PATS.stems) {
      if (!tokEq(toks[i], head)) continue;
      const cands = PATS.stems[head];
      const pick = cands.length === 1 ? cands[0].id
        : (cands.some((c) => c.id === S.current) ? S.current
          : cands.slice().sort((a, b) => a.len - b.len)[0].id);
      return { id: pick, len: 1 };
    }
    return null;
  };

  for (let i = 0; i < toks.length; i++) {
    if (used[i]) continue;
    const m = at(i);
    if (!m) continue;
    out[m.id] = (out[m.id] || 0) + 1;
    for (let j = 0; j < m.len; j++) used[i + j] = true;
  }

  /* لو المتعرف لزق الكلام («استغفرالله») نعد الذكر المختار على النص المسحوق */
  if (cur && !out[cur.id]) {
    const flat = squash(text);
    let best = 0;
    for (const ph of curPats) {
      const full = ph.join("");
      if (full.length >= 5) best = Math.max(best, countSub(flat, full));
      for (let L = ph.length - 1; L >= 1; L--) {
        const seg = ph.slice(0, L).join("");
        if (seg.length < 5) break;
        best = Math.max(best, countSub(flat, seg));
      }
    }
    if (best) out[cur.id] = best;
  }
  return out;
}

let sessionCounted = {};
function resetSession() { sessionCounted = {}; }

/* نص تراكمي جوه جلسة واحدة: بنضيف الفرق بس */
function countFromText(text) {
  const occ = analyze(text);
  let added = 0;
  for (const id in occ) {
    const prev = sessionCounted[id] || 0;
    if (occ[id] > prev) {
      const d = occ[id] - prev;
      sessionCounted[id] = occ[id];
      addCount(id, d);
      added += d;
    }
  }
  if (added) bumpCount();
  return added;
}

/* نتيجة جاية لوحدها (أندرويد / آيفون): كل نتيجة جلسة جديدة */
let lastUttKey = "", lastUttAt = 0;
function countUtterance(text) {
  const key = squash(text);
  if (!key) return 0;
  const now = Date.now();
  if (key === lastUttKey && now - lastUttAt < 600) return 0;
  if (lastUttKey && key.length > lastUttKey.length && now - lastUttAt < 2500 && key.indexOf(lastUttKey) === 0) {
    lastUttKey = key; lastUttAt = now;
    return countFromText(text);
  }
  lastUttKey = key; lastUttAt = now;
  resetSession();
  return countFromText(text);
}

/* نبضة صغيرة على الرقم لما يزيد */
function bumpCount() {
  const el = document.getElementById("mic-count");
  if (!el) return;
  el.classList.remove("bump");
  void el.offsetWidth;
  el.classList.add("bump");
}

/* ---------------- counting ---------------- */
function addCount(id, n) {
  const c = todayCounts();
  c[id] = (c[id] || 0) + n;
  S.current = id;
  save();
  renderHome();
  renderMic();
  renderWird();
  renderLog();
}

/* ---------------- speech ---------------- */
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const NATIVE = (typeof window.AndroidBridge !== "undefined" && window.AndroidBridge) ? window.AndroidBridge : null;
const CAP = (typeof window.Capacitor !== "undefined" && window.Capacitor && typeof window.Capacitor.isNativePlatform === "function" && window.Capacitor.isNativePlatform()) ? window.Capacitor : null;
let capSpeechBound = false;
let lastNativeText = "", lastNativeAt = 0;

async function startCapListening() {
  try {
    const SRP = CAP.Plugins.SpeechRecognition;
    if (!SRP) { setHeard("التعرف على الصوت مش متاح في النسخة دي. استخدم +1."); return; }
    const perm = await SRP.requestPermissions();
    if (perm && perm.speechRecognition === "denied") { setHeard("المايك مقفول. افتح إذن المايك والتعرف من إعدادات الآيفون."); return; }
    if (!capSpeechBound) {
      capSpeechBound = true;
      SRP.addListener("partialResults", (e) => {
        const m = (e.matches || [])[0] || "";
        if (m) window.__onSpeech(m);
      });
      SRP.addListener("listeningState", (e) => {
        if (e && e.status === "stopped" && wantListen) {
          lastUttKey = "";
          resetSession();
          setTimeout(() => { if (wantListen) startCapListening(); }, 700);
        }
      });
    }
    await SRP.start({ language: "ar-SA", partialResults: true, maxResults: 1 });
  } catch (err) {
    setHeard("مشكلة في الصوت: " + ((err && err.message) ? err.message : err));
  }
}

async function stopCapListening() {
  try { await CAP.Plugins.SpeechRecognition.stop(); } catch (e) {}
}

async function syncCapSchedule() {
  try {
    const LN = CAP.Plugins.LocalNotifications;
    if (!LN) return;
    let p = await LN.checkPermissions();
    if (!p || p.display !== "granted") p = await LN.requestPermissions();
    if (!p || p.display !== "granted") return;
    const pending = await LN.getPending();
    const old = (pending && pending.notifications) || [];
    if (old.length) {
      try { await LN.cancel({ notifications: old.map((n) => ({ id: n.id })) }); } catch (e) {}
    }
    const list = wirdList();
    let seq = 0;
    const nextBody = () => {
      const d = list[seq % list.length];
      seq += 1;
      return { title: "وذَكِّر — " + d.title, body: d.fadl };
    };
    const notifs = [];
    let id = 101;
    if (S.settings.freq === "daily") {
      const p2 = String(S.settings.dailyTime).split(":").map(Number);
      notifs.push(Object.assign({ id: id++ }, nextBody(), { schedule: { on: { hour: p2[0] || 6, minute: p2[1] || 30 }, repeats: true } }));
    } else {
      const mins = Math.max(5, Number(S.settings.freq) || 10);
      notifs.push(Object.assign({ id: id++ }, nextBody(), { schedule: { every: "minute", count: mins, repeats: true } }));
    }
    (S.settings.customTimes || []).forEach((t) => {
      const p3 = String(t).split(":").map(Number);
      notifs.push(Object.assign({ id: id++ }, nextBody(), { schedule: { on: { hour: p3[0] || 0, minute: p3[1] || 0 }, repeats: true } }));
    });
    await LN.schedule({ notifications: notifs });
  } catch (e) {}
}

/* يستقبل نص الكلام من تطبيق الأندرويد أو الآيفون */
window.__onSpeech = function (text) {
  const clean = String(text || "").trim();
  if (!clean) return;
  const added = countUtterance(clean);
  setHeard((added ? "✓ " : "… ") + lastWords(clean));
  if (added) {
    if (NATIVE && NATIVE.vibrate) { try { NATIVE.vibrate(); } catch (e) {} }
    if (navigator.vibrate) { try { navigator.vibrate(15); } catch (e) {} }
  }
};
let rec = null, listening = false, wantListen = false, wakeLock = null, sleepVideo = null;
let lastResultAt = 0, watchdog = null;

function lastWords(t) {
  const w = String(t).trim().split(/\s+/);
  return w.slice(-7).join(" ");
}
function setHeard(t) {
  const el = document.getElementById("heard");
  if (el) el.textContent = t;
}

let wakeState = "off";
function setAwakeNote(txt) {
  const el = document.getElementById("awake-note");
  if (el) el.textContent = txt || "";
}

function startNoSleep() {
  if (sleepVideo) { try { sleepVideo.play().catch(() => {}); } catch (e) {} return; }
  try {
    const v = document.createElement("video");
    v.setAttribute("playsinline", "");
    v.setAttribute("webkit-playsinline", "");
    v.setAttribute("x5-playsinline", "");
    /* متكتّمش: iOS بيسيب الشاشة صاحية لو فيه صوت شغّال فعلاً، والفيديو ده صوته ساكت */
    v.muted = false;
    v.volume = 0.02;
    v.loop = true;
    v.preload = "auto";
    v.src = "silence.mp4";
    v.style.cssText = "position:fixed;width:2px;height:2px;opacity:0.01;left:-10px;bottom:-10px;pointer-events:none;";
    document.body.appendChild(v);
    sleepVideo = v;
    const p = v.play();
    if (p && p.catch) p.catch(() => {});
  } catch (e) {}
}
function stopNoSleep() { if (sleepVideo) { try { sleepVideo.pause(); } catch (e) {} } }

async function keepAwake() {
  startNoSleep();
  if (!("wakeLock" in navigator)) {
    wakeState = "unsupported";
    setAwakeNote("المتصفح مش بيدعم تثبيت الشاشة، فبستخدم فيديو صامت بدلًا منه.");
    return;
  }
  if (wakeLock) { wakeState = "on"; setAwakeNote("الشاشة ثابتة ✓"); return; }
  try {
    wakeLock = await navigator.wakeLock.request("screen");
    wakeState = "on";
    setAwakeNote("الشاشة ثابتة ✓");
    wakeLock.addEventListener("release", () => {
      wakeLock = null;
      if (wantListen) {
        wakeState = "released";
        setAwakeNote("الشاشة كانت هتقفل — بثبتها تاني…");
        setTimeout(keepAwake, 800);
      }
    });
  } catch (e) {
    wakeState = "failed";
    setAwakeNote("مش قادر أثبت الشاشة (" + ((e && e.name) ? e.name : "خطأ") + "). لو Low Power Mode شغال اقفله، وخلي «قفل تلقائي» على «أبدًا» مؤقتًا.");
  }
}
function releaseAwake() {
  try { if (wakeLock) { wakeLock.release(); wakeLock = null; } } catch (e) {}
  stopNoSleep();
}

function setListeningUI(on) {
  const btn = document.getElementById("mic-btn");
  const ring = document.getElementById("ring");
  if (btn) { btn.classList.toggle("on", on); btn.textContent = on ? "⏹" : "🎙️"; }
  if (ring) ring.classList.toggle("listening", on);
}

function startListening() {
  if (CAP) {
    wantListen = true;
    listening = true;
    setListeningUI(true);
    setHeard("بسمعك… قول الذكر");
    startCapListening();
    return;
  }
  if (NATIVE) {
    try { NATIVE.startListen(); } catch (e) {}
    listening = true;
    wantListen = true;
    setListeningUI(true);
    setHeard("بسمعك… قول الذكر");
    return;
  }
  if (!SR) { setHeard("المتصفح مش بيدعم التعرف على الصوت. استخدم زرار +1."); return; }
  if (listening) return;
  try {
    rec = new SR();
    rec.lang = "ar-SA";
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    rec.onresult = (e) => {
      let finals = [], interim = "";
      for (let i = 0; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) finals.push(r[0].transcript);
        else interim += r[0].transcript + " ";
      }
      const text = (finals.join(" ") + " " + interim).trim();
      if (!text) return;
      lastResultAt = Date.now();
      const added = countFromText(text);
      setHeard((added ? "✓ " : "… ") + lastWords(text));
      if (added && navigator.vibrate) { try { navigator.vibrate(15); } catch (err) {} }
    };

    rec.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") {
        wantListen = false;
        setListeningUI(false);
        setHeard("المايك مقفول. افتح إذن المايك من إعدادات المتصفح.");
      } else if (e.error === "no-speech" || e.error === "aborted") {
        /* عادي */
      } else {
        setHeard("مشكلة في الصوت: " + e.error);
      }
    };

    rec.onstart = () => { lastResultAt = Date.now(); };
    rec.onend = () => {
      if (!wantListen) { setListeningUI(false); return; }
      /* قفل الجلسة وقام فورًا من غير فراغ */
      resetSession();
      rec.start();
    };

    resetSession();
    lastResultAt = Date.now();
    rec.start();
    startWatchdog();
    listening = true;
    wantListen = true;
    keepAwake();
    setListeningUI(true);
    setHeard("بسمعك… قول الذكر");
  } catch (err) {
    setHeard("مش قادر أشغّل المايك: " + err.message);
  }
}


/* لو الجلسة ماتت من غير ما تقول (آيفون بيعمل كده) نرجّعها */
function startWatchdog() {
  if (watchdog) return;
  watchdog = setInterval(() => {
    if (!wantListen || CAP || NATIVE) return;
    if (Date.now() - lastResultAt < 9000) return;
    try { rec.start(); lastResultAt = Date.now(); } catch (e) {}
  }, 3000);
}
function stopWatchdog() { if (watchdog) { clearInterval(watchdog); watchdog = null; } }

function stopListening() {
  if (CAP) { stopCapListening(); }
  if (NATIVE) { try { NATIVE.stopListen(); } catch (e) {} }
  wantListen = false;
  listening = false;
  stopWatchdog();
  if (rec) { try { rec.stop(); } catch (e) {} }
  releaseAwake();
  setListeningUI(false);
  setHeard("اتقفل. اضغط تاني عشان تكمّل.");
}

function syncNativeSchedule() {
  if (CAP) { syncCapSchedule(); return; }
  if (!NATIVE || !NATIVE.schedule) return;
  try {
    NATIVE.schedule(JSON.stringify({
      freq: S.settings.freq,
      dailyTime: S.settings.dailyTime,
      customTimes: S.settings.customTimes || [],
      dhikrs: wirdList().map((d) => ({ t: d.title, f: d.fadl }))
    }));
  } catch (e) {}
}

/* ---------------- views ---------------- */
function switchView(name) {
  document.querySelectorAll(".view").forEach((v) => v.classList.toggle("active", v.id === "view-" + name));
  document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t.dataset.view === name));
  if (name !== "mic" && wantListen) stopListening();
  window.scrollTo(0, 0);
  if (name === "home") renderHome();
  if (name === "list") renderList();
  if (name === "wird") renderWird();
  if (name === "log") renderLog();
}

function renderDate() {
  const el = document.getElementById("today-date");
  if (!el) return;
  let hijri = "";
  try {
    hijri = new Intl.DateTimeFormat("ar-EG-u-ca-islamic-umalqura", { day: "numeric", month: "long", year: "numeric" }).format(new Date());
  } catch (e) {}
  el.textContent = hijri;
}

function renderHome() {
  const h = new Date().getHours();
  document.getElementById("greeting").textContent = h < 12 ? "صباح الخير" : h < 18 ? "مساء الخير" : "مساء النور";
  document.getElementById("home-total").textContent = fmt(totalToday());
  const list = wirdList();
  const done = wirdDone();
  document.getElementById("home-bar").style.width = (list.length ? Math.round((done / list.length) * 100) : 0) + "%";
  document.getElementById("home-sub").textContent = fmt(done) + " من " + fmt(list.length) + " أذكار";
  const st = streak();
  document.getElementById("home-streak").textContent = fmt(st);
  document.getElementById("streak-label").textContent = st === 0 || st === 1 ? "يوم متتابع" : st === 2 ? "يومان متتابعان" : st <= 10 ? "أيام متتابعة" : "يومًا متتابعًا";
  document.getElementById("home-next").textContent = nextReminderLabel();

  document.getElementById("home-wird-list").innerHTML = list.map((d) => {
    const c = countOf(d.id);
    const p = Math.min(100, Math.round((c / d.target) * 100));
    return `<div style="margin-bottom:14px">
      <div style="display:flex;justify-content:space-between;font-size:14px;margin-bottom:6px">
        <span>${d.title}</span><span style="color:var(--muted);font-variant-numeric:tabular-nums">${fmt(c)} من ${fmt(d.target)}</span>
      </div>
      <div class="bar"><i style="width:${p}%"></i></div>
    </div>`;
  }).join("");
}

function renderMic() {
  const d = dhikrById(S.current);
  const c = countOf(d.id);
  const p = Math.min(1, c / d.target);
  const C = 2 * Math.PI * 104;
  document.getElementById("mic-count").textContent = fmt(c);
  document.getElementById("mic-target").textContent = "من " + fmt(d.target);
  document.getElementById("mic-title").textContent = d.title;
  document.getElementById("mic-text").textContent = d.arabic;
  document.getElementById("ring-fill").style.strokeDashoffset = String(C * (1 - p));
}

function renderList() {
  const box = document.getElementById("list-body");
  box.innerHTML = ADHKAR.map((d) => {
    const c = countOf(d.id);
    return `<div class="card tight dhikr-card" data-id="${d.id}">
      <div class="body">
        <div class="name">${d.title}</div>
        <div class="ar">${d.arabic}</div>
      </div>
      <div class="num">${fmt(c)} من ${fmt(d.target)}</div>
    </div>`;
  }).join("");
  box.querySelectorAll(".dhikr-card").forEach((el) => el.addEventListener("click", () => openDetail(el.dataset.id)));
}

function clockLabel(hhmm) {
  try {
    const p = String(hhmm).split(":").map(Number);
    const d = new Date(); d.setHours(p[0] || 0, p[1] || 0, 0, 0);
    return d.toLocaleTimeString("ar-EG", { hour: "2-digit", minute: "2-digit" });
  } catch (e) { return String(hhmm); }
}

function renderCustomTimes() {
  const box = document.getElementById("custom-times");
  if (!box) return;
  const list = (S.settings.customTimes || []).slice().sort();
  if (!list.length) {
    box.innerHTML = '<span class="chip empty">مفيش مواعيد خاصة لسه</span>';
    return;
  }
  box.innerHTML = list.map((t) => '<span class="chip">' + clockLabel(t) +
    '<button class="chip-x" data-rm="' + t + '" aria-label="شيل">×</button></span>').join("");
  box.querySelectorAll("[data-rm]").forEach((b) => b.addEventListener("click", () => {
    const t = b.dataset.rm;
    S.settings.customTimes = (S.settings.customTimes || []).filter((x) => x !== t);
    save(); renderCustomTimes(); syncNativeSchedule(); renderHome();
  }));
}

function renderWird() {
  const list = wirdList();
  document.getElementById("wird-list").innerHTML = list.map((d) => {
    const c = countOf(d.id);
    const ok = c >= d.target;
    return `<div class="wird-item ${ok ? "done" : ""}">
      <div class="tick">✓</div>
      <div class="wbody"><div class="wname">${d.title}</div>
      <div class="wcount">${fmt(c)} من ${fmt(d.target)}</div></div>
    </div>`;
  }).join("");

  document.getElementById("schedule").innerHTML = list.map((d) => {
    const c = countOf(d.id);
    const ok = c >= d.target;
    return `<div class="sched-row">
      <div class="sn">${d.title}</div>
      <div class="sv">${ok ? "تم ✓" : fmt(c) + " / " + fmt(d.target)}</div>
    </div>`;
  }).join("");

  const seg = document.getElementById("freq-seg");
  seg.querySelectorAll("button").forEach((b) => b.classList.toggle("on", String(S.settings.freq) === b.dataset.freq));
  document.getElementById("daily-time").value = S.settings.dailyTime;
  document.getElementById("daily-time-row").classList.toggle("hidden", S.settings.freq !== "daily");
  renderCustomTimes();

  renderGoals();
}

function renderLog() {
  const keys = Object.keys(S.days);
  let total = 0, days = 0;
  keys.forEach((k) => {
    const t = Object.values(S.days[k]).reduce((a, b) => a + b, 0);
    total += t;
    if (t > 0) days++;
  });
  document.getElementById("log-total").textContent = fmt(total);
  document.getElementById("log-days").textContent = fmt(days);

  const rows = [];
  let max = 1;
  for (let i = 0; i < 7; i++) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const k = dayKey(d);
    const t = Object.values(S.days[k] || {}).reduce((a, b) => a + b, 0);
    max = Math.max(max, t);
    rows.push({ t, name: i === 0 ? "النهاردة" : DAY_NAMES[d.getDay()] });
  }
  document.getElementById("log-body").innerHTML = rows.map((r) => `
    <div class="log-row">
      <div class="d">${r.name}</div>
      <div class="lbar"><i style="width:${Math.round((r.t / max) * 100)}%"></i></div>
      <div class="n">${fmt(r.t)}</div>
    </div>`).join("");
}

/* ---------------- detail dialog ---------------- */
let dialogId = null;
function openDetail(id) {
  const d = dhikrById(id);
  dialogId = id;
  document.getElementById("d-title").textContent = d.title;
  document.getElementById("d-arabic").textContent = d.arabic;
  const hEl = document.getElementById("d-hadith");
  if (d.hadith) { hEl.textContent = d.hadith; hEl.classList.remove("hidden"); }
  else hEl.classList.add("hidden");
  document.getElementById("d-fadl").textContent = "الفضل: " + d.fadl;
  document.getElementById("d-source").textContent = `المصدر: ${d.source} — ${d.grade}`;
  const dlg = document.getElementById("detail");
  if (dlg.showModal) dlg.showModal(); else dlg.setAttribute("open", "");
}

/* ---------------- onboarding ---------------- */
let obPick = [];

function openOnboard(step) {
  document.getElementById("onboard").classList.remove("hidden");
  ["ob-0", "ob-1", "ob-2", "ob-3"].forEach((id, i) => document.getElementById(id).classList.toggle("hidden", i !== step));
  if (step === 1) { obPick = S.wird.slice(); renderPicks(); }
  if (step === 2) markFreq(S.settings.freq);
  if (step === 3) renderSummary();
}
function closeOnboard() { document.getElementById("onboard").classList.add("hidden"); }

function renderPicks() {
  const box = document.getElementById("ob-picks");
  box.innerHTML = ADHKAR.map((d) => {
    const on = obPick.includes(d.id);
    return `<div class="pick ${on ? "on" : ""}" data-id="${d.id}">
      <div class="box">✓</div>
      <div>
        <div class="pt">${d.title}</div>
        <div class="pa">${d.arabic}</div>
        <div class="pf">${d.fadl} — ${d.source} (${d.grade})</div>
        ${d.hadith ? `<span class="plink" data-detail="${d.id}">نص الحديث ›</span>` : ""}
      </div>
    </div>`;
  }).join("");
  box.querySelectorAll("[data-detail]").forEach((el) => el.addEventListener("click", (ev) => {
    ev.stopPropagation();
    openDetail(el.dataset.detail);
  }));
  box.querySelectorAll(".pick").forEach((el) => el.addEventListener("click", () => {
    const id = el.dataset.id;
    if (obPick.includes(id)) obPick = obPick.filter((x) => x !== id);
    else obPick.push(id);
    el.classList.toggle("on");
  }));
}

function markFreq(freq) {
  document.querySelectorAll(".ob-freq-btn").forEach((b) => b.classList.toggle("on", String(freq) === b.dataset.freq));
  document.getElementById("ob-daily-row").classList.toggle("hidden", freq !== "daily");
}

function renderSummary() {
  const list = (obPick.length ? obPick : DEFAULT_WIRD).map(dhikrById);
  const freqText = S.settings.freq === "daily" ? "مرة في اليوم الساعة " + S.settings.dailyTime : "كل " + fmt(S.settings.freq) + " دقايق";
  document.getElementById("ob-summary").innerHTML = `
    <div class="note" style="margin-bottom:10px">وردك: ${fmt(list.length)} أذكار</div>
    ${list.map((d) => `<div class="sched-row"><div class="sn">${d.title}</div><div class="sv">${fmt(d.target)}</div></div>`).join("")}
    <div class="note" style="margin-top:12px">التذكير: ${freqText}</div>`;
}

function finishOnboard() {
  S.wird = obPick.length ? obPick.slice() : DEFAULT_WIRD.slice();
  S.onboarded = true;
  S.current = S.wird[0] || "subhan100";
  S.lastPromptAt = Date.now();
  save();
  closeOnboard();
  syncNativeSchedule();
  renderHome(); renderMic(); renderWird(); renderLog();
}

/* ---------------- تذكير ---------------- */
function nextIncomplete() {
  const list = wirdList();
  const pending = list.filter((d) => countOf(d.id) < d.target);
  return pending.length ? pending[0] : list[0] || ADHKAR[0];
}
function nextReminderLabel() {
  const now = new Date();
  const cands = [];
  (S.settings.customTimes || []).forEach((t) => {
    const p = String(t).split(":").map(Number);
    const d = new Date(now); d.setHours(p[0] || 0, p[1] || 0, 0, 0);
    if (d <= now) d.setDate(d.getDate() + 1);
    cands.push(d);
  });
  if (S.settings.freq === "daily") {
    const p = String(S.settings.dailyTime).split(":").map(Number);
    const d = new Date(now); d.setHours(p[0] || 0, p[1] || 0, 0, 0);
    if (d <= now) d.setDate(d.getDate() + 1);
    cands.push(d);
  } else {
    const last = S.lastPromptAt || Date.now();
    cands.push(new Date(last + (Number(S.settings.freq) || 10) * 60000));
  }
  if (!cands.length) return "—";
  const next = cands.sort((a, b) => a - b)[0];
  try { return next.toLocaleTimeString("ar-EG", { hour: "2-digit", minute: "2-digit" }); } catch (e) { return "—"; }
}

function showPrompt(d, label) {
  document.getElementById("p-title").textContent = d.title;
  document.getElementById("p-arabic").textContent = d.arabic;
  document.getElementById("p-fadl").textContent = d.fadl;
  document.getElementById("p-source").textContent = "المصدر: " + d.source + " — " + d.grade;
  document.getElementById("p-pill").textContent = label || "تذكير";
  const ov = document.getElementById("prompt-overlay");
  ov.dataset.dhikr = d.id;
  ov.classList.remove("hidden");
}
function hidePrompt() { document.getElementById("prompt-overlay").classList.add("hidden"); }

function sysNotify(title, body) {
  try {
    if ("Notification" in window && Notification.permission === "granted") new Notification(title, { body: body });
  } catch (e) {}
}

function firePrompt(label) {
  const d = nextIncomplete();
  showPrompt(d, label);
  sysNotify("وذَكِّر — " + d.title, d.fadl);
}

function checkCustomTimes(now) {
  const times = S.settings.customTimes || [];
  if (!times.length) return;
  const fired = firedToday();
  times.forEach((t) => {
    const key = "c:" + t;
    if (fired[key]) return;
    const p = String(t).split(":").map(Number);
    const due = new Date(now);
    due.setHours(p[0] || 0, p[1] || 0, 0, 0);
    const diff = now - due;
    if (diff >= 0 && diff < 60 * 60 * 1000) {
      fired[key] = true; save();
      firePrompt("موعدك " + clockLabel(t));
    }
  });
}

function checkReminders() {
  if (!S.onboarded) return;
  const now = new Date();
  checkCustomTimes(now);
  if (S.settings.freq === "daily") {
    const fired = firedToday();
    if (fired.daily) return;
    const parts = S.settings.dailyTime.split(":").map(Number);
    const due = new Date(now);
    due.setHours(parts[0], parts[1], 0, 0);
    if (now >= due && now - due < 3 * 3600 * 1000) {
      fired.daily = true; save();
      firePrompt("تذكير اليوم");
    }
    return;
  }
  const freq = Number(S.settings.freq) || 10;
  if (Date.now() - (S.lastPromptAt || 0) >= freq * 60000) {
    S.lastPromptAt = Date.now();
    save();
    firePrompt("كل " + fmt(freq) + " دقايق");
  }
}

/* ---------------- رجوع بعد غياب ---------------- */
function checkBack() {
  const today = dayKey();
  if (S.lastNudge === today) return;
  const days = Object.keys(S.days)
    .filter((k) => k < today && Object.values(S.days[k]).reduce((a, b) => a + b, 0) > 0)
    .sort();
  if (!days.length) return;
  const last = days[days.length - 1];
  const gap = Math.round((new Date(today) - new Date(last)) / 86400000);
  if (gap < 2) return;
  S.lastNudge = today; save();
  const missed = gap - 1;
  const word = missed === 1 ? "يوم" : missed === 2 ? "يومين" : missed <= 10 ? "أيام" : "يومًا";
  document.getElementById("back-text").textContent =
    "آخر مرة سجلت ذكر كانت " + dayLabel(last) + "، وفاتك " + fmt(missed) + " " + word + ". وردك مستنيك، نكمل؟";
  document.getElementById("back-overlay").classList.remove("hidden");
  sysNotify("وذَكِّر", "فينك؟ وردك مستنيك.");
}

/* ---------------- أهداف ---------------- */
function renderGoals() {
  const box = document.getElementById("goals-list");
  if (!box) return;
  if (!S.goals.length) {
    box.innerHTML = '<div class="note">لسه مفيش أهداف. مثال: ١٠٠ استغفار ← أقرأ صفحة من القرآن.</div>';
    return;
  }
  const doneMap = goalsDoneToday();
  box.innerHTML = S.goals.map((g) => {
    const c = countOf(g.dhikr);
    const p = Math.min(100, Math.round((c / g.target) * 100));
    const hit = c >= g.target;
    return `<div style="margin-bottom:16px">
      <div style="display:flex;justify-content:space-between;font-size:14px;margin-bottom:6px">
        <span>${fmt(g.target)} ${dhikrById(g.dhikr).title}</span>
        <span style="color:var(--muted);font-variant-numeric:tabular-nums">${fmt(c)} من ${fmt(g.target)}</span>
      </div>
      <div class="bar"><i style="width:${p}%"></i></div>
      <div class="note" style="margin-top:6px">${hit ? "✓ خلّصت الذكر — " + g.action : "وبعدها: " + g.action}</div>
      <div style="display:flex;gap:8px;margin-top:8px">
        ${hit && !doneMap[g.id] ? `<button class="btn gold" data-act="${g.id}" style="padding:6px 12px;font-size:13px">تم ✔</button>` : ""}
        <button class="btn ghost" data-del="${g.id}" style="padding:6px 12px;font-size:13px">مسح</button>
      </div>
    </div>`;
  }).join("");
  box.querySelectorAll("[data-act]").forEach((el) => el.addEventListener("click", () => {
    goalsDoneToday()[el.dataset.act] = true; save(); renderGoals();
  }));
  box.querySelectorAll("[data-del]").forEach((el) => el.addEventListener("click", () => {
    S.goals = S.goals.filter((g) => g.id !== el.dataset.del); save(); renderGoals();
  }));
}

function addGoal() {
  const sel = document.getElementById("goal-dhikr");
  const tgt = parseInt(document.getElementById("goal-target").value, 10);
  const act = document.getElementById("goal-action").value.trim();
  if (!sel || !tgt || tgt < 1) return;
  S.goals.push({ id: "g" + Date.now(), dhikr: sel.value, target: tgt, action: act || "أكمل وردك" });
  save();
  renderGoals();
  document.getElementById("goal-action").value = "";
}

/* ---------------- init ---------------- */
function init() {
  load();
  renderDate();
  renderHome();
  renderMic();
  renderList();
  renderWird();
  renderLog();

  const sel = document.getElementById("goal-dhikr");
  sel.innerHTML = ADHKAR.map((d) => `<option value="${d.id}">${d.title}</option>`).join("");

  document.querySelectorAll(".tab").forEach((t) => t.addEventListener("click", () => switchView(t.dataset.view)));
  document.getElementById("go-mic").addEventListener("click", () => switchView("mic"));
  document.getElementById("mic-btn").addEventListener("click", () => { if (listening) stopListening(); else startListening(); });
  document.getElementById("mic-plus").addEventListener("click", () => addCount(S.current, 1));
  document.getElementById("mic-prev").addEventListener("click", () => stepDhikr(-1));
  document.getElementById("mic-next").addEventListener("click", () => stepDhikr(1));
  document.getElementById("mic-details").addEventListener("click", () => openDetail(S.current));

  document.getElementById("d-close").addEventListener("click", () => {
    const dlg = document.getElementById("detail");
    if (dlg.close) dlg.close(); else dlg.removeAttribute("open");
  });
  document.getElementById("d-count").addEventListener("click", () => { if (dialogId) addCount(dialogId, 1); });

  /* onboarding */
  document.getElementById("ob-start").addEventListener("click", () => openOnboard(1));
  document.getElementById("ob-next-1").addEventListener("click", () => {
    if (!obPick.length) obPick = DEFAULT_WIRD.slice();
    openOnboard(2);
  });
  document.querySelectorAll(".ob-freq-btn").forEach((b) => b.addEventListener("click", () => {
    S.settings.freq = b.dataset.freq === "daily" ? "daily" : Number(b.dataset.freq);
    markFreq(b.dataset.freq);
    save();
  }));
  document.getElementById("ob-daily-time").addEventListener("change", (e) => { S.settings.dailyTime = e.target.value; save(); });
  document.getElementById("ob-next-2").addEventListener("click", () => openOnboard(3));
  document.getElementById("ob-finish").addEventListener("click", finishOnboard);

  /* wird settings */
  document.querySelectorAll("#freq-seg button").forEach((b) => b.addEventListener("click", () => {
    S.settings.freq = b.dataset.freq === "daily" ? "daily" : Number(b.dataset.freq);
    S.lastPromptAt = Date.now();
    save();
    syncNativeSchedule();
    renderWird();
    renderHome();
  }));
  document.getElementById("daily-time").addEventListener("change", (e) => { S.settings.dailyTime = e.target.value; save(); syncNativeSchedule(); renderHome(); });
  const customAdd = document.getElementById("custom-add");
  if (customAdd) customAdd.addEventListener("click", () => {
    const inp = document.getElementById("custom-time");
    const v = String(inp.value || "").slice(0, 5);
    if (!/^\d{2}:\d{2}$/.test(v)) { try { inp.focus(); } catch (e) {} return; }
    const list = (S.settings.customTimes || []).filter((x) => x !== v);
    list.push(v);
    S.settings.customTimes = list.sort();
    save(); renderCustomTimes(); syncNativeSchedule(); renderHome();
  });
  document.getElementById("edit-wird").addEventListener("click", () => openOnboard(1));
  document.getElementById("goal-add").addEventListener("click", addGoal);

  /* notifications */
  const btn = document.getElementById("notify-btn");
  const note = document.getElementById("notify-note");
  if (!("Notification" in window)) {
    btn.textContent = "الإشعارات مش مدعومة في المتصفح ده";
  } else if (Notification.permission === "granted") {
    btn.textContent = "الإشعارات مفعّلة ✓";
  }
  btn.addEventListener("click", async () => {
    if (!("Notification" in window)) return;
    try {
      const p = await Notification.requestPermission();
      if (p === "granted") { btn.textContent = "الإشعارات مفعّلة ✓"; S.settings.notifyOn = true; save(); }
      else note.textContent = "الإذن مرفوض. فعّله من إعدادات المتصفح لو عايز إشعار برّه التطبيق.";
    } catch (e) { note.textContent = "المتصفح رفض طلب الإذن."; }
  });

  /* prompt + back overlays */
  document.getElementById("reminder-test").addEventListener("click", () => firePrompt("تجربة تذكير"));
  document.getElementById("p-later").addEventListener("click", hidePrompt);
  document.getElementById("p-start").addEventListener("click", () => {
    const id = document.getElementById("prompt-overlay").dataset.dhikr;
    hidePrompt();
    if (id) { S.current = id; save(); renderMic(); }
    switchView("mic");
    startListening();
  });
  document.getElementById("back-later").addEventListener("click", () => document.getElementById("back-overlay").classList.add("hidden"));
  document.getElementById("back-go").addEventListener("click", () => {
    document.getElementById("back-overlay").classList.add("hidden");
    switchView("wird");
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      save();
      if (listening) { try { rec.stop(); } catch (e) {} listening = false; }
      stopNoSleep();
    } else {
      if (wantListen) { keepAwake(); if (!listening) startListening(); }
      checkReminders();
    }
  });

  window.addEventListener("pagehide", save);
  window.addEventListener("pageshow", () => { if (wantListen) { keepAwake(); if (!listening) startListening(); } });
  window.addEventListener("focus", () => { if (wantListen && !listening) { keepAwake(); startListening(); } });
  /* أي لمسة على الشاشة محاولة تانية لتثبيتها (المتصفح بيسأل على لمسة) */
  ["pointerdown", "touchstart", "click"].forEach((ev) => {
    document.addEventListener(ev, () => { if (wantListen && !wakeLock) keepAwake(); }, { passive: true });
  });

  syncNativeSchedule();

  if (!S.onboarded) openOnboard(0);
  else { S.lastPromptAt = S.lastPromptAt || Date.now(); checkBack(); }

  setInterval(checkReminders, 30000);
  setTimeout(checkReminders, 3000);

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
  }
}

function stepDhikr(dir) {
  const list = wirdList();
  const i = list.findIndex((d) => d.id === S.current);
  const n = (i + dir + list.length) % list.length;
  S.current = list[n].id;
  save();
  renderMic();
}

document.addEventListener("DOMContentLoaded", init);
