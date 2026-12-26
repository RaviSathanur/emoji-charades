import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildHints, createEngine, maskTitle } from "../src/engine";
import type { GameConfig, HostState, PublicGame, Song } from "../src/types";
import { catalog, movies, songs } from "./fixtures";

const movieCfg = (cfg: Partial<GameConfig> = {}): GameConfig => ({
  kind: "movie", names: ["A", "B"], secs: 60, rounds: 2, diff: 3,
  inds: ["Bollywood", "Hollywood"], genres: [], decades: [], ...cfg,
});

const songCfg = (cfg: Partial<GameConfig> = {}): GameConfig => ({
  kind: "song", names: ["A", "B"], secs: 60, rounds: 2, diff: 3,
  inds: [], genres: ["Pop", "Rock"], decades: ["70s", "80s", "90s", "2000s", "2010s", "2020s"], ...cfg,
});

const start = (cfg: Partial<GameConfig> = {}) => {
  const e = createEngine(catalog);
  e.newGame(movieCfg(cfg));
  return { e, pub: () => e.pub() as PublicGame, snap: () => e.snap() as HostState };
};

const startSong = (cfg: Partial<GameConfig> = {}) => {
  const e = createEngine(catalog);
  e.newGame(songCfg(cfg));
  return { e, pub: () => e.pub() as PublicGame, snap: () => e.snap() as HostState };
};

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe("ending a round", () => {
  it("a correct guess shows the title but no further hints", () => {
    const { e, pub } = start();
    e.startRound(); e.nextHint(); e.award(1);
    expect(pub().hints).toHaveLength(1);
    expect(pub().title).toMatch(/^Sample Film/);
    expect(pub()).toMatchObject({ winner: 1, won: 5, scores: [0, 5] });
  });
  it("nobody guessing reveals every hint", () => {
    const { e, pub } = start();
    e.startRound(); e.nobody();
    expect(pub().hints).toHaveLength(6);
    expect(pub()).toMatchObject({ winner: -1, won: 0 });
  });
  it("stops the clock on timeout without revealing the answer until the host does", () => {
    const { e, pub } = start();
    e.startRound(); vi.advanceTimersByTime(60_000);
    expect(pub()).toMatchObject({ phase: "playing", elapsed: 60, title: "", scores: [0, 0] });
    e.nobody();
    expect(pub()).toMatchObject({ phase: "result", winner: -1, scores: [0, 0] });
    expect(pub().title).toMatch(/^Sample Film/);
  });
  it("still accepts a hint and an award after time runs out", () => {
    const { e, pub } = start();
    e.startRound(); vi.advanceTimersByTime(60_000);
    e.nextHint(); e.award(0);
    expect(pub()).toMatchObject({ phase: "result", winner: 0, won: 5 });
  });
  it("restarts the clock when the host adds time after it ran out", () => {
    const { e, pub } = start();
    e.startRound(); vi.advanceTimersByTime(60_000);
    e.applySettings({ secs: 90 }); vi.advanceTimersByTime(10_000);
    expect(pub()).toMatchObject({ phase: "playing", secs: 90, elapsed: 70 });
  });
  it("runs at normal speed when time is changed mid-round", () => {
    const { e, pub } = start();
    e.startRound(); vi.advanceTimersByTime(10_000);
    e.applySettings({ secs: 90 }); vi.advanceTimersByTime(10_000);
    expect(pub().elapsed).toBe(20);
  });
  it("auto hints never include the answer at timeout", () => {
    const { e, pub, snap } = start({ auto: true });
    e.startRound(); vi.advanceTimersByTime(60_000);
    expect(pub().hints).toHaveLength(5);
    expect(JSON.stringify(pub())).not.toContain(snap().title);
  });
  it("cannot award the same round twice", () => {
    const { e, pub } = start();
    e.startRound(); e.award(0); e.award(0);
    expect(pub().scores).toEqual([6, 0]);
  });
});

describe("what players can see", () => {
  it("never contains the answer before the result", () => {
    const { e, pub, snap } = start();
    const title = snap().title;
    expect(JSON.stringify(pub())).not.toContain(title);
    expect(pub().emojis).toEqual([]);
    e.startRound();
    for (let i = 0; i < 10; i++) { e.nextHint(); expect(JSON.stringify(pub())).not.toContain(title); }
    expect(pub().hints).toHaveLength(5);
  });
  it("hard mode reveals emojis one at a time", () => {
    const { e, pub } = start({ hard: true });
    e.startRound();
    expect(pub().emojis).toHaveLength(1);
    e.nextHint();
    expect(pub().emojis).toHaveLength(2);
    expect(pub().hints).toEqual([]);
  });
  it("masks the first letter of each word", () => expect(maskTitle("Abcd 12")).toBe("_ _ C _   1 2"));
});

