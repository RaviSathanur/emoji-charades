// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Player, PublicState } from "../src/types";

type User = { email: string; isAnonymous: boolean; uid: string };
const fake = vi.hoisted(() => ({
  popup: vi.fn(), redirect: vi.fn(async () => {}), params: vi.fn(), signOut: vi.fn(async () => {}),
  user: null as null | User,
  db: {} as Record<string, unknown>, // path -> value
}));

vi.mock("firebase/app", () => ({ initializeApp: () => ({}) }));
vi.mock("firebase/auth", () => {
  const auth = { get currentUser() { return fake.user; }, authStateReady: async () => {} };
  return {
    getAuth: () => auth,
    GoogleAuthProvider: class { setCustomParameters(p: unknown) { fake.params(p); } },
    getRedirectResult: async () => null,
    signInWithPopup: () => fake.popup(),
    signInWithRedirect: () => fake.redirect(),
    signInAnonymously: async () => ({ user: { uid: "anon" } }),
    signOut: fake.signOut,
  };
});
vi.mock("firebase/database", () => {
  const snap = (path: string) => ({ val: () => fake.db[path] ?? null, exists: () => path in fake.db });
  return {
    getDatabase: () => ({}),
    ref: (_: unknown, path: string) => path,
    get: async (path: string) => snap(path),
    set: async (path: string, value: unknown) => { fake.db[path] = value; },
    onValue: (path: string, cb: (s: unknown) => void) => cb(snap(path)),
    remove: async (path: string) => { for (const k of Object.keys(fake.db)) if (k.startsWith(path)) delete fake.db[k]; },
  };
});

import { local, transport } from "../src/transport";

const HOST: User = { email: "Jane.Doe@example.com", isAnonymous: false, uid: "u1" };

beforeEach(() => {
  fake.popup.mockReset(); fake.redirect.mockClear(); fake.params.mockClear(); fake.signOut.mockClear();
  fake.user = null;
  fake.db = { "allowedHosts/jane,doe@example,com": true };
});

describe("host sign-in", () => {
  it("opens the popup within the tap itself (Safari) and shows the account picker", async () => {
    await transport.resumeHostSignIn?.(); // Firebase has loaded
    fake.popup.mockResolvedValue({ user: HOST });
    const result = transport.hostSignIn();
    expect(fake.popup).toHaveBeenCalledTimes(1); // before anything is awaited
    await expect(result).resolves.toBe(HOST.email);
    expect(fake.params).toHaveBeenCalledWith({ prompt: "select_account" });
    expect(fake.redirect).not.toHaveBeenCalled();
  });
  it("falls back to a redirect when the popup is blocked", async () => {
    fake.popup.mockRejectedValue(Object.assign(new Error("blocked"), { code: "auth/popup-blocked" }));
    await expect(transport.hostSignIn()).rejects.toThrow(/redirecting/i);
    expect(fake.redirect).toHaveBeenCalledTimes(1);
  });
  it("does not redirect when the host closes the popup", async () => {
    fake.popup.mockRejectedValue(Object.assign(new Error("closed"), { code: "auth/popup-closed-by-user" }));
    await expect(transport.hostSignIn()).rejects.toThrow("closed");
    expect(fake.redirect).not.toHaveBeenCalled();
  });
  it("signs out an account that is not on the list, so another can be picked", async () => {
    fake.popup.mockResolvedValue({ user: { ...HOST, email: "stranger@example.com" } });
    await expect(transport.hostSignIn()).rejects.toThrow("not an authorised host");
    expect(fake.signOut).toHaveBeenCalled();
  });
  it("resumes a host on page load, but not an anonymous player", async () => {
    await expect(transport.resumeHostSignIn?.()).resolves.toBeNull();
    fake.user = { ...HOST, isAnonymous: true };
    await expect(transport.resumeHostSignIn?.()).resolves.toBeNull();
    fake.user = HOST;
    await expect(transport.resumeHostSignIn?.()).resolves.toBe(HOST.email);
    expect(fake.popup).not.toHaveBeenCalled();
  });
});

describe("online game", () => {
  it("connects a player to the host's game, then closes it", async () => {
    fake.user = HOST;
    const host = await transport.host();
    expect(host.pin).toMatch(/^[A-HJ-NP-Z2-9]{4}$/);
    await host.publish({ phase: "idle", names: ["A", "B"] });

    fake.user = null;
    const player = await transport.player(host.pin.toLowerCase());
    let seen: PublicState | undefined;
    player.onState(s => { seen = s; });
    expect(seen).toEqual({ phase: "idle", names: ["A", "B"] });
    await player.join({ name: "Zed", team: 1 });
    expect(fake.db[`games/${host.pin}/players/anon`]).toEqual({ name: "Zed", team: 1 });

    await host.close();
    await expect(transport.player(host.pin)).rejects.toThrow("Game not found");
  });
  it("rejects a badly formed code", async () => {
    await expect(transport.player("A1")).rejects.toThrow("4 letters/numbers");
  });
  it("loads the catalog, and says so when there are none", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("", { status: 404 }));
    await expect(transport.catalog()).rejects.toThrow("empty");
    fake.db["catalog/movies"] = [{ title: "Sample Film" }];
    await expect(transport.catalog()).resolves.toMatchObject({ movies: [{ title: "Sample Film" }], songs: [] });
    fake.db["catalog/songs"] = [{ title: "Sample Song", kind: "song" }];
    await expect(transport.catalog()).resolves.toMatchObject({
      movies: [{ title: "Sample Film" }],
      songs: [{ title: "Sample Song", kind: "song" }],
    });
    fetchMock.mockRestore();
  });

  it("fills songs from private/catalog.json when Firebase has none", async () => {
    fake.db["catalog/movies"] = [{ title: "Sample Film" }];
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ movies: [], songs: [{ title: "Local Song", genre: "Pop" }] }), { status: 200 }),
    );
    await expect(transport.catalog()).resolves.toMatchObject({
      movies: [{ title: "Sample Film" }],
      songs: [{ title: "Local Song", kind: "song" }],
    });
    expect(fetchMock).toHaveBeenCalledWith("private/catalog.json", expect.anything());
    fetchMock.mockRestore();
  });
});

it("local mode connects a host and a player in the same browser", async () => {
  const host = await local.host();
  let players: Player[] = [];
  host.onPlayers(list => { players = list; });
  await host.publish({ phase: "idle", names: ["A"] });
  const player = await local.player(host.pin);
  await player.join({ name: "Zed", team: 0 });
  await vi.waitFor(() => expect(players).toMatchObject([{ name: "Zed", team: 0 }]));
  player.close(); await host.close();
});
