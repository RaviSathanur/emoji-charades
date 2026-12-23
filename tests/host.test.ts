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

beforeEach(async () => {
  loadPage("host.html");
  published = [];
  const transport: Transport = {
    mode: "firebase",
    hostSignIn: async () => "", catalog: async () => movies,
    player: async () => { throw new Error("unused"); },
    host: async () => ({ pin: "AB23", publish: s => { published.push(s); }, onPlayers: cb => cb([{ id: "1", name: "<b>Zed</b>", team: 0 }]), close() {} }),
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
