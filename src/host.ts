// HOST panel: runs the game engine (single authority), shows the private view (answers, all hints,
// why-notes) and publishes only the REDACTED public state to players/TV through the transport.
import { $, button, errorText, esc, input, select } from "./dom";
import { createEngine } from "./engine";
import { copyFrom, joinLink, shortLink, siteUrl } from "./share";
import type { HostSession, HostState, Lobby, Movie, Player, Transport } from "./types";

const INDS = ["Bollywood", "Hollywood", "Tollywood", "Kollywood", "Mollywood", "Sandalwood"];
const DEFAULT_NAMES = ["Team Masala", "Team Chai", "Team Biryani", "Team Samosa"];
const clampSecs = (value: string) => Math.min(600, Math.max(10, Math.round(+value) || 90));

export async function startHost(movies: Movie[], transport: Transport) {
  const teams = DEFAULT_NAMES.slice(0, 2);
  let builtFor = "", players: Player[] = [];

  let session: HostSession;
  try { session = await transport.host(); }
  catch (e) { $("pinBar").textContent = "Could not start a session: " + errorText(e, "unknown error"); return; }

  const engine = createEngine(movies, () => { render(engine.snap()); publish(); });
  const teamNames = () => teams.map((n, i) => n.trim() || DEFAULT_NAMES[i]!);
  const publish = () => void session.publish(engine.active ? engine.pub() : { phase: "idle", names: teamNames() });

  // ---------- session + sharing ----------
  const link = input("shareUrl");
  link.onclick = () => link.select();
  $("joinUrl").textContent = siteUrl(location.href);
  $("modeTag").textContent = transport.mode === "firebase" ? "secure online mode" : "local dev mode (same browser only)";
  const fullLink = () => joinLink(location.href, session.pin);
  const defaultLink = () => shortLink(location.href, session.pin) ?? fullLink();
  function showSession() {
    link.value = defaultLink();
    $("copyFullBtn").classList.toggle("hidden", link.value === fullLink());
    $("pin").textContent = session.pin;
    $("shareMsg").textContent = "";
  }
  function wireSession() {
    session.onPlayers(list => { players = list; renderPlayers(); });
  }
  const copyLink = async (url: string) => {
    link.value = url;
    const ok = await copyFrom(link);
    $("shareMsg").textContent = ok ? "✅ Link copied!" : "Copying is blocked here. The link is selected: press Ctrl+C.";
  };
  button("copyLinkBtn").onclick = () => copyLink(defaultLink());
  button("copyFullBtn").onclick = () => copyLink(fullLink()); // backup if TinyURL is down
  // Fresh game, new code — replaces the old session in place, so no reload and no sign-in again.
  const createBtn = button("createGameBtn");
  createBtn.onclick = async () => {
    const prompt = !engine.active && !players.length
      ? "Start a brand-new game with a new code?"
      : "Start a brand-new game with a new code? The current game ends and players in the current lobby are disconnected.";
    if (!confirm(prompt)) return;
    createBtn.disabled = true;
    const old = session;
    try { session = await transport.host(); }
    catch (e) {
      $("shareMsg").textContent = "Could not create a new game: " + errorText(e, "unknown error");
      createBtn.disabled = false;
      return;
    }
    players = []; builtFor = "";
    engine.reset(); // back to setup; publishes the lobby state to the new room
    wireSession(); showSession(); renderPlayers(); publish();
    try { await old.close(); } catch { /* the old room may already be gone */ }
    createBtn.disabled = false;
  };
  window.addEventListener("beforeunload", () => void session.close());
  showSession();

  function renderPlayers() {
    const s = engine.snap();
    const names = s.phase === "idle" ? teamNames() : s.names;
    const row = (label: string, list: Player[]) =>
      `<div><b>${esc(label)}</b> (${list.length}): ${esc(list.map(p => p.name || "screen").join(", ") || "-")}</div>`;
    const watchers = players.filter(p => !names[p.team]);
    $("pcount").textContent = String(players.length);
    $("roster").innerHTML = names.map((n, i) => row(n, players.filter(p => p.team === i))).join("")
      + (watchers.length ? row("Watching", watchers) : "");
  }

  // ---------- setup ----------
  function teamsChanged() { publish(); renderPlayers(); }
  function renderTeams() {
    $("teams").innerHTML = "";
    teams.forEach((n, i) => {
      const inp = document.createElement("input");
      inp.value = n; inp.maxLength = 20;
      inp.oninput = () => { teams[i] = inp.value; teamsChanged(); };
      $("teams").appendChild(inp);
    });
  }
  $("addTeam").onclick = () => { if (teams.length < 4) { teams.push(DEFAULT_NAMES[teams.length]!); renderTeams(); teamsChanged(); } };
  $("delTeam").onclick = () => { if (teams.length > 2) { teams.pop(); renderTeams(); teamsChanged(); } };
  $("inds").innerHTML = INDS.map(ind => `<label><input type="checkbox" value="${ind}" checked> ${ind}</label>`).join("");

  const selInds = () => [...document.querySelectorAll<HTMLInputElement>("#inds input:checked")].map(c => c.value);
  function updateWarn() {
    const inds = selInds(), diff = +select("diff").value, need = +select("rounds").value;
    const n = movies.filter(x => inds.includes(x.industry) && x.diff <= diff).length, ok = n >= need;
    $("warn").textContent = ok ? `${n} movies in the pool.` : `Only ${n} movies match, need ${need}. Pick more industries/difficulty or fewer movies.`;
    $("warn").style.color = ok ? "var(--ok)" : "";
    return ok;
  }
  for (const id of ["diff", "inds", "rounds"]) $(id).addEventListener("change", updateWarn);
  const secs = input("secs"), liveSecs = input("liveSecs");
  secs.addEventListener("change", () => { secs.value = String(clampSecs(secs.value)); });
  $("start").onclick = () => {
    if (!updateWarn()) return;
    secs.value = String(clampSecs(secs.value));
    engine.newGame({
      names: teamNames(), secs: +secs.value, hard: input("hard").checked, auto: input("auto").checked,
      rounds: +select("rounds").value, diff: +select("diff").value, inds: selInds(),
    });
  };

  // ---------- controls ----------
  const liveMin = select("liveMin"), liveAuto = input("liveAuto"), liveHard = input("liveHard");
  $("startBtn").onclick = () => engine.startRound();
  $("hintBtn").onclick = () => engine.nextHint();
  $("nobodyBtn").onclick = () => engine.nobody();
  $("nextBtn").onclick = () => engine.next();
  $("newGameBtn").onclick = () => engine.reset();
  liveMin.onchange = () => engine.applySettings({ minDiff: +liveMin.value });
  $("harderBtn").onclick = () => engine.applySettings({ minDiff: Math.min(3, +liveMin.value + 1) });
  liveAuto.onchange = () => engine.applySettings({ auto: liveAuto.checked });
  liveHard.onchange = () => engine.applySettings({ hard: liveHard.checked });
  $("applySecs").onclick = () => engine.applySettings({ secs: clampSecs(liveSecs.value) });
  $("endBtn").onclick = () => { if (confirm("End this game and go back to setup?")) engine.reset(); };

  function render(s: HostState | Lobby) {
    const live = s.phase !== "idle";
    $("setup").classList.toggle("hidden", live);
    $("panel").classList.toggle("hidden", !live);
    renderPlayers();
    if (s.phase === "idle") { $("scoreStrip").innerHTML = ""; return; }

    const playing = s.phase === "playing";
    $("scoreStrip").innerHTML = s.names.map((n, i) => `<div class="chip${s.winner === i ? " win" : ""}"><span>${esc(n)}</span><b>${s.scores[i]}</b></div>`).join("");
    $("roundInfo").textContent = `Movie ${s.round}/${s.rounds}` + (s.single ? ` · ${s.single}` : "");
    $("timeLeft").textContent = playing ? (s.secs - s.elapsed > 0 ? `${s.secs - s.elapsed}s` : "⏰ Time's up!") : "";
    $("ptsNow").textContent = playing ? `${s.pts} pts` : "";
    // hard mode: dim emojis the teams have not seen yet
    $("emojis").innerHTML = s.emojis.map((e, i) => `<span class="${s.curHard && s.phase !== "result" && i >= s.shown ? "dim" : ""}">${esc(e)}</span>`).join(" ");
    if (document.activeElement !== liveSecs) liveSecs.value = String(s.secs);
    liveHard.checked = s.hard;
    liveAuto.checked = s.auto;
    liveMin.value = String(s.minDiff);
    button("harderBtn").disabled = s.minDiff >= 3;
    $("diffTag").textContent = "This movie: " + ["", "★☆☆ easy", "★★☆ medium", "★★★ hard"][s.cardDiff];
    $("liveNote").textContent = [
      s.hard !== s.curHard && s.phase !== "ready" ? "Hard mode change applies from the next movie." : "",
      s.phase === "ready" ? "Difficulty change swaps this movie now." : "Difficulty change applies from the next movie.",
      "Seconds change applies right away.",
      s.auto ? "" : "Hints: manual – the timer only limits the guessing time.",
    ].filter(Boolean).join(" ");
    $("title").textContent = s.title;
    $("why").innerHTML = s.emojis.map((e, i) => `<li><span>${esc(e)}</span> ${esc(s.why[i] ?? "")}</li>`).join("");
    $("hints").innerHTML = s.hints.slice(s.nEmoji).map((h, i) => `<li class="${i + s.nEmoji < s.shown ? "on" : "off"}">${esc(h)}</li>`).join("");
    $("hintBtn").textContent = `💡 Give next hint (${Math.min(s.shown, s.hints.length - 1)}/${s.hints.length - 1} given)`;

    $("ctlReady").classList.toggle("hidden", s.phase !== "ready");
    $("ctlPlay").classList.toggle("hidden", !playing);
    $("ctlResult").classList.toggle("hidden", s.phase !== "result");
    $("ctlFinal").classList.toggle("hidden", s.phase !== "final");
    $("endBtn").classList.toggle("hidden", s.phase === "final");
    const key = s.names.join("|");
    if (playing && builtFor !== key) {
      builtFor = key;
      $("teamBtns").innerHTML = "";
      s.names.forEach((n, i) => {
        const b = document.createElement("button");
        b.className = "good"; b.textContent = "🙋 " + n;
        b.onclick = () => engine.award(i);
        $("teamBtns").appendChild(b);
      });
    }
    if (s.phase === "result") {
      $("resultMsg").textContent = s.winner === null ? "⏰ Nobody scored" : `🎉 ${s.names[s.winner]} +${s.won}`;
      $("nextBtn").textContent = s.round >= s.rounds ? "See final scores ▶" : "Next movie ▶";
    }
    if (s.phase === "final") {
      const top = Math.max(...s.scores), winners = s.names.filter((_, i) => s.scores[i] === top);
      $("finalMsg").textContent = winners.length > 1 ? `Game over! It's a tie at ${top}.` : `Game over! ${winners[0]} wins with ${top}.`;
    }
  }

  wireSession();
  renderTeams(); updateWarn(); render(engine.snap()); publish();
}
