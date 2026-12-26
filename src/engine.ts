// GAME ENGINE (runs ONLY on the host page, so it is the single authority for the game).
//   snap() = full private state for the host UI (answers, all hints, why-notes)
//   pub()  = REDACTED public state for players/TV (only what has been revealed)
import type {
  Card, CardKind, Catalog, GameConfig, Hint, HostState, LiveSettings, Lobby, Movie, Phase, PublicState, Song,
} from "./types";


interface Game {
  kind: CardKind;
  names: string[];
  scores: number[];
  secs: number;
  rounds: number;
  single: string | null;
  hard: boolean;
  auto: boolean;
  deck: Card[];
  inds: string[];
  genres: string[];
  decades: string[];
  used: Set<string>;
  minDiff: number;
  round: number;
  phase: Phase;
  elapsed: number;
  shown: number;
  manual: number;
  card: Card;
  hints: Hint[];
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

function isSong(c: Card): c is Song {
  return (c as Song).kind === "song";
}

function text(s: string): Hint {
  return { type: "text", text: s };
}

/** Hides letters (always the first of each word); digits and punctuation stay visible. */
export function maskTitle(title: string) {
  return title.split(" ").map(w => [...w].map((c, i) => {
    if (!/[A-Za-z]/.test(c)) return c;
    return i > 0 && i % 3 === 2 ? c.toUpperCase() : "_";
  }).join(" ")).join("   ");
}

export function clipSource(c: Song): Extract<Hint, { type: "audio" }> {
  const base = fileOrPreview(c);
  // spotify:true lets the host page play the real intro via Spotify Connect; the title never rides in the hint.
  return base ? { ...base, spotify: true } : { type: "audio", source: { kind: "spotify" }, label: "Play intro", spotify: true };
}

function fileOrPreview(c: Song): Extract<Hint, { type: "audio" }> | null {
  // Prefer a local intro file (starts at 0:00). Deezer's 30s MP3 usually starts mid-song (the hook),
  // which often gives the answer away — keep it only as a fallback.
  if (c.clip) return { type: "audio", source: { kind: "url", url: c.clip, from: c.clipFrom ?? "start" }, label: c.clipFrom === "preview" ? "Play clip" : "Play intro" };
  if (c.deezerId) return { type: "audio", source: { kind: "deezer", id: c.deezerId }, label: "Play clip" };
  return null;
}

export function buildHints(c: Card, opts: { skipIndustry?: boolean; skipGenre?: boolean; skipDecade?: boolean; hard: boolean }): Hint[] {
  let mid: Hint[];
  if (isSong(c)) {
    const info = shuffle([
      ...(opts.skipGenre ? [] : [text(`Genre: ${c.genre}`)]),
      ...(opts.skipDecade ? [] : [text(`Decade: ${c.decade}`)]),
      text(`Released: ${c.year}`),
      text(`Artist: ${c.artist}`),
    ]);
    const clip = clipSource(c);
    mid = [...info, clip, text(`Hook: ${c.hook}`)];
  } else {
    const m = c as Movie;
    mid = [
      ...shuffle([
        ...(opts.skipIndustry ? [] : [text(`Industry: ${m.industry}`)]),
        text(`Released: ${m.year}`),
        text(`Starring: ${m.cast}`),
      ]),
      text(`Story: ${m.story}`),
    ];
  }
  const hardEmojis = opts.hard ? c.emojis.map(e => text(e)) : [];
  return [...hardEmojis, ...mid, text(`Title: ${maskTitle(c.title)}`), text(`Answer: ${c.title}`)];
}

function moviePool(movies: Movie[], cfg: GameConfig) {
  return movies.filter(x => cfg.inds.includes(x.industry) && x.diff <= cfg.diff);
}

function songPool(songs: Song[], cfg: GameConfig) {
  return songs.filter(x => cfg.genres.includes(x.genre) && cfg.decades.includes(x.decade) && x.diff <= cfg.diff);
}

function poolFor(catalog: Catalog, cfg: GameConfig): Card[] {
  return cfg.kind === "song" ? songPool(catalog.songs, cfg) : moviePool(catalog.movies, cfg);
}

function allForKind(catalog: Catalog, g: Game): Card[] {
  if (g.kind === "song") {
    return catalog.songs.filter(x => g.genres.includes(x.genre) && g.decades.includes(x.decade));
  }
  return catalog.movies.filter(x => g.inds.includes(x.industry));
}

export type Engine = ReturnType<typeof createEngine>;

export function createEngine(catalog: Catalog, onChange: () => void = () => {}) {
  let game: Game | null = null;
  const pointsFor = (g: Game) => Math.max(1, g.hints.length - g.shown);

  function snap(): HostState | Lobby {
    const g = game;
    if (!g) return { phase: "idle" };
    return {
      phase: g.phase, kind: g.kind, names: g.names, scores: g.scores, round: g.round, rounds: g.rounds,
      single: g.single, minDiff: g.minDiff, cardDiff: g.card.diff, auto: g.auto, hard: g.hard, curHard: g.curHard, nEmoji: g.nEmoji,
      secs: g.secs, elapsed: g.elapsed, shown: g.shown, hints: g.hints, pts: pointsFor(g),
      title: g.card.title, emojis: g.card.emojis, why: g.card.why.split("|"),
      winner: g.winner, won: g.won,
    };
  }

  /** Players cannot use the host's Spotify: drop Spotify-only hints and strip the flag from the rest. */
  function forPlayers(h: Hint): Hint[] {
    if (h.type !== "audio" || !h.spotify) return [h];
    if (h.source.kind === "spotify") return [];
    const { spotify: _s, ...rest } = h;
    return [rest];
  }

  function pub(): PublicState {
    const g = game;
    if (!g) return { phase: "idle" };
    const ready = g.phase === "ready";
    const emojiHints = g.hints.slice(0, Math.min(g.shown, g.nEmoji));
    return {
      phase: g.phase, kind: g.kind, names: g.names, scores: g.scores, round: g.round, rounds: g.rounds, single: g.single ?? "",
      secs: g.secs, elapsed: g.elapsed, pts: pointsFor(g),
      emojis: ready ? [] : g.curHard
        ? emojiHints.map(h => (h.type === "text" ? h.text : ""))
        : g.card.emojis,
      hints: ready ? [] : g.hints.slice(g.nEmoji, Math.max(g.nEmoji, g.shown)).flatMap(forPlayers),
      winner: g.winner ?? -1, won: g.won,
      title: g.phase === "result" ? g.card.title : "",
    };
  }

  function newGame(cfg: GameConfig) {
    clearInterval(game?.timer);
    const pool = poolFor(catalog, cfg);
    if (!pool.length || pool.length < cfg.rounds) return;
    const single = cfg.kind === "song"
      ? (cfg.genres.length === 1 ? cfg.genres[0]! : cfg.decades.length === 1 ? cfg.decades[0]! : null)
      : (cfg.inds.length === 1 ? cfg.inds[0]! : null);
    game = {
      kind: cfg.kind, names: cfg.names, scores: cfg.names.map(() => 0), secs: cfg.secs, rounds: cfg.rounds,
      single, hard: !!cfg.hard, auto: !!cfg.auto,
      deck: shuffle(pool), inds: cfg.inds, genres: cfg.genres, decades: cfg.decades,
      used: new Set(), minDiff: 1, round: 0, phase: "ready",
      elapsed: 0, shown: 0, manual: 0, card: pool[0]!, hints: [], curHard: false, nEmoji: 0, winner: null, won: 0,
    };
    prepRound(game);
    onChange();
  }

  function drawCard(g: Game): Card {
    let card: Card | undefined;
    for (let k = g.deck.length - 1; k >= 0 && !card; k--) {
      if (g.deck[k]!.diff >= g.minDiff) card = g.deck.splice(k, 1)[0];
    }
    if (!card) {
      const all = allForKind(catalog, g);
      const unused = all.filter(x => !g.used.has(x.title));
      let cand = unused.filter(x => x.diff >= g.minDiff);
      if (!cand.length) cand = g.deck.length ? g.deck.slice(-1) : unused;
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

  function setupCard(g: Game) {
    g.curHard = g.hard;
    const song = isSong(g.card);
    g.hints = buildHints(g.card, {
      skipIndustry: !song && !!g.single,
      skipGenre: song && g.genres.length === 1,
      skipDecade: song && g.decades.length === 1,
      hard: g.curHard,
    });
    g.nEmoji = g.curHard ? g.card.emojis.length : 0;
    g.shown = g.manual = g.curHard ? 1 : 0;
  }

  function applySettings(m: LiveSettings) {
    const g = game;
    if (!g) return;
    if (m.hard !== undefined) {
      g.hard = m.hard;
      if (g.phase === "ready") setupCard(g);
    }
    if (m.auto !== undefined) g.auto = m.auto;
    if (m.minDiff) {
      g.minDiff = Math.min(3, Math.max(1, m.minDiff));
      if (g.phase === "ready" && g.card.diff < g.minDiff) {
        g.used.delete(g.card.title);
        g.deck.unshift(g.card);
        g.card = drawCard(g);
        setupCard(g);
      }
    }
    if (m.secs) {
      const min = g.phase === "playing" ? g.elapsed + 5 : 10;
      g.secs = Math.min(600, Math.max(min, Math.round(m.secs)));
      if (g.phase === "playing" && g.elapsed < g.secs) {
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
    const auto = g.auto ? Math.floor(g.elapsed * g.hints.length / g.secs) : 0;
    g.shown = Math.min(g.hints.length - 1, Math.max(g.manual, auto));
    if (g.elapsed >= g.secs) {
      g.elapsed = g.secs;
      clearInterval(g.timer);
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
    } else g.shown = g.hints.length;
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
