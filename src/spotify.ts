// Spotify Connect control for music-mode intros. Nothing is downloaded or recorded: the host's Spotify
// app (any device, incl. iPhone) plays the real track from 0:00 and we pause it after INTRO_SECS.
// Auth: Authorization Code + PKCE (no client secret). Needs Spotify Premium on the host account.
// Register EVERY redirect URI you host from in the Spotify developer dashboard (exact match):
//   http://127.0.0.1:5173/host.html
//   https://ravisathanur.github.io/emoji-charades/host.html
// Note: Spotify rejects "localhost" — use 127.0.0.1 for local, https for production.
export const SPOTIFY_CLIENT_ID = "3d17db1f83664023be8966dfe5a345fd";
export const INTRO_SECS = 30;

const SCOPES = "user-read-playback-state user-modify-playback-state";
const AUTH = "https://accounts.spotify.com/authorize";
const TOKEN = "https://accounts.spotify.com/api/token";
const API = "https://api.spotify.com/v1";
const K = { tok: "ec_spotify_tok", ver: "ec_spotify_verifier", state: "ec_spotify_state", dev: "ec_spotify_device", tracks: "ec_spotify_tracks" };

interface Tokens { access: string; refresh: string; exp: number }
export interface SpotifyDevice { id: string; name: string; type: string; is_active: boolean }
interface TrackItem { uri: string; name: string; artists: Array<{ name: string }> }

export class SpotifyError extends Error {
  constructor(message: string, readonly status = 0) { super(message); }
}

/** Canonical host-panel URL for Spotify (matches dashboard entries even if opened as /host). */
export function redirectUri(): string {
  let path = location.pathname.replace(/\/+$/, "") || "/";
  if (path.endsWith("/host")) path += ".html";
  return location.origin + path;
}

const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const randomString = (n: number) => b64url(crypto.getRandomValues(new Uint8Array(n)));
export async function challengeFor(verifier: string): Promise<string> {
  return b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
}

function readTokens(): Tokens | null {
  try { return JSON.parse(localStorage.getItem(K.tok) ?? "null"); } catch { return null; }
}
export const isConnected = () => !!readTokens();
export function disconnect() { localStorage.removeItem(K.tok); localStorage.removeItem(K.dev); stopTimer(); }

export const getDevice = () => localStorage.getItem(K.dev);
export function setDevice(id: string | null) { id ? localStorage.setItem(K.dev, id) : localStorage.removeItem(K.dev); }

export async function login(): Promise<void> {
  if (location.hostname === "localhost") throw new SpotifyError("Spotify does not allow “localhost”. Open this page at http://127.0.0.1:" + location.port + location.pathname);
  if (!crypto.subtle) throw new SpotifyError("Spotify login needs a secure page (https or 127.0.0.1).");
  const verifier = randomString(64), state = randomString(16);
  sessionStorage.setItem(K.ver, verifier);
  sessionStorage.setItem(K.state, state);
  const q = new URLSearchParams({
    response_type: "code", client_id: SPOTIFY_CLIENT_ID, scope: SCOPES, redirect_uri: redirectUri(),
    code_challenge_method: "S256", code_challenge: await challengeFor(verifier), state,
  });
  location.assign(`${AUTH}?${q}`);
}

async function tokenRequest(body: Record<string, string>): Promise<Tokens> {
  const r = await fetch(TOKEN, {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: SPOTIFY_CLIENT_ID, ...body }),
  });
  const j = await r.json().catch(() => ({})) as { access_token?: string; refresh_token?: string; expires_in?: number; error_description?: string };
  if (!r.ok || !j.access_token) throw new SpotifyError(j.error_description || "Spotify login failed", r.status);
  const old = readTokens();
  return { access: j.access_token, refresh: j.refresh_token ?? old?.refresh ?? "", exp: Date.now() + (j.expires_in ?? 3600) * 1000 };
}

let loginResult: Promise<string | null> | undefined;
/** Finish the redirect back from Spotify (?code=…). Safe to call repeatedly; returns an error message or null. */
export function completeLogin(): Promise<string | null> {
  return (loginResult ??= (async () => {
    const p = new URLSearchParams(location.search);
    if (!p.has("code") && !p.has("error")) return null;
    const clean = () => history.replaceState(null, "", location.pathname + location.hash);
    const state = sessionStorage.getItem(K.state), verifier = sessionStorage.getItem(K.ver);
    sessionStorage.removeItem(K.state); sessionStorage.removeItem(K.ver);
    try {
      if (p.get("error")) throw new SpotifyError(p.get("error") === "access_denied" ? "Spotify login was cancelled." : "Spotify error: " + p.get("error"));
      if (!verifier || !state || p.get("state") !== state) throw new SpotifyError("Spotify login expired. Try Connect again.");
      localStorage.setItem(K.tok, JSON.stringify(await tokenRequest({
        grant_type: "authorization_code", code: p.get("code")!, redirect_uri: redirectUri(), code_verifier: verifier,
      })));
      return null;
    } catch (e) {
      return e instanceof Error ? e.message : "Spotify login failed";
    } finally { clean(); }
  })());
}

