// TRANSPORT: how the host page talks to players/TV screens.
//  - "local"    (empty firebase-config.ts): BroadcastChannel, same browser only. DEV MODE.
//  - "firebase": Firebase Auth + Realtime Database. Hosts sign in with Google AND must be on the allow-list
//    (enforced on the server by database.rules.json). Players join anonymously with a 4-character game code
//    and can only READ the redacted public state.
import { FIREBASE_CONFIG } from "./firebase-config";
import { errorText } from "./dom";
import { normPin } from "./share";
import type { Movie, Player, PlayerInfo, PublicState, Transport } from "./types";

// Unambiguous alphabet (no I, O, 0, 1): 32^4 = about 1M combinations
const ALPHA = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const randomPin = () => Array.from({ length: 4 }, () => ALPHA[Math.floor(Math.random() * ALPHA.length)]).join("");
const NOT_FOUND = "Game not found. Check the code.";

type LocalMessage =
  | { kind: "hello" }
  | { kind: "state"; s: PublicState }
  | { kind: "join"; id: string; name: string; team: number };

export const local: Transport = {
  mode: "local",
  async hostSignIn() { return "local"; },
  async catalog() { // gitignored file, so this only works on a machine that has the private folder
    const r = await fetch("private/catalog.json", { cache: "no-store" }).catch(() => null);
    if (!r?.ok) throw new Error("private/catalog.json not found. Run: npm run catalog");
    return ((await r.json()) as { movies: Movie[] }).movies;
  },
  async host() {
    const pin = randomPin(), ch = new BroadcastChannel("ec-" + pin);
    let last: PublicState = { phase: "idle" };
    const players = new Map<string, PlayerInfo>();
    let cb: (players: Player[]) => void = () => {};
    const out = () => cb([...players].map(([id, p]) => ({ id, ...p })));
    const send = (m: LocalMessage) => ch.postMessage(m);
    ch.onmessage = (e: MessageEvent<LocalMessage>) => {
      const m = e.data;
      if (m.kind === "hello") send({ kind: "state", s: last });
      if (m.kind === "join") { players.set(m.id, { name: m.name.slice(0, 20), team: m.team }); out(); }
    };
    return {
      pin,
      publish(s) { last = s; send({ kind: "state", s }); },
      onPlayers(f) { cb = f; out(); },
      close() { ch.close(); },
    };
  },
  async player(rawPin) {
    const ch = new BroadcastChannel("ec-" + normPin(rawPin));
    const send = (m: LocalMessage) => ch.postMessage(m);
    let cb: (s: PublicState) => void = () => {}, got = false;
    ch.onmessage = (e: MessageEvent<LocalMessage>) => { if (e.data.kind === "state") { got = true; cb(e.data.s); } };
    send({ kind: "hello" });
    await new Promise(r => setTimeout(r, 1200));
    if (!got) { ch.close(); throw new Error(NOT_FOUND); }
    return {
      onState(f) { cb = f; send({ kind: "hello" }); },
      join(p) { send({ kind: "join", id: Math.random().toString(36).slice(2, 10), ...p }); },
      close() { ch.close(); },
    };
  },
};

async function connect() {
  const [A, Au, D] = await Promise.all([import("firebase/app"), import("firebase/auth"), import("firebase/database")]);
  const app = A.initializeApp(FIREBASE_CONFIG);
  const c = { Au, D, auth: Au.getAuth(app), db: D.getDatabase(app) };
  ready = c;
  return c;
}
let ready: Awaited<ReturnType<typeof connect>> | null = null;
let connection: ReturnType<typeof connect> | undefined;
const fb = () => {
  connection ??= connect().catch(e => { connection = undefined; throw e; });
  return connection;
};
const emailKey = (e: string) => e.toLowerCase().replace(/\./g, ",");

async function verifyHost(c: Awaited<ReturnType<typeof connect>>, email: string) {
  const ok = await c.D.get(c.D.ref(c.db, "allowedHosts/" + emailKey(email))).then(s => s.val() === true).catch(() => false);
  if (!ok) { await c.Au.signOut(c.auth); throw new Error("This Google account is not an authorised host."); }
  return email;
}

