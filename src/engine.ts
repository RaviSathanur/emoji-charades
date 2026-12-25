// GAME ENGINE (runs ONLY on the host page, so it is the single authority for the game).
//   snap() = full private state for the host UI (answers, all hints, why-notes)
//   pub()  = REDACTED public state for players/TV (only what has been revealed)
import type { GameConfig, HostState, LiveSettings, Lobby, Movie, Phase, PublicState } from "./types";

interface Game {
  names: string[];
  scores: number[];
  secs: number;
  rounds: number;
  single: string | null;
  hard: boolean;
  auto: boolean;
  deck: Movie[];
  inds: string[];
  used: Set<string>;
  minDiff: number;
  round: number;
  phase: Phase;
  elapsed: number;
  shown: number;
  manual: number;
  card: Movie;
  hints: string[];
  curHard: boolean;
  nEmoji: number;
  winner: number | null;
  won: number;
  timer?: ReturnType<typeof setInterval>;
}

function shuffle<T>(list: T[]): T[] {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

/** Hides letters (always the first of each word); digits and punctuation stay visible. */
export function maskTitle(title: string) {
  return title.split(" ").map(w => [...w].map((c, i) => {
    if (!/[A-Za-z]/.test(c)) return c;
    return i > 0 && i % 3 === 2 ? c.toUpperCase() : "_";
  }).join(" ")).join("   ");
}

// Random order of industry/year/cast, then the story, a masked title, and the full title last.
export function buildHints(c: Movie, skipIndustry: boolean, hard: boolean): string[] {
  const info = shuffle([
    ...(skipIndustry ? [] : [`Industry: ${c.industry}`]), // shown upfront when only one is selected
    `Released: ${c.year}`,
    `Starring: ${c.cast}`,
  ]);
  // hard mode: the emojis themselves are the first hints, revealed one by one
  return [...(hard ? c.emojis : []), ...info, `Story: ${c.story}`, `Title: ${maskTitle(c.title)}`, `Answer: ${c.title}`];
}

export type Engine = ReturnType<typeof createEngine>;

export function createEngine(movies: Movie[], onChange: () => void = () => {}) {
  let game: Game | null = null; // null = no game running
  const pointsFor = (g: Game) => Math.max(1, g.hints.length - g.shown);

  function snap(): HostState | Lobby {
    const g = game;
    if (!g) return { phase: "idle" };
    return {
      phase: g.phase, names: g.names, scores: g.scores, round: g.round, rounds: g.rounds,
      single: g.single, minDiff: g.minDiff, cardDiff: g.card.diff, auto: g.auto, hard: g.hard, curHard: g.curHard, nEmoji: g.nEmoji,
      secs: g.secs, elapsed: g.elapsed, shown: g.shown, hints: g.hints, pts: pointsFor(g),
      title: g.card.title, emojis: g.card.emojis, why: g.card.why.split("|"),
      winner: g.winner, won: g.won,
    };
  }

  // Never includes the title before the result, nor unrevealed hints.
  function pub(): PublicState {
    const g = game;
    if (!g) return { phase: "idle" };
    const ready = g.phase === "ready";
    return {
      phase: g.phase, names: g.names, scores: g.scores, round: g.round, rounds: g.rounds, single: g.single ?? "",
      secs: g.secs, elapsed: g.elapsed, pts: pointsFor(g),
      emojis: ready ? [] : g.curHard ? g.hints.slice(0, Math.min(g.shown, g.nEmoji)) : g.card.emojis,
      hints: ready ? [] : g.hints.slice(g.nEmoji, Math.max(g.nEmoji, g.shown)),
      winner: g.winner ?? -1, won: g.won,
      title: g.phase === "result" ? g.card.title : "",
    };
  }

  function newGame(cfg: GameConfig) {
    clearInterval(game?.timer);
    const pool = movies.filter(x => cfg.inds.includes(x.industry) && x.diff <= cfg.diff);
    if (!pool.length || pool.length < cfg.rounds) return; // host UI already warns
    game = {
      names: cfg.names, scores: cfg.names.map(() => 0), secs: cfg.secs, rounds: cfg.rounds,
      single: cfg.inds.length === 1 ? cfg.inds[0]! : null, hard: !!cfg.hard, auto: !!cfg.auto,
      deck: shuffle(pool), inds: cfg.inds, used: new Set(), minDiff: 1, round: 0, phase: "ready",
      elapsed: 0, shown: 0, manual: 0, card: pool[0]!, hints: [], curHard: false, nEmoji: 0, winner: null, won: 0,
    };
    prepRound(game);
    onChange();
  }

  // Draw the next movie, honouring the host's "at least this hard" setting. If the shuffled deck has
  // nothing that hard left, look in the whole industry pool (even above the setup difficulty cap).
  function drawCard(g: Game): Movie {
    let card: Movie | undefined;
    for (let k = g.deck.length - 1; k >= 0 && !card; k--) {
      if (g.deck[k]!.diff >= g.minDiff) card = g.deck.splice(k, 1)[0];
    }
    if (!card) {
      const all = movies.filter(x => g.inds.includes(x.industry));
      const unused = all.filter(x => !g.used.has(x.title));
      let cand = unused.filter(x => x.diff >= g.minDiff);
      if (!cand.length) cand = g.deck.length ? g.deck.slice(-1) : unused; // nothing that hard is left
      if (!cand.length) cand = all;
      const pick = cand[Math.floor(Math.random() * cand.length)]!;
      g.deck = g.deck.filter(x => x.title !== pick.title);
      card = pick;
    }
    g.used.add(card.title);
    return card;
  }

  function prepRound(g: Game) {
    g.round++;
    g.card = drawCard(g);
    setupCard(g);
    g.elapsed = 0; g.winner = null; g.won = 0; g.phase = "ready";
  }

  // (re)build the hint ladder for the current card using the current hard-mode setting
  function setupCard(g: Game) {
    g.curHard = g.hard;
    g.hints = buildHints(g.card, !!g.single, g.curHard);
    g.nEmoji = g.curHard ? g.card.emojis.length : 0;
    g.shown = g.manual = g.curHard ? 1 : 0; // hard mode starts with one emoji
  }

  function applySettings(m: LiveSettings) {
    const g = game;
    if (!g) return;
    if (m.hard !== undefined) {
      g.hard = m.hard;
      if (g.phase === "ready") setupCard(g); // otherwise applies from the next movie
    }
    if (m.auto !== undefined) g.auto = m.auto;
    if (m.minDiff) {
      g.minDiff = Math.min(3, Math.max(1, m.minDiff));
      if (g.phase === "ready" && g.card.diff < g.minDiff) { // not started yet: swap the movie right away
        g.used.delete(g.card.title);
        g.deck.unshift(g.card);
        g.card = drawCard(g);
        setupCard(g);
      }
    }
    if (m.secs) {
      const min = g.phase === "playing" ? g.elapsed + 5 : 10; // never cut a running round off instantly
      g.secs = Math.min(600, Math.max(min, Math.round(m.secs)));
      if (g.phase === "playing" && g.elapsed < g.secs) { // also restarts a clock that had run out
        clearInterval(g.timer);
        g.timer = setInterval(() => tick(g), 1000);
      }
    }
    onChange();
  }

  function startRound() {
    const g = game;
    if (g?.phase !== "ready") return;
    g.phase = "playing";
    clearInterval(g.timer);
    g.timer = setInterval(() => tick(g), 1000);
    onChange();
  }

  function tick(g: Game) {
    g.elapsed++;
    // hints are given by the host. Optional auto mode: hint k at k*secs/H
    const auto = g.auto ? Math.floor(g.elapsed * g.hints.length / g.secs) : 0;
    g.shown = Math.min(g.hints.length - 1, Math.max(g.manual, auto));
    if (g.elapsed >= g.secs) {
      g.elapsed = g.secs;
      clearInterval(g.timer); // stop the clock; host decides whether to award or reveal the answer
      onChange();
      return;
    }
    if (g.elapsed === g.secs - 10) navigator.vibrate?.(200);
    onChange();
  }

  function nextHint() {
    const g = game;
    if (g?.phase !== "playing") return;
    g.manual = g.shown = Math.min(g.hints.length - 1, Math.max(g.manual, g.shown) + 1);
    onChange();
  }

  function endRound(team: number | null) {
    const g = game;
    if (g?.phase !== "playing") return;
    clearInterval(g.timer);
    g.won = 0;
    g.winner = team;
    if (team !== null) {
      g.won = pointsFor(g);
      g.scores[team] = (g.scores[team] ?? 0) + g.won;
    } else g.shown = g.hints.length; // nobody got it: reveal all hints + answer
    g.phase = "result";
    onChange();
  }

  function next() {
    const g = game;
    if (g?.phase !== "result") return;
    if (g.round >= g.rounds) g.phase = "final";
    else prepRound(g);
    onChange();
  }

  function reset() {
    clearInterval(game?.timer);
    game = null;
    onChange();
  }

  return {
    newGame, startRound, nextHint, next, reset, applySettings, snap, pub,
    award: (team: number) => endRound(team),
    nobody: () => endRound(null),
    get active() { return game !== null; },
  };
}
