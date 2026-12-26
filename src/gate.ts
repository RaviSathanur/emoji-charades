// HOST ACCESS GATE (entry point of host.html). The host panel only starts after this passes.
//  - firebase mode: Google sign-in; the account must be on the server-side allow-list (database.rules.json).
//  - local dev mode (no Firebase config): a light client-side password gate (NOT real security).
import { $, button, errorText, input, showVersion } from "./dom";
import { startHost } from "./host";
import { completeLogin } from "./spotify";
import { transport } from "./transport";

void completeLogin(); // finish a Spotify redirect (?code=…) right away; the panel reads the result

const say = (text: string) => { $("gateMsg").textContent = text; };

async function unlock() {
  say("Loading catalog…");
  try {
    const catalog = await transport.catalog();
    say("");
    $("gate").classList.add("hidden");
    $("app").classList.remove("hidden");
    await startHost(catalog, transport);
  } catch (e) { say(errorText(e, "Could not load the catalog.")); }
}

function firebaseGate() {
  $("gateTitle").textContent = "🔒 Host sign-in";
  $("gateForm").classList.add("hidden");
  $("gateFb").classList.remove("hidden");
  $("gateNote").textContent = "Only authorised host accounts can create and run games.";
  const btn = button("gateGoogle");
  btn.onclick = async () => {
    say("Signing in…");
    btn.disabled = true;
    try { await transport.hostSignIn(); await unlock(); }
    catch (e) { say(errorText(e, "Sign-in failed.")); }
    finally { btn.disabled = false; }
  };
  // Resume automatically if already signed in or returning from a Google redirect.
  void (async () => {
    try {
      const email = await transport.resumeHostSignIn?.();
      if (email) await unlock();
    } catch (e) { say(errorText(e, "Sign-in failed.")); }
  })();
}

function hash(text: string) { // cyrb53 (works on plain http too)
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  const s = "emoji-charades:" + text;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
}

function localGate() {
  const KEY = "ec_host_pw_v1";
  const stored = localStorage.getItem(KEY);
  if (stored && sessionStorage.getItem("ec_unlocked") === "1") { void unlock(); return; }
  $("gateTitle").textContent = stored ? "🔒 Host password (dev mode)" : "🔒 Create a host password (dev mode)";
  $("gateConfirmRow").classList.toggle("hidden", !!stored);
  $("gateBtn").textContent = stored ? "Unlock" : "Save & continue";
  $("gateNote").textContent = "Local dev mode: this light password only keeps guests out of this browser. Real protection needs the Firebase setup (SETUP-FIREBASE.md).";
  $("gateForm").addEventListener("submit", e => {
    e.preventDefault();
    const pw = input("gatePw").value;
    if (stored) {
      if (hash(pw) !== stored) { say("Wrong password."); input("gatePw").value = ""; return; }
    } else {
      if (pw.length < 4) return say("Use at least 4 characters.");
      if (pw !== input("gatePw2").value) return say("Passwords don't match.");
      localStorage.setItem(KEY, hash(pw));
    }
    sessionStorage.setItem("ec_unlocked", "1");
    void unlock();
  });
}

showVersion();
$("gate").classList.remove("hidden");
if (transport.mode === "firebase") firebaseGate();
else localGate();
