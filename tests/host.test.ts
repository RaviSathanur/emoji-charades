// @vitest-environment jsdom
// @vitest-environment-options {"url":"https://ravisathanur.github.io/emoji-charades/host"}
import { beforeEach, expect, it, vi } from "vitest";
import { startHost } from "../src/host";
import { shortLink } from "../src/share";
import type { PublicState, Transport } from "../src/types";
import { catalog, loadPage } from "./fixtures";

const LINK = "https://tinyurl.com/23a29qjm?pin=AB23";
const FULL = "https://ravisathanur.github.io/emoji-charades/?pin=AB23";
const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const click = (id: string) => el(id).click();
const clipboard = (writeText: (s: string) => Promise<void>) =>
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
let published: PublicState[];
let hostCalls = 0;
let closed: string[] = [];

beforeEach(async () => {
  loadPage("host.html");
  published = [];
  hostCalls = 0;
  closed = [];
  const pins = ["AB23", "CD45", "EF67"];
  const transport: Transport = {
    mode: "firebase",
    hostSignIn: async () => "", catalog: async () => catalog,
    player: async () => { throw new Error("unused"); },
    host: async () => {
      const pin = pins[hostCalls++]!;
      return {
        pin,
        publish: s => { published.push(s); },
        onPlayers: cb => cb(pin === "AB23" ? [{ id: "1", name: "<b>Zed</b>", team: 0 }] : []),
        close: () => { closed.push(pin); },
      };
    },
  };
  await startHost(catalog, transport);
});

it("copies the short link by default, even when the page is opened as /host", async () => {
  const write = vi.fn(async () => {});
  clipboard(write);
  click("copyLinkBtn");
  await vi.waitFor(() => expect(el("shareMsg").textContent).toContain("copied"));
  expect(write).toHaveBeenCalledWith(LINK);
});

it("selects the link when the browser blocks copying", async () => {
  clipboard(async () => { throw new Error("blocked"); });
  click("copyLinkBtn");
  await vi.waitFor(() => expect(el("shareMsg").textContent).toContain("Ctrl+C"));
  const f = el<HTMLInputElement>("shareUrl");
  expect(f.value.slice(f.selectionStart!, f.selectionEnd!)).toBe(LINK);
});

it("can copy the full link instead, then the short one again", async () => {
  const write = vi.fn(async (_: string) => {});
  clipboard(write);
  click("copyFullBtn"); click("copyLinkBtn");
  await vi.waitFor(() => expect(write.mock.calls).toEqual([[FULL], [LINK]]));
});

it("has no short link away from the live site", () => {
  expect(shortLink("http://localhost:4173/host.html", "AB23")).toBeNull();
});

it("runs a round and escapes player names", () => {
  expect(el("roster").querySelector("b b")).toBeNull();
  expect(el("roster").textContent).toContain("<b>Zed</b>");
  click("start"); click("startBtn");
  el("teamBtns").querySelector("button")!.click();
  expect(el("resultMsg").textContent).toContain("Team Masala +6");
  expect(published.at(-1)).toMatchObject({ phase: "result", winner: 0, hints: [] });
});

it("waits for the host to reveal the answer after time runs out", () => {
  vi.useFakeTimers();
  try {
    click("start"); click("startBtn");
    vi.advanceTimersByTime(90_000);
    expect(el("timeLeft").textContent).toContain("Time's up");
    expect(el("ctlPlay").classList.contains("hidden")).toBe(false);
    expect(published.at(-1)).toMatchObject({ phase: "playing", title: "" });
    click("nobodyBtn");
    expect(published.at(-1)).toMatchObject({ phase: "result", winner: -1, title: el("title").textContent });
  } finally { vi.useRealTimers(); }
});

it("creates a fresh game with a new code, without signing in again", async () => {
  const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValue(true);
  click("createGameBtn");
  expect(hostCalls).toBe(1); // cancelled: still in the first lobby
  click("start"); click("startBtn");
  click("createGameBtn");
  await vi.waitFor(() => expect(el("pin").textContent).toBe("CD45"));
  expect(hostCalls).toBe(2);
  expect(closed).toEqual(["AB23"]);
  expect(el<HTMLInputElement>("shareUrl").value).toBe("https://tinyurl.com/23a29qjm?pin=CD45");
  expect(el("setup").classList.contains("hidden")).toBe(false);
  expect(el("panel").classList.contains("hidden")).toBe(true);
  expect(published.at(-1)).toMatchObject({ phase: "idle" });
  confirm.mockRestore();
});
