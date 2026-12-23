// GAME ENGINE (runs ONLY on the host page, so it is the single authority for the game).
// createEngine(onChange) -> { newGame, startRound, nextHint, award, nobody, next, reset, applySettings, snap, pub }
//   snap() = full private state for the host UI (answers, all hints, why-notes)
//   pub()  = REDACTED public state for players/TV (only what has been revealed)
function createEngine(onChange) {
  let G = null; // game state; null = no game running
  const emit = () => onChange && onChange();
  const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };

  // ---------- hint ladder ----------
  // Random order of industry/year/cast, then the story, then a masked title (never the first
  // letter), then the full title as the very last hint.
  function maskTitle(t) {
    return t.split(" ").map(w => [...w].map((c, i) => {
      if (!/[A-Za-z]/.test(c)) return c;          // digits/punctuation stay visible
      return i > 0 && i % 3 === 2 ? c.toUpperCase() : "_";
    }).join(" ")).join("   ");
  }
  function buildHints(c, skipIndustry, hard) {
    // with a single industry selected, the industry hint is pointless (shown upfront instead)
    const info = shuffle([
      ...(skipIndustry ? [] : [`Industry: ${c.industry}`]),
      `Released: ${c.year}`,
      `Starring: ${c.cast}`,
    ]);
    // hard mode: the emojis themselves are the first hints, revealed one by one
    return [...(hard ? c.emojis : []), ...info, `Story: ${c.story}`, `Title: ${maskTitle(c.title)}`, `Answer: ${c.title}`];
  }
  const pointsFor = shown => Math.max(1, G.hints.length - shown); // max pts with emojis only … 1 pt

  function snap() {
    if (!G) return { phase: "idle" };
    const c = G.card;
    return {
      phase: G.phase, names: G.names, scores: G.scores, round: G.round, rounds: G.rounds,
      single: G.single, minDiff: G.minDiff, cardDiff: c && c.diff, auto: G.auto, hard: G.hard, curHard: G.curHard, nEmoji: G.nEmoji,
      secs: G.secs, elapsed: G.elapsed, shown: G.shown, hints: G.hints, pts: pointsFor(G.shown),
      title: c && c.title, emojis: c && c.emojis, why: c && (WHYS[c.title] || "").split("|"),
      winner: G.winner, won: G.won,
    };
  }
  // What players/TV may see. Never includes the title before the result, nor unrevealed hints.
  function pub() {
    if (!G) return { phase: "idle" };
    const ready = G.phase === "ready";
    const emojis = ready ? [] : G.curHard ? G.hints.slice(0, Math.min(G.shown, G.nEmoji)) : G.card.emojis;
    const hints = ready ? [] : G.hints.slice(G.nEmoji, Math.max(G.nEmoji, G.shown));
    return {
      phase: G.phase, names: G.names, scores: G.scores, round: G.round, rounds: G.rounds, single: G.single || "",
      secs: G.secs, elapsed: G.elapsed, pts: pointsFor(G.shown), emojis, hints,
      winner: G.winner === null || G.winner === undefined ? -1 : G.winner, won: G.won || 0,
      title: G.phase === "result" ? G.card.title : "",
    };
  }

  // ---------- engine ----------
  function newGame(cfg) {
    if (G) clearInterval(G.timer);
    const pool = MOVIES.filter(x => cfg.inds.includes(x.industry) && x.diff <= cfg.diff);
    if (pool.length < cfg.rounds) return; // host UI already warns
    G = {
      names: cfg.names, scores: cfg.names.map(() => 0),
      secs: cfg.secs, rounds: cfg.rounds,
      single: cfg.inds.length === 1 ? cfg.inds[0] : null, hard: !!cfg.hard, auto: !!cfg.auto,
      deck: shuffle(pool), inds: cfg.inds, used: new Set(), minDiff: 1, round: 0, phase: "ready", elapsed: 0, shown: 0, manual: 0,
    };
    prepRound(); emit();
  }
  // Draw the next movie, honouring the host's "at least this hard" setting. If the shuffled deck has
  // nothing that hard left, look in the whole industry pool (even above the setup difficulty cap).
  function drawCard() {
    let i = -1;
    for (let k = G.deck.length - 1; k >= 0; k--) if (G.deck[k].diff >= G.minDiff) { i = k; break; }
    let c;
    if (i >= 0) c = G.deck.splice(i, 1)[0];
    else {
      let cand = MOVIES.filter(x => G.inds.includes(x.industry) && x.diff >= G.minDiff && !G.used.has(x.title));
      if (!cand.length) { // nothing that hard is left: fall back to the deck / any unused film
        cand = G.deck.length ? [G.deck[G.deck.length - 1]] : MOVIES.filter(x => G.inds.includes(x.industry) && !G.used.has(x.title));
      }
      if (!cand.length) cand = MOVIES.filter(x => G.inds.includes(x.industry));
      c = cand[Math.random() * cand.length | 0];
      G.deck = G.deck.filter(x => x.title !== c.title);
    }
    G.used.add(c.title);
    return c;
  }
  function prepRound() {
    G.round++; G.card = drawCard(); setupCard();
    G.elapsed = 0; G.winner = null; G.won = 0; G.phase = "ready";
  }
  // (re)build the hint ladder for the current card using the current hard-mode setting
  function setupCard() {
    G.curHard = G.hard; G.hints = buildHints(G.card, !!G.single, G.curHard);
    G.nEmoji = G.curHard ? G.card.emojis.length : 0;
    G.shown = G.curHard ? 1 : 0; G.manual = G.shown; // hard mode starts with one emoji
  }
  // live settings from the host
  function applySettings(m) {
    if (!G) return;
    if (typeof m.hard === "boolean") {
      G.hard = m.hard;
      if (G.phase === "ready") setupCard(); // round not started: apply right away, otherwise from next movie
    }
    if (typeof m.auto === "boolean") G.auto = m.auto;
    if (m.minDiff) {
      G.minDiff = Math.min(3, Math.max(1, m.minDiff));
      if (G.phase === "ready" && G.card.diff < G.minDiff) { // round not started yet: swap the movie right away
        G.used.delete(G.card.title); G.deck.unshift(G.card);
        G.card = drawCard(); setupCard();
      }
    }
    if (m.secs) {
      const min = G.phase === "playing" ? G.elapsed + 5 : 10; // never cut a running round off instantly
      G.secs = Math.min(600, Math.max(min, Math.round(m.secs)));
    }
    emit();
  }
  const H = () => G.hints.length;
  function startRound() {
    if (!G || G.phase !== "ready") return;
    G.phase = "playing"; clearInterval(G.timer);
    G.timer = setInterval(tick, 1000); emit();
  }
  function tick() {
    G.elapsed++;
    // hints are given by the host (manual). Optional auto mode: hint k at k*secs/H, answer at timeout
    const auto = G.auto ? Math.floor(G.elapsed * H() / G.secs) : 0;
    G.shown = Math.min(H() - 1, Math.max(G.manual, auto));
    if (G.elapsed >= G.secs) return endRound(null);
    if (G.elapsed === G.secs - 10 && navigator.vibrate) navigator.vibrate(200);
    emit();
  }
  function nextHint() {
    if (G.phase !== "playing") return;
    G.manual = Math.min(H() - 1, Math.max(G.manual, G.shown) + 1);
    G.shown = Math.max(G.shown, G.manual); emit();
  }
  function endRound(team) {
    clearInterval(G.timer);
    G.won = 0; G.winner = team;
    if (team !== null) { G.won = pointsFor(G.shown); G.scores[team] += G.won; }
    else G.shown = H(); // nobody got it: reveal all hints + answer
    G.phase = "result"; emit();
  }
  function next() {
    if (G.phase !== "result") return;
    if (G.round >= G.rounds) { G.phase = "final"; emit(); return; }
    prepRound(); emit();
  }
  function reset() { if (G) clearInterval(G.timer); G = null; emit(); }

  return {
    newGame, startRound, nextHint, next, reset, applySettings, snap, pub,
    award: t => { if (G && G.phase === "playing") endRound(t); },
    nobody: () => { if (G && G.phase === "playing") endRound(null); },
    get active() { return !!G; },
  };
}
