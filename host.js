// HOST page: runs the game engine (single authority), shows the private view (answers, all hints,
// why-notes) and publishes only the REDACTED public state to players/TV through ECTransport.
// Loaded by gate.js after the host has been authorised.
(async () => {
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const INDS = ["Bollywood", "Hollywood", "Tollywood", "Kollywood", "Mollywood", "Sandalwood"];
  const DEFAULT_NAMES = ["Team Masala", "Team Chai", "Team Biryani", "Team Samosa"];
  let teams = DEFAULT_NAMES.slice(0, 2);
  let builtFor = "", game = null, players = [];

  const E = createEngine(() => { const s = E.snap(); render(s); publish(); });
  const lobbyPub = () => ({ phase: "idle", names: teams.map((n, i) => n.trim() || DEFAULT_NAMES[i]) });
  const publish = () => { if (game) game.publish(E.active ? E.pub() : lobbyPub()); };

  // ---------- session (PIN) ----------
  try { game = await ECTransport.host(); }
  catch (e) { $("pinBar").textContent = "Could not start a session: " + e.message; return; }
  $("pin").textContent = game.pin;
  const baseUrl = location.origin + location.pathname.replace(/host\.html$/, "");
  const shareUrl = baseUrl + "?pin=" + game.pin;
  $("joinUrl").textContent = baseUrl;
  $("shareUrl").value = shareUrl;
  $("shareUrl").onclick = () => $("shareUrl").select();
  const copyText = async text => {
    try { await navigator.clipboard.writeText(text); return true; }
    catch (e) { $("shareUrl").select(); return document.execCommand && document.execCommand("copy"); }
  };
  $("copyLinkBtn").onclick = async () => {
    const ok = await copyText($("shareUrl").value);
    $("shareMsg").textContent = ok ? "✅ Link copied!" : "Select and copy the link above.";
    setTimeout(() => { if ($("shareMsg").textContent === "✅ Link copied!") $("shareMsg").textContent = ""; }, 2500);
  };
  $("tinyBtn").onclick = async () => {
    if (!/^https?:\/\//i.test(shareUrl) || /localhost|127\.0\.0\.1/.test(location.hostname)) {
      $("shareMsg").textContent = "TinyURL works on the live GitHub Pages URL (not localhost).";
      return;
    }
    $("tinyBtn").disabled = true;
    $("shareMsg").textContent = "Creating TinyURL…";
    try {
      const r = await fetch("https://tinyurl.com/api-create.php?url=" + encodeURIComponent(shareUrl));
      const short = (await r.text()).trim();
      if (!r.ok || !/^https?:\/\//i.test(short)) throw new Error("TinyURL failed");
      $("shareUrl").value = short;
      const ok = await copyText(short);
      $("shareMsg").textContent = ok ? "✅ TinyURL created & copied!" : "✅ TinyURL created!";
    } catch (e) {
      $("shareMsg").textContent = "Could not create TinyURL right now — use the full link.";
      $("tinyBtn").disabled = false;
    }
  };
  $("modeTag").textContent = ECTransport.mode === "firebase" ? "secure online mode" : "local dev mode (same browser only)";
  game.onPlayers(list => { players = list; renderPlayers(); });
  window.addEventListener("beforeunload", () => { try { game.close(); } catch (e) {} });

  function renderPlayers() {
    const names = E.active ? E.snap().names : lobbyPub().names;
    const by = names.map(() => []), watchers = [];
    players.forEach(p => (p.team >= 0 && by[p.team] ? by[p.team].push(p.name) : watchers.push(p.name || "screen")));
    $("pcount").textContent = players.length;
    $("roster").innerHTML = names.map((n, i) => `<div><b>${esc(n)}</b> (${by[i].length}): ${esc(by[i].join(", ") || "-")}</div>`).join("")
      + (watchers.length ? `<div><b>Watching</b> (${watchers.length}): ${esc(watchers.join(", "))}</div>` : "");
  }

  // ---------- setup ----------
  function renderTeams() {
    $("teams").innerHTML = "";
    teams.forEach((n, i) => {
      const inp = document.createElement("input");
      inp.value = n; inp.maxLength = 20; inp.oninput = () => { teams[i] = inp.value; publish(); renderPlayers(); };
      $("teams").appendChild(inp);
    });
  }
  $("addTeam").onclick = () => { if (teams.length < 4) { teams.push(DEFAULT_NAMES[teams.length]); renderTeams(); publish(); renderPlayers(); } };
  $("delTeam").onclick = () => { if (teams.length > 2) { teams.pop(); renderTeams(); publish(); renderPlayers(); } };
  INDS.forEach(ind => {
    const l = document.createElement("label");
    l.innerHTML = `<input type="checkbox" value="${ind}" checked> ${ind}`;
    $("inds").appendChild(l);
  });
  const selInds = () => [...document.querySelectorAll("#inds input:checked")].map(c => c.value);
  const secs = () => Math.min(600, Math.max(10, Math.round(+$("secs").value) || 90));
  const pool = () => MOVIES.filter(x => selInds().includes(x.industry) && x.diff <= +$("diff").value);
  function updateWarn() {
    const n = pool().length, need = +$("rounds").value;
    const ok = n >= need;
    $("warn").textContent = ok ? `${n} movies in the pool.` : `Only ${n} movies match, need ${need}. Pick more industries/difficulty or fewer movies.`;
    $("warn").style.color = ok ? "#9be3b0" : "";
    return ok;
  }
  ["diff", "inds", "rounds"].forEach(id => $(id).addEventListener("change", updateWarn));
  $("secs").addEventListener("change", () => { $("secs").value = secs(); });
  $("start").onclick = () => {
    if (!updateWarn()) return;
    $("secs").value = secs();
    E.newGame({
      names: lobbyPub().names, secs: secs(), hard: $("hard").checked, auto: $("auto").checked,
      rounds: +$("rounds").value, diff: +$("diff").value, inds: selInds(),
    });
  };

  // ---------- controls ----------
  $("startBtn").onclick = () => E.startRound();
  $("hintBtn").onclick = () => E.nextHint();
  $("nobodyBtn").onclick = () => E.nobody();
  $("nextBtn").onclick = () => E.next();
  $("newGameBtn").onclick = () => E.reset();
  $("liveMin").onchange = () => E.applySettings({ minDiff: +$("liveMin").value });
  $("harderBtn").onclick = () => E.applySettings({ minDiff: Math.min(3, +$("liveMin").value + 1) });
  $("liveAuto").onchange = () => E.applySettings({ auto: $("liveAuto").checked });
  $("liveHard").onchange = () => E.applySettings({ hard: $("liveHard").checked });
  $("applySecs").onclick = () => E.applySettings({ secs: Math.min(600, Math.max(10, Math.round(+$("liveSecs").value) || 90)) });
  $("endBtn").onclick = () => { if (confirm("End this game and go back to setup?")) E.reset(); };

  function render(s) {
    const live = s.phase && s.phase !== "idle";
    $("setup").classList.toggle("hidden", live);
    $("panel").classList.toggle("hidden", !live);
    renderPlayers();
    if (!live) { $("scoreStrip").innerHTML = ""; return; }

    $("scoreStrip").innerHTML = s.names.map((n, i) => `<div class="chip${s.winner === i ? " win" : ""}"><span>${esc(n)}</span><b>${s.scores[i]}</b></div>`).join("");
    $("roundInfo").textContent = `Movie ${s.round}/${s.rounds}` + (s.single ? ` · ${s.single}` : "");
    const left = s.secs - s.elapsed;
    $("timeLeft").textContent = s.phase === "playing" ? left + "s" : "";
    $("ptsNow").textContent = s.phase === "playing" ? `${s.pts} pts` : "";
    // hard mode: dim emojis the teams have not seen yet
    $("emojis").innerHTML = (s.emojis || []).map((e, i) => `<span class="${s.curHard && s.phase !== "result" && i >= s.shown ? "dim" : ""}">${esc(e)}</span>`).join(" ");
    if (document.activeElement !== $("liveSecs")) $("liveSecs").value = s.secs;
    $("liveHard").checked = !!s.hard;
    $("liveAuto").checked = !!s.auto;
    $("liveMin").value = s.minDiff || 1;
    $("harderBtn").disabled = (s.minDiff || 1) >= 3;
    $("diffTag").textContent = "This movie: " + ["", "★☆☆ easy", "★★☆ medium", "★★★ hard"][s.cardDiff || 1];
    $("liveNote").textContent = (s.hard !== s.curHard && s.phase !== "ready" ? "Hard mode change applies from the next movie. " : "") + (s.phase === "ready" ? "Difficulty change swaps this movie now. " : "Difficulty change applies from the next movie. ") + "Seconds change applies right away." + (s.auto ? "" : " Hints: manual – the timer only limits the guessing time.");
    $("title").textContent = s.title || "";
    $("why").innerHTML = (s.emojis || []).map((e, i) => `<li><span>${esc(e)}</span> ${esc((s.why || [])[i] || "")}</li>`).join("");
    $("hints").innerHTML = (s.hints || []).slice(s.nEmoji || 0).map((h, i) => `<li class="${i + (s.nEmoji || 0) < s.shown ? "on" : "off"}">${esc(h)}</li>`).join("");
    $("hintBtn").textContent = `💡 Give next hint (${Math.min(s.shown, s.hints.length - 1)}/${s.hints.length - 1} given)`;

    for (const id of ["ctlReady", "ctlPlay", "ctlResult", "ctlFinal"]) $(id).classList.add("hidden");
    $("endBtn").classList.toggle("hidden", s.phase === "final");
    if (s.phase === "ready") $("ctlReady").classList.remove("hidden");
    if (s.phase === "playing") {
      $("ctlPlay").classList.remove("hidden");
      const key = s.names.join("|");
      if (builtFor !== key) {
        builtFor = key;
        $("teamBtns").innerHTML = "";
        s.names.forEach((n, i) => {
          const b = document.createElement("button");
          b.className = "good"; b.textContent = "🙋 " + n;
          b.onclick = () => E.award(i);
          $("teamBtns").appendChild(b);
        });
      }
    }
    if (s.phase === "result") {
      $("ctlResult").classList.remove("hidden");
      $("resultMsg").textContent = s.winner === null ? "⏰ Nobody scored" : `🎉 ${s.names[s.winner]} +${s.won}`;
      $("nextBtn").textContent = s.round >= s.rounds ? "See final scores ▶" : "Next movie ▶";
    }
    if (s.phase === "final") {
      $("ctlFinal").classList.remove("hidden");
      const r = s.names.map((n, i) => ({ n, v: s.scores[i] })).sort((a, b) => b.v - a.v);
      const tie = r.filter(x => x.v === r[0].v).length > 1;
      $("finalMsg").textContent = tie ? `Game over! It's a tie at ${r[0].v}.` : `Game over! ${r[0].n} wins with ${r[0].v}.`;
    }
  }

  renderTeams(); updateWarn(); render(E.snap()); publish();
  $("setup").classList.remove("hidden");
})();
