// PLAYER / TV page: join with a game PIN, then show the host's REDACTED public state. Read-only:
// this page has no way to control the game (the engine lives on the host page).
(() => {
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const show = id => document.querySelectorAll(".screen").forEach(s => s.classList.toggle("active", s.id === id));
  let api = null, joined = false, me = null, pub = { phase: "idle" };

  // ---------- filler ----------
  const FILLER = ["🎬", "🍿", "🎭", "🎥", "⭐", "🎞️", "📽️", "🤩", "🎉", "💃", "🕺", "🎶", "🏆", "🎤"];
  const TIPS = ["Huddle up with your team!", "Shout your answer out loud – the host decides who was first.", "Fewer hints used = more points.", "Clues can be the title OR the story. Think both!", "No peeking at the host's screen 👀"];
  let fi = 0;
  setInterval(() => {
    if (!$("lobby").classList.contains("active")) return;
    $("fillerEmojis").textContent = FILLER.slice().sort(() => Math.random() - .5).slice(0, 5).join(" ");
    $("fillerTip").textContent = TIPS[fi++ % TIPS.length];
  }, 3000);

  // ---------- join ----------
  const q = new URLSearchParams(location.search).get("pin");
  if (q) {
    $("pin").value = q.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 4);
    if ($("pin").value.length === 4) setTimeout(() => $("pinBtn").click(), 0);
  }
  $("pin").addEventListener("keydown", e => { if (e.key === "Enter") $("pinBtn").click(); });
  $("pinBtn").onclick = async () => {
    $("joinMsg").textContent = "Connecting…";
    try {
      api = await ECTransport.player($("pin").value.trim());
      api.onState(p => { pub = p; if (!joined) pickTeam(); else render(); });
    } catch (e) { $("joinMsg").textContent = e.message || "Could not join."; }
  };
  function pickTeam() {
    const names = pub.names || [];
    $("teamPick").innerHTML = names.map((n, i) => `<label><input type="radio" name="team" value="${i}" ${i === 0 ? "checked" : ""}> ${esc(n)}</label>`).join("")
      + `<label><input type="radio" name="team" value="-1"> 📺 I'm the big screen / just watching</label>`;
    show("joinName");
  }
  $("joinBtn").onclick = async () => {
    const team = +(document.querySelector("input[name=team]:checked") || { value: -1 }).value;
    const name = $("nick").value.trim().slice(0, 20) || (team < 0 ? "Screen" : "Player");
    try {
      await api.join({ name, team });
      joined = true; me = { name, team };
      $("youAre").textContent = team >= 0 ? `You're ${name} on ${(pub.names || [])[team] || "your team"}` : "You're watching";
      render();
    } catch (e) { $("joinMsg2").textContent = e.message || "Could not join."; }
  };

  // ---------- render (from public state only) ----------
  function render() {
    const p = pub;
    if (!p || p.phase === "idle" || !p.names) { if (p && p.names && !joined) return; return show("lobby"); }
    if (p.phase === "final") {
      const r = p.names.map((n, i) => ({ n, s: (p.scores || [])[i] || 0 })).sort((a, b) => b.s - a.s);
      const w = r.filter(x => x.s === r[0].s).map(x => x.n);
      $("winner").textContent = w.length > 1 ? `Tie: ${w.join(" & ")}!` : `${w[0]} wins! 🎉`;
      $("board").innerHTML = r.map(x => `<li>${esc(x.n)} — ${x.s} pts</li>`).join("");
      return show("final");
    }
    show("game");
    const win = p.winner;
    $("scoreStrip").innerHTML = p.names.map((n, i) => `<div class="chip${win === i ? " win" : ""}${me && me.team === i ? " mine" : ""}"><span>${esc(n)}</span><b>${(p.scores || [])[i] || 0}</b></div>`).join("");
    $("roundInfo").textContent = `Movie ${p.round} of ${p.rounds}` + (p.single ? ` · ${p.single}` : "");
    const left = p.secs - p.elapsed;
    $("barFill").style.width = (p.phase === "playing" ? left / p.secs * 100 : p.phase === "ready" ? 100 : 0) + "%";
    $("timeLeft").textContent = p.phase === "playing" ? left + "s" : "";
    $("phaseLabel").textContent = p.phase === "ready" ? "Get ready…" : p.phase === "playing" ? "Shout your guess!" : "";
    $("ptsNow").textContent = p.phase === "playing" ? `${p.pts} pts` : "";
    $("emojis").textContent = p.phase === "ready" ? "🎬 ❓ 🍿" : (p.emojis || []).join(" ");
    $("hints").innerHTML = (p.hints || []).map(h => `<li>${esc(h)}</li>`).join("");
    $("resultBox").innerHTML = p.phase === "result"
      ? (win < 0 ? `⏰ Nobody got it!` : `🎉 ${esc(p.names[win])} +${p.won}`) + `<div class="ans">${esc(p.title || "")}</div>` : "";
  }
})();