async function accessToken(force = false): Promise<string> {
  const t = readTokens();
  if (!t) throw new SpotifyError("Spotify is not connected.", 401);
  if (!force && t.exp - 30_000 > Date.now()) return t.access;
  try {
    const next = await tokenRequest({ grant_type: "refresh_token", refresh_token: t.refresh });
    localStorage.setItem(K.tok, JSON.stringify(next));
    return next.access;
  } catch (e) {
    localStorage.removeItem(K.tok);
    throw e;
  }
}

async function api<T = unknown>(path: string, init: RequestInit = {}, retried = false): Promise<T | null> {
  const r = await fetch(API + path, {
    ...init,
    headers: { Authorization: `Bearer ${await accessToken(retried)}`, ...(init.body ? { "Content-Type": "application/json" } : {}) },
  });
  if (r.status === 401 && !retried) return api<T>(path, init, true);
  if (r.status === 204 || r.status === 202) return null;
  const j = await r.json().catch(() => null) as { error?: { message?: string; reason?: string } } | null;
  if (!r.ok) {
    const reason = j?.error?.reason, msg = j?.error?.message ?? `Spotify error ${r.status}`;
    throw new SpotifyError(
      reason === "PREMIUM_REQUIRED" ? "Spotify Premium is required on the host account."
        : reason === "NO_ACTIVE_DEVICE" || r.status === 404 ? "No Spotify device found. Open the Spotify app on your phone/PC, then pick it in the list."
        : r.status === 403 ? `Spotify refused (${msg}). Is this account added to the app's allowed users?`
        : msg, r.status);
  }
  return j as T;
}

export async function listDevices(): Promise<SpotifyDevice[]> {
  return (await api<{ devices: SpotifyDevice[] }>("/me/player/devices"))?.devices ?? [];
}

const norm = (s: string) => s.toLowerCase().replace(/\(.*?\)|\[.*?\]|-.*$/g, "").replace(/[^a-z0-9]+/g, " ").trim();
/** Choose the original studio track: exact-ish title and artist match, not live/remix/karaoke. */
export function pickTrack(items: TrackItem[], title: string, artist: string): string | null {
  const bad = /live|remix|karaoke|cover|instrumental|tribute|acoustic/i;
  const a = norm(artist).split(" ")[0] ?? "";
  const ok = items.filter(i => norm(i.name) === norm(title) && i.artists.some(x => norm(x.name).includes(a)));
  return (ok.find(i => !bad.test(i.name)) ?? ok[0] ?? null)?.uri ?? null;
}

export async function findTrack(title: string, artist: string): Promise<string | null> {
  const cache = JSON.parse(localStorage.getItem(K.tracks) ?? "{}") as Record<string, string>;
  const key = `${title}|${artist}`;
  if (cache[key]) return cache[key]!;
  for (const q of [`track:${title} artist:${artist}`, `${title} ${artist}`]) {
    const res = await api<{ tracks: { items: TrackItem[] } }>(`/search?${new URLSearchParams({ q, type: "track", limit: "10" })}`);
    const uri = pickTrack(res?.tracks.items ?? [], title, artist);
    if (uri) {
      cache[key] = uri;
      localStorage.setItem(K.tracks, JSON.stringify(cache));
      return uri;
    }
  }
  return null;
}

let stopAt: ReturnType<typeof setTimeout> | undefined;
let playing = false;
function stopTimer() { if (stopAt !== undefined) clearTimeout(stopAt); stopAt = undefined; playing = false; }
export const isIntroPlaying = () => playing;

/** Play the track from 0:00 on the chosen device and pause after `secs`. Restarts if already playing. */
export async function playIntro(title: string, artist: string, deviceId: string, secs = INTRO_SECS): Promise<void> {
  const uri = await findTrack(title, artist);
  if (!uri) throw new SpotifyError(`Couldn't find “${title}” on Spotify.`);
  stopTimer();
  await api(`/me/player/play?${new URLSearchParams({ device_id: deviceId })}`, {
    method: "PUT", body: JSON.stringify({ uris: [uri], position_ms: 0 }),
  });
  playing = true;
  stopAt = setTimeout(() => void stopIntro(deviceId), secs * 1000);
}

export async function stopIntro(deviceId = getDevice()): Promise<void> {
  const was = playing;
  stopTimer();
  if (!was || !deviceId) return;
  try { await api(`/me/player/pause?${new URLSearchParams({ device_id: deviceId })}`, { method: "PUT" }); } catch { /* already paused */ }
}