const firebase: Transport = {
  mode: "firebase",
  async resumeHostSignIn() {
    const c = await fb();
    await c.Au.getRedirectResult(c.auth).catch(() => null);
    await c.auth.authStateReady();
    const user = c.auth.currentUser && !c.auth.currentUser.isAnonymous ? c.auth.currentUser : null;
    return user ? verifyHost(c, user.email ?? "") : null;
  },
  hostSignIn() {
    // Call signInWithPopup synchronously when Firebase is already loaded so Safari keeps the tap gesture.
    if (ready) {
      const c = ready;
      const existing = c.auth.currentUser && !c.auth.currentUser.isAnonymous ? c.auth.currentUser : null;
      if (existing) return verifyHost(c, existing.email ?? "");
      const provider = new c.Au.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: "select_account" });
      return c.Au.signInWithPopup(c.auth, provider).then(
        r => verifyHost(c, r.user.email ?? ""),
        async e => {
          const code = (e as { code?: string }).code ?? "";
          if (code === "auth/popup-blocked" || code === "auth/cancelled-popup-request") {
            await c.Au.signInWithRedirect(c.auth, provider);
            throw new Error("Redirecting to Google to sign in…");
          }
          throw e;
        },
      );
    }
    return fb().then(async c => {
      await c.auth.authStateReady();
      const existing = c.auth.currentUser && !c.auth.currentUser.isAnonymous ? c.auth.currentUser : null;
      if (existing) return verifyHost(c, existing.email ?? "");
      const provider = new c.Au.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: "select_account" });
      try {
        return await verifyHost(c, (await c.Au.signInWithPopup(c.auth, provider)).user.email ?? "");
      } catch (e) {
        const code = (e as { code?: string }).code ?? "";
        if (code === "auth/popup-blocked" || code === "auth/cancelled-popup-request") {
          await c.Au.signInWithRedirect(c.auth, provider);
          throw new Error("Redirecting to Google to sign in…");
        }
        throw e;
      }
    });
  },
  async catalog() { // readable by allow-listed hosts only (database.rules.json)
    const { D, db } = await fb();
    let value: unknown;
    try { value = (await D.get(D.ref(db, "catalog/movies"))).val(); }
    catch (e) { throw new Error(`Could not load the movie list. Are the latest database rules published? (${errorText(e, "unknown error")})`); }
    const list = Object.values((value ?? {}) as Record<string, Movie>);
    if (!list.length) throw new Error("The movie list is empty. Import private/catalog.json at /catalog in Firebase.");
    return list;
  },
  async host() {
    const { D, auth, db } = await fb();
    if (!auth.currentUser) throw new Error("Not signed in.");
    let pin = randomPin();
    for (let i = 0; i < 20 && (await D.get(D.ref(db, `games/${pin}/hostUid`))).exists(); i++) pin = randomPin();
    await D.set(D.ref(db, `games/${pin}/hostUid`), auth.currentUser.uid);
    return {
      pin,
      publish: s => D.set(D.ref(db, `games/${pin}/pub`), s),
      onPlayers(cb) {
        D.onValue(D.ref(db, `games/${pin}/players`), s => {
          const v = (s.val() ?? {}) as Record<string, PlayerInfo>;
          cb(Object.entries(v).map(([id, p]) => ({ id, ...p })));
        });
      },
      close: () => D.remove(D.ref(db, `games/${pin}`)),
    };
  },
  async player(rawPin) {
    const pin = normPin(rawPin);
    if (!/^[A-HJ-NP-Z2-9]{4}$/.test(pin)) throw new Error("The code is 4 letters/numbers.");
    const { Au, D, auth, db } = await fb();
    await auth.authStateReady();
    const user = auth.currentUser ?? (await Au.signInAnonymously(auth)).user;
    if (!(await D.get(D.ref(db, `games/${pin}/hostUid`))).exists()) throw new Error(NOT_FOUND);
    return {
      onState(cb) { D.onValue(D.ref(db, `games/${pin}/pub`), s => cb((s.val() as PublicState | null) ?? { phase: "idle" })); },
      join: p => D.set(D.ref(db, `games/${pin}/players/${user.uid}`), { name: p.name, team: p.team }),
      close() {},
    };
  },
};

export const transport: Transport = FIREBASE_CONFIG.apiKey ? firebase : local;

// Start loading Firebase right away, so tapping "Sign in" opens the popup immediately
// (Safari blocks popups that are not tied to a fresh tap).
if (transport.mode === "firebase") void fb().catch(() => {});
