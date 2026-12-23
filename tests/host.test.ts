// @vitest-environment jsdom
// @vitest-environment-options {"url":"https://example.github.io/emoji-charades/host"}
import { beforeEach, expect, it, vi } from "vitest";
import { startHost } from "../src/host";
import type { PublicState, Transport } from "../src/types";
import { loadPage, movies } from "./fixtures";

const LINK = "https://example.github.io/emoji-charades/?pin=AB23";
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
    hostSignIn: async () => "", catalog: async () => movies,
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
  await startHost(movies, transport);
});

it("copies a player link, even when the page is opened as /host", async () => {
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

it("opens the short link in a new tab", () => {
  const open = vi.spyOn(window, "open").mockReturnValue(null);
  click("tinyBtn");
  expect(open.mock.calls[0]![0]).toBe("https://tinyurl.com/api-create.php?url=" + encodeURIComponent(LINK));
});

it("runs a round and escapes player names", () => {
  expect(el("roster").querySelector("b b")).toBeNull();
  expect(el("roster").textContent).toContain("<b>Zed</b>");
  click("start"); click("startBtn");
  el("teamBtns").querySelector("button")!.click();
  expect(el("resultMsg").textContent).toContain("Team Masala +6");
  expect(published.at(-1)).toMatchObject({ phase: "result", winner: 0, hints: [] });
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
  expect(el<HTMLInputElement>("shareUrl").value).toBe("https://example.github.io/emoji-charades/?pin=CD45");
  expect(el("setup").classList.contains("hidden")).toBe(false);
  expect(el("panel").classList.contains("hidden")).toBe(true);
  expect(published.at(-1)).toMatchObject({ phase: "idle" });
  confirm.mockRestore();
});
