// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { challengeFor, completeLogin, findTrack, pickTrack, playIntro, stopIntro, setDevice, isIntroPlaying } from "../src/spotify";

const item = (name: string, artist: string, uri = `spotify:track:${name}`) => ({ uri, name, artists: [{ name: artist }] });

describe("pickTrack", () => {
  it("prefers the studio track over live/remix versions", () => {
    const items = [item("Song (Live)", "Some Artist", "live"), item("Song - Remix", "Some Artist", "remix"), item("Song", "Some Artist", "studio")];
    expect(pickTrack(items, "Song", "Some Artist")).toBe("studio");
  });
  it("requires the artist to match", () => {
    expect(pickTrack([item("Song", "Cover Band")], "Song", "Some Artist")).toBeNull();
  });
});

describe("PKCE", () => {
  it("matches the RFC 7636 example challenge", async () => {
    expect(await challengeFor("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")).toBe("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
  });
});

describe("playback", () => {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  beforeEach(() => {
    localStorage.clear(); sessionStorage.clear(); calls.length = 0; vi.useFakeTimers();
    localStorage.setItem("ec_spotify_tok", JSON.stringify({ access: "a", refresh: "r", exp: Date.now() + 3_600_000 }));
    setDevice("dev1");
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      if (url.includes("/search")) return new Response(JSON.stringify({ tracks: { items: [item("Song", "Some Artist", "spotify:track:xyz")] } }), { status: 200 });
      return new Response(null, { status: 204 });
    }));
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it("finds a track once and caches it", async () => {
    expect(await findTrack("Song", "Some Artist")).toBe("spotify:track:xyz");
    await findTrack("Song", "Some Artist");
    expect(calls.filter(c => c.url.includes("/search"))).toHaveLength(1);
  });

  it("plays from 0:00 on the chosen device and pauses after 30s", async () => {
    await playIntro("Song", "Some Artist", "dev1");
    const play = calls.find(c => c.url.includes("/me/player/play"))!;
    expect(play.url).toContain("device_id=dev1");
    expect(JSON.parse(play.init!.body as string)).toEqual({ uris: ["spotify:track:xyz"], position_ms: 0 });
    expect(isIntroPlaying()).toBe(true);
    await vi.advanceTimersByTimeAsync(29_000);
    expect(calls.some(c => c.url.includes("/pause"))).toBe(false);
    await vi.advanceTimersByTimeAsync(1_500);
    expect(calls.some(c => c.url.includes("/me/player/pause") && c.url.includes("dev1"))).toBe(true);
    expect(isIntroPlaying()).toBe(false);
  });

  it("stopIntro pauses immediately and cancels the timer", async () => {
    await playIntro("Song", "Some Artist", "dev1");
    await stopIntro();
    await vi.advanceTimersByTimeAsync(40_000);
    expect(calls.filter(c => c.url.includes("/pause"))).toHaveLength(1);
  });

  it("explains a missing Premium account", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => url.includes("/search")
      ? new Response(JSON.stringify({ tracks: { items: [item("Song", "Some Artist")] } }), { status: 200 })
      : new Response(JSON.stringify({ error: { reason: "PREMIUM_REQUIRED", message: "x" } }), { status: 403 })));
    await expect(playIntro("Song", "Some Artist", "dev1")).rejects.toThrow(/Premium/);
  });
});

describe("completeLogin", () => {
  it("does nothing without a code", async () => {
    expect(await completeLogin()).toBeNull();
  });
});
