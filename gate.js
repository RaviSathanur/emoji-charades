// HOST ACCESS GATE. host.js only loads after this passes.
//  - firebase mode: Google sign-in; the account must be on the server-side allow-list (see database.rules.json).
//    This is real access control: without an allow-listed account no game session can be created.
//  - local dev mode (no Firebase config): a light client-side password gate (NOT real security, dev only).
(() => {
  const $ = id => document.getElementById(id);
  async function unlock() {
    $("gateMsg").textContent = "Loading movies…";
    try { window.MOVIES = await ECTransport.catalog(); } // globals used by engine.js and host.js
    catch (e) { $("gateMsg").textContent = e.message; return; }
    window.WHYS = Object.fromEntries(MOVIES.map(x => [x.title, x.why || ""]));
    $("gateMsg").textContent = "";
    $("gate").classList.add("hidden");
    $("app").classList.remove("hidden");
    const s = document.createElement("script"); s.src = "host.js"; document.body.appendChild(s);
  }
  $("gate").classList.remove("hidden");

  if (ECTransport.mode === "firebase") {
    $("gateTitle").textContent = "🔒 Host sign-in";
    $("gateForm").classList.add("hidden");
    $("gateFb").classList.remove("hidden");
    $("gateNote").textContent = "Only authorised host accounts can create and run games.";
    $("gateGoogle").onclick = async () => {
      $("gateMsg").textContent = "Signing in…";
      try { await ECTransport.hostSignIn(); await unlock(); }
      catch (e) { $("gateMsg").textContent = e.message || "Sign-in failed."; }
    };
    return;
  }

  // ---- local dev mode: password gate ----
  const KEY = "ec_host_pw_v1";
  const hash = s => { // cyrb53 (works on plain http too)
    let h1 = 0xdeadbeef, h2 = 0x41c6ce57; s = "emoji-charades:" + s;
    for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677); }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
  };
  const stored = localStorage.getItem(KEY);
  if (stored && sessionStorage.getItem("ec_unlocked") === "1") return unlock();
  $("gateTitle").textContent = stored ? "🔒 Host password (dev mode)" : "🔒 Create a host password (dev mode)";
  $("gateConfirmRow").classList.toggle("hidden", !!stored);
  $("gateBtn").textContent = stored ? "Unlock" : "Save & continue";
  $("gateNote").textContent = "Local dev mode: this light password only keeps guests out of this browser. Real protection needs the Firebase setup (SETUP-FIREBASE.md).";
  $("gateForm").addEventListener("submit", e => {
    e.preventDefault();
    const pw = $("gatePw").value;
    const done = () => { sessionStorage.setItem("ec_unlocked", "1"); unlock(); };
    if (stored) { if (hash(pw) === stored) return done(); $("gateMsg").textContent = "Wrong password."; $("gatePw").value = ""; return; }
    if (pw.length < 4) { $("gateMsg").textContent = "Use at least 4 characters."; return; }
    if (pw !== $("gatePw2").value) { $("gateMsg").textContent = "Passwords don't match."; return; }
    localStorage.setItem(KEY, hash(pw)); done();
  });
})();
