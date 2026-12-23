// TRANSPORT: how the host page talks to players/TV screens.
//  - "local"    (no firebase-config.js values): BroadcastChannel, same browser only. DEV MODE, host is
//                protected only by the light password gate in gate.js.
//  - "firebase" (firebase-config.js filled in): Firebase Auth + Realtime Database. Hosts must sign in with
//                Google AND be on the allow-list (enforced by database.rules.json on the server). Players join
//                anonymously with a 4-character game code and can only READ the redacted public state.
// API
//   ECTransport.mode
//   ECTransport.hostSignIn()           -> email   (firebase mode only; throws if not an allowed host)
//   ECTransport.catalog()              -> [movies]  (host only; call after hostSignIn)
//   ECTransport.host()                 -> { pin, publish(pub), onPlayers(cb(list)), close() }
//   ECTransport.player(pin)            -> { onState(cb(pub)), join({name, team}), close() }   (throws if PIN unknown)
(() => {
  const CFG = window.FIREBASE_CONFIG && window.FIREBASE_CONFIG.apiKey ? window.FIREBASE_CONFIG : null;
  const mode = CFG ? "firebase" : "local";
  // 4-character game code from an unambiguous alphabet (no I, O, 0, 1): 32^4 = about 1M combinations
const ALPHA = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const rnd = () => Array.from({ length: 4 }, () => ALPHA[Math.floor(Math.random() * ALPHA.length)]).join("");
  const normPin = p => String(p || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const uid = () => Math.random().toString(36).slice(2, 10);

  // ---------------- local (BroadcastChannel) ----------------
  const local = {
    async host() {
      const pin = rnd(), ch = new BroadcastChannel("ec-" + pin);
      let last = { phase: "idle" }; const players = {}; let cb = () => {};
      const out = () => cb(Object.entries(players).map(([id, p]) => ({ id, ...p })));
      ch.onmessage = e => {
        const m = e.data; if (!m) return;
        if (m.kind === "hello") ch.postMessage({ kind: "state", s: last });
        if (m.kind === "join") { players[m.id] = { name: String(m.name || "").slice(0, 20), team: +m.team }; out(); }
      };
      return {
        pin,
        publish(p) { last = p; ch.postMessage({ kind: "state", s: p }); },
        onPlayers(f) { cb = f; out(); },
        close() { ch.close(); },
      };
    },
    async player(pin) {
      pin = normPin(pin);
      const ch = new BroadcastChannel("ec-" + pin); let cb = () => {}, got = false;
      ch.onmessage = e => { if (e.data && e.data.kind === "state") { got = true; cb(e.data.s); } };
      ch.postMessage({ kind: "hello" });
      await new Promise(r => setTimeout(r, 1200));
      if (!got) { ch.close(); throw new Error("Game not found. Check the PIN."); }
      return {
        onState(f) { cb = f; ch.postMessage({ kind: "hello" }); },
        join(p) { ch.postMessage({ kind: "join", id: uid(), name: p.name, team: p.team }); },
        close() { ch.close(); },
      };
    },
    async hostSignIn() { return "local"; },
    async catalog() { // gitignored file, so this only works on a machine that has the private folder
      const r = await fetch("private/catalog.json", { cache: "no-store" }).catch(() => null);
      if (!r || !r.ok) throw new Error("private/catalog.json not found. Run: node tools/build-catalog.js (and use a local web server).");
      return (await r.json()).movies;
    },
  };

  // ---------------- firebase ----------------
  let fb = null;
  async function fbInit() {
    if (fb) return fb;
    const V = "10.12.2", base = `https://www.gstatic.com/firebasejs/${V}/`;
    const [A, Au, D] = await Promise.all([import(base + "firebase-app.js"), import(base + "firebase-auth.js"), import(base + "firebase-database.js")]);
    const app = A.initializeApp(CFG);
    fb = { A, Au, D, auth: Au.getAuth(app), db: D.getDatabase(app) };
    return fb;
  }
  const emailKey = e => e.toLowerCase().replace(/\./g, ",");
  const firebase = {
    async hostSignIn() {
      const { Au, D, auth, db } = await fbInit();
      await auth.authStateReady();
      let user = auth.currentUser && !auth.currentUser.isAnonymous ? auth.currentUser : null;
      if (!user) user = (await Au.signInWithPopup(auth, new Au.GoogleAuthProvider())).user;
      const ok = await D.get(D.ref(db, "allowedHosts/" + emailKey(user.email))).then(s => s.val() === true).catch(() => false);
      if (!ok) { await Au.signOut(auth); throw new Error("This Google account is not an authorised host."); }
      return user.email;
    },
    async catalog() { // readable by allow-listed hosts only (database.rules.json)
      const { D, db } = await fbInit();
      let s;
      try { s = await D.get(D.ref(db, "catalog/movies")); }
      catch (e) { throw new Error("Could not load the movie list. Are the latest database rules published? (" + e.message + ")"); }
      const list = Object.values(s.val() || {});
      if (!list.length) throw new Error("The movie list is empty. Import private/catalog.json at /catalog in Firebase.");
      return list;
    },
    async host() {
      const { D, auth, db } = await fbInit();
      let pin;
      for (let i = 0; i < 20; i++) { // find a free PIN
        pin = rnd();
        if (!(await D.get(D.ref(db, `games/${pin}/hostUid`))).exists()) break;
      }
      await D.set(D.ref(db, `games/${pin}/hostUid`), auth.currentUser.uid);
      return {
        pin,
        publish: p => D.set(D.ref(db, `games/${pin}/pub`), p),
        onPlayers(cb) { D.onValue(D.ref(db, `games/${pin}/players`), s => { const v = s.val() || {}; cb(Object.entries(v).map(([id, p]) => ({ id, ...p }))); }); },
        close() { return D.remove(D.ref(db, `games/${pin}`)); },
      };
    },
    async player(pin) {
      const { Au, D, auth, db } = await fbInit();
      pin = normPin(pin);
      if (!/^[A-HJ-NP-Z2-9]{4}$/.test(pin)) throw new Error("The code is 4 letters/numbers.");
      await auth.authStateReady();
      if (!auth.currentUser) await Au.signInAnonymously(auth);
      if (!(await D.get(D.ref(db, `games/${pin}/hostUid`))).exists()) throw new Error("Game not found. Check the PIN.");
      return {
        onState(cb) { D.onValue(D.ref(db, `games/${pin}/pub`), s => cb(s.val() || { phase: "idle" })); },
        join(p) { return D.set(D.ref(db, `games/${pin}/players/${auth.currentUser.uid}`), { name: p.name, team: p.team }); },
        close() {},
      };
    },
  };

  window.ECTransport = { mode, ...(mode === "firebase" ? firebase : local) };
})();
