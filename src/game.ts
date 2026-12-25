// PLAYER / TV page: join with a game code, then show the host's REDACTED public state. Read-only:
// this page has no way to control the game (the engine lives on the host page).
import { $, errorText, esc, input, showVersion } from "./dom";
import { renderHintsHtml, wireClipButtons } from "./hints-ui";
import { normPin } from "./share";
import { transport } from "./transport";
import type { PlayerInfo, PlayerSession, PublicState } from "./types";

const FILLER = ["🎬", "🍿", "🎭", "🎥", "⭐", "🎞️", "📽️", "🤩", "🎉", "💃", "🕺", "🎶", "🏆", "🎤"];
const TIPS = ["Huddle up with your team!", "Shout your answer out loud – the host decides who was first.", "Fewer hints used = more points.", "Clues can be the title OR the story/hook. Think both!", "No peeking at the host's screen 👀"];

let session: PlayerSession | null = null;
let me: PlayerInfo | null = null; // set once joined
let pub: PublicState = { phase: "idle" };
const show = (id: string) => document.querySelectorAll(".screen").forEach(s => s.classList.toggle("active", s.id === id));

let tip = 0;
setInterval(() => {
  if (!$("lobby").classList.contains("active")) return;
  $("fillerEmojis").textContent = FILLER.slice().sort(() => Math.random() - .5).slice(0, 5).join(" ");
  $("fillerTip").textContent = TIPS[tip++ % TIPS.length]!;
}, 3000);

// ---------- join ----------
const pin = input("pin");
async function enterPin() {
  $("joinMsg").textContent = "Connecting…";
  try {
    session = await transport.player(pin.value);
    session.onState(s => { pub = s; if (me) render(); else pickTeam(); });
  } catch (e) { $("joinMsg").textContent = errorText(e, "Could not join."); }
}

const selectedTeam = () => document.querySelector<HTMLInputElement>("input[name=team]:checked")?.value;
function pickTeam() {
  const names = pub.names ?? [], chosen = selectedTeam() ?? "0"; // keep the choice when the host's state updates
  const option = (value: number, label: string) =>
    `<label><input type="radio" name="team" value="${value}" ${String(value) === chosen ? "checked" : ""}> ${label}</label>`;
  $("teamPick").innerHTML = names.map((n, i) => option(i, esc(n))).join("") + option(-1, "📺 I'm the big screen / just watching");
  show("joinName");
}

$("joinBtn").onclick = async () => {
  if (!session) return;
  const team = +(selectedTeam() ?? -1);
  const name = input("nick").value.trim().slice(0, 20) || (team < 0 ? "Screen" : "Player");
  try {
    await session.join({ name, team });
    me = { name, team };
    $("youAre").textContent = team >= 0 ? `You're ${name} on ${pub.names?.[team] ?? "your team"}` : "You're watching";
    render();
  } catch (e) { $("joinMsg2").textContent = errorText(e, "Could not join."); }
};

// ---------- render (from public state only) ----------
function render() {
  const p = pub;
  if (p.phase === "idle") return show("lobby");
  const score = (i: number) => p.scores?.[i] ?? 0;
  if (p.phase === "final") {
    const r = p.names.map((n, i) => ({ n, s: score(i) })).sort((a, b) => b.s - a.s);
    const w = r.filter(x => x.s === r[0]!.s).map(x => x.n);
    $("winner").textContent = w.length > 1 ? `Tie: ${w.join(" & ")}!` : `${w[0]} wins! 🎉`;
    $("board").innerHTML = r.map(x => `<li>${esc(x.n)} — ${x.s} pts</li>`).join("");
    return show("final");
  }
  show("game");
  const playing = p.phase === "playing", left = p.secs - p.elapsed;
  $("scoreStrip").innerHTML = p.names.map((n, i) => `<div class="chip${p.winner === i ? " win" : ""}${me?.team === i ? " mine" : ""}"><span>${esc(n)}</span><b>${score(i)}</b></div>`).join("");
  const unit = p.kind === "song" ? "Song" : "Movie";
  $("roundInfo").textContent = `${unit} ${p.round} of ${p.rounds}` + (p.single ? ` · ${p.single}` : "");
  $("barFill").style.width = (playing ? left / p.secs * 100 : p.phase === "ready" ? 100 : 0) + "%";
  $("timeLeft").textContent = playing ? (left > 0 ? `${left}s` : "⏰ Time's up!") : "";
  $("phaseLabel").textContent = p.phase === "ready" ? "Get ready…" : playing ? (left > 0 ? "Shout your guess!" : "Waiting for host…") : "";
  $("ptsNow").textContent = playing ? `${p.pts} pts` : "";
  $("emojis").textContent = p.phase === "ready" ? "🎬 ❓ 🍿" : (p.emojis ?? []).join(" ");
  $("hints").innerHTML = renderHintsHtml(p.hints ?? []);
  wireClipButtons($("hints"));
  $("resultBox").innerHTML = p.phase === "result"
    ? (p.winner < 0 ? "⏰ Nobody got it!" : `🎉 ${esc(p.names[p.winner])} +${p.won}`) + `<div class="ans">${esc(p.title)}</div>` : "";
}

showVersion();
$("pinBtn").onclick = enterPin;
pin.addEventListener("keydown", e => { if (e.key === "Enter") void enterPin(); });
pin.value = normPin(new URLSearchParams(location.search).get("pin")).slice(0, 4);
if (pin.value.length === 4) void enterPin(); // opened from a shared link