describe("game flow", () => {
  it("does not repeat movies and finishes after the last round", () => {
    const { e, pub, snap } = start({ rounds: 12 });
    const seen = new Set<string>();
    for (let i = 0; i < 12; i++) { seen.add(snap().title); e.startRound(); e.award(0); e.next(); }
    expect(seen.size).toBe(12);
    expect(pub().phase).toBe("final");
  });
  it("auto mode gives hints on a schedule", () => {
    const { e, pub } = start({ auto: true });
    e.startRound(); vi.advanceTimersByTime(20_000);
    expect(pub().hints).toHaveLength(2);
  });
  it("raising the difficulty swaps an unstarted movie", () => {
    const { e, snap } = start({ diff: 1 });
    e.applySettings({ minDiff: 3 });
    expect(snap().cardDiff).toBe(3);
  });
  it("does not start without enough movies", () => expect(start({ rounds: 50 }).e.active).toBe(false));
});

describe("songs mode", () => {
  it("filters by genre and decade intersection", () => {
    const { e, snap } = startSong({ genres: ["Pop"], decades: ["80s"], rounds: 1, diff: 3 });
    expect(e.active).toBe(true);
    expect(snap().title).toMatch(/^Sample Song/);
    expect(snap().kind).toBe("song");
  });
  it("includes an audio hint when deezerId is set", () => {
    const withDeezer = songs.find(s => s.deezerId && !s.clip)!;
    const hints = buildHints(withDeezer, { hard: false });
    expect(hints.some(h => h.type === "audio" && h.source.kind === "deezer")).toBe(true);
  });
  it("prefers a local intro clip over Deezer", () => {
    const both: Song = { ...songs[0]!, deezerId: 99, clip: "private/clips/intro.mp3" };
    const hints = buildHints(both, { hard: false });
    const audio = hints.find(h => h.type === "audio");
    expect(audio).toMatchObject({ type: "audio", source: { kind: "url", url: "private/clips/intro.mp3" } });
  });
  it("gives every song a host-only Spotify hint that carries no title", () => {
    const plain: Song = { ...songs[2]!, deezerId: undefined, clip: undefined };
    const audio = buildHints(plain, { hard: false }).filter(h => h.type === "audio");
    expect(audio).toEqual([{ type: "audio", source: { kind: "spotify" }, label: "Play intro", spotify: true }]);
    expect(JSON.stringify(audio)).not.toContain(plain.title);
  });
  it("never publishes Spotify-only hints or the spotify flag to players", () => {
    const plain: Song = { ...songs[2]!, deezerId: undefined, clip: undefined };
    const e = createEngine({ movies: [], songs: [plain] });
    e.newGame(songCfg({ genres: [plain.genre], decades: [plain.decade], rounds: 1, diff: 3 }));
    e.startRound();
    for (let i = 0; i < 10; i++) e.nextHint();
    const hints = (e.pub() as PublicGame).hints ?? [];
    expect(hints.some(h => h.type === "audio")).toBe(false);
    expect(JSON.stringify(e.pub())).not.toContain("spotify");
  });
  it("publishes typed audio hints to players", () => {
    const only = movies.slice(0, 0);
    const pack = { movies: only, songs: [songs.find(s => s.deezerId)!] };
    const e = createEngine(pack);
    e.newGame(songCfg({
      genres: [pack.songs[0]!.genre], decades: [pack.songs[0]!.decade], rounds: 1, diff: 3,
    }));
    e.startRound();
    for (let i = 0; i < 10; i++) e.nextHint();
    const audio = (e.pub() as PublicGame).hints?.find(h => h.type === "audio");
    expect(audio).toMatchObject({ type: "audio", source: { kind: "deezer", id: pack.songs[0]!.deezerId } });
    expect(audio).not.toHaveProperty("spotify");
  });
  it("does not start a song game without enough matching songs", () => {
    expect(startSong({ genres: ["Bollywood"], decades: ["70s"], rounds: 5 }).e.active).toBe(false);
  });
});
