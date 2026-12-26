// HOST panel: runs the game engine (single authority), shows the private view (answers, all hints,
// why-notes) and publishes only the REDACTED public state to players/TV through the transport.
import { $, button, errorText, esc, input, select } from "./dom";
import { createEngine } from "./engine";
import { renderHintsHtml, wireClipButtons } from "./hints-ui";
import { initSpotifyPanel } from "./spotify-ui";
import { copyFrom, joinLink, shortLink, siteUrl } from "./share";
import type { CardKind, Catalog, HostSession, HostState, Lobby, Player, Transport } from "./types";

const INDS = ["Bollywood", "Hollywood", "Tollywood", "Kollywood", "Mollywood", "Sandalwood"];
const GENRES = ["Pop", "Rock", "Hip-Hop", "R&B", "Country", "Bollywood"];
const DECADES = ["70s", "80s", "90s", "2000s", "2010s", "2020s"];
const DEFAULT_NAMES = ["Team Masala", "Team Chai", "Team Biryani", "Team Samosa"];
const clampSecs = (value: string) => Math.min(600, Math.max(10, Math.round(+value) || 90));
const noun = (kind: CardKind) => (kind === "song" ? "song" : "movie");

export async function startHost(catalog: Catalog, transport: Transport) {
  const teams = DEFAULT_NAMES.slice(0, 2);
  let builtFor = "", players: Player[] = [];
  let kind: CardKind = catalog.songs.length && !catalog.movies.length ? "song" : "movie";

  let session: HostSession;
  try { session = await transport.host(); }
  catch (e) { $("pinBar").textContent = "Could not start a session: " + errorText(e, "unknown error"); return; }

  const engine = createEngine(catalog, () => { render(engine.snap()); publish(); });
  const teamNames = () => teams.map((n, i) => n.trim() || DEFAULT_NAMES[i]!);
  const publish = () => void session.publish(engine.active ? engine.pub() : { phase: "idle", names: teamNames() });

  void initSpotifyPanel();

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
  button("copyFullBtn").onclick = () => copyLink(fullLink());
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
    engine.reset();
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
  $("genres").innerHTML = GENRES.map(g => `<label><input type="checkbox" value="${g}" checked> ${g}</label>`).join("");
  $("decades").innerHTML = DECADES.map(d => `<label><input type="checkbox" value="${d}" checked> ${d}</label>`).join("");

  const checked = (id: string) => [...document.querySelectorAll<HTMLInputElement>(`#${id} input:checked`)].map(c => c.value);
  const selKind = () => (document.querySelector<HTMLInputElement>('input[name="kind"]:checked')?.value === "song" ? "song" : "movie") as CardKind;

  function syncKindUi() {
    kind = selKind();
    const song = kind === "song";
    $("indsBlock").classList.toggle("hidden", song);
    $("genresBlock").classList.toggle("hidden", !song);
    $("decadesBlock").classList.toggle("hidden", !song);
    $("secsLabel").textContent = `Seconds per ${noun(kind)}`;
    $("roundsLabel").textContent = `${song ? "Songs" : "Movies"} per game`;
    updateWarn();
  }

  function updateWarn() {
    kind = selKind();
    const diff = +select("diff").value, need = +select("rounds").value;
    let n: number, ok: boolean, msg: string;
    if (kind === "song") {
      const genres = checked("genres"), decades = checked("decades");
      n = catalog.songs.filter(x => genres.includes(x.genre) && decades.includes(x.decade) && x.diff <= diff).length;
      ok = n >= need;
      msg = ok
        ? `${n} songs in the pool.`
        : `Only ${n} songs match, need ${need}. Pick more genres/decades/difficulty or fewer songs.`;
    } else {
      const inds = checked("inds");
      n = catalog.movies.filter(x => inds.includes(x.industry) && x.diff <= diff).length;
      ok = n >= need;
      msg = ok
        ? `${n} movies in the pool.`
        : `Only ${n} movies match, need ${need}. Pick more industries/difficulty or fewer movies.`;
    }
    $("warn").textContent = msg;
    $("warn").style.color = ok ? "var(--ok)" : "";
    return ok;
  }

  document.querySelectorAll<HTMLInputElement>('input[name="kind"]').forEach(r => r.addEventListener("change", syncKindUi));
  for (const id of ["diff", "inds", "genres", "decades", "rounds"]) $(id).addEventListener("change", updateWarn);
  const secs = input("secs"), liveSecs = input("liveSecs");
  secs.addEventListener("change", () => { secs.value = String(clampSecs(secs.value)); });
  $("start").onclick = () => {
    if (!updateWarn()) return;
    secs.value = String(clampSecs(secs.value));
    kind = selKind();
    engine.newGame({
      kind,
      names: teamNames(), secs: +secs.value, hard: input("hard").checked, auto: input("auto").checked,
      rounds: +select("rounds").value, diff: +select("diff").value,
      inds: kind === "movie" ? checked("inds") : [],
      genres: kind === "song" ? checked("genres") : [],
      decades: kind === "song" ? checked("decades") : [],
    });
  };

  // Disable a game type only when that half of the catalog is empty (show why under the chips).
  const movieRadio = document.querySelector<HTMLInputElement>('input[name="kind"][value="movie"]');
  const songRadio = document.querySelector<HTMLInputElement>('input[name="kind"][value="song"]');
  if (movieRadio) movieRadio.disabled = !catalog.movies.length;
  if (songRadio) songRadio.disabled = !catalog.songs.length;
  if (songRadio && !catalog.movies.length && catalog.songs.length) songRadio.checked = true;
  const kindNote = $("kindNote");
  if (!catalog.songs.length) {
    kindNote.textContent = "Songs are unavailable: no song list loaded (import catalog/songs to Firebase, or keep private/catalog.json for local fallback).";
  } else if (!catalog.movies.length) {
    kindNote.textContent = "Movies are unavailable: the movie list did not load.";
  } else {
    kindNote.textContent = "";
  }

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
    if (s.phase === "idle") { $("scoreStrip").innerHTML = ""; syncKindUi(); return; }

    const k = s.kind;
    const playing = s.phase === "playing";
    $("scoreStrip").innerHTML = s.names.map((n, i) => `<div class="chip${s.winner === i ? " win" : ""}"><span>${esc(n)}</span><b>${s.scores[i]}</b></div>`).join("");
    $("roundInfo").textContent = `${k === "song" ? "Song" : "Movie"} ${s.round}/${s.rounds}` + (s.single ? ` · ${s.single}` : "");
    $("timeLeft").textContent = playing ? (s.secs - s.elapsed > 0 ? `${s.secs - s.elapsed}s` : "⏰ Time's up!") : "";
    $("ptsNow").textContent = playing ? `${s.pts} pts` : "";
    $("emojis").innerHTML = s.emojis.map((e, i) => `<span class="${s.curHard && s.phase !== "result" && i >= s.shown ? "dim" : ""}">${esc(e)}</span>`).join(" ");
    if (document.activeElement !== liveSecs) liveSecs.value = String(s.secs);
    liveHard.checked = s.hard;
    liveAuto.checked = s.auto;
    liveMin.value = String(s.minDiff);
    button("harderBtn").disabled = s.minDiff >= 3;
    $("diffTag").textContent = `This ${noun(k)}: ` + ["", "★☆☆ easy", "★★☆ medium", "★★★ hard"][s.cardDiff];
    $("liveDiffLabel").textContent = `${k === "song" ? "Song" : "Movie"} difficulty at least`;
    $("liveSecsLabel").textContent = `Seconds per ${noun(k)}`;
    $("liveNote").textContent = [
      s.hard !== s.curHard && s.phase !== "ready" ? `Hard mode change applies from the next ${noun(k)}.` : "",
      s.phase === "ready" ? `Difficulty change swaps this ${noun(k)} now.` : `Difficulty change applies from the next ${noun(k)}.`,
      "Seconds change applies right away.",
      s.auto ? "" : "Hints: manual – the timer only limits the guessing time.",
      k === "song" ? "Intro plays on the Spotify device you picked (30s from 0:00); without Spotify it falls back to local clips/previews on this device." : "",
    ].filter(Boolean).join(" ");
    $("title").textContent = s.title;
    $("why").innerHTML = s.emojis.map((e, i) => `<li><span>${esc(e)}</span> ${esc(s.why[i] ?? "")}</li>`).join("");
    const mid = s.hints.slice(s.nEmoji);
    $("hints").innerHTML = renderHintsHtml(mid, (i) => (i + s.nEmoji < s.shown ? "on" : "off"));
    const song = k === "song" ? catalog.songs.find(x => x.title === s.title) : undefined;
    wireClipButtons($("hints"), song ? { spotify: { title: song.title, artist: song.artist } } : {});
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
      $("nextBtn").textContent = s.round >= s.rounds ? "See final scores ▶" : `Next ${noun(k)} ▶`;
    }
    if (s.phase === "final") {
      const top = Math.max(...s.scores), winners = s.names.filter((_, i) => s.scores[i] === top);
      $("finalMsg").textContent = winners.length > 1 ? `Game over! It's a tie at ${top}.` : `Game over! ${winners[0]} wins with ${top}.`;
    }
  }

  wireSession();
  renderTeams();
  syncKindUi();
  render(engine.snap());
  publish();
}
