// @vitest-environment jsdom
// @vitest-environment-options {"url":"https://example.github.io/emoji-charades/?pin=ab23"}
import { expect, it, vi } from "vitest";
import type { PublicState } from "../src/types";
import { loadPage } from "./fixtures";

const mock = vi.hoisted(() => ({ player: vi.fn(), join: vi.fn(), push: (_: unknown) => {} }));
vi.mock("../src/transport", () => ({ transport: { mode: "firebase", player: mock.player } }));

it.each(["index.html", "host.html"])("%s shows the copyright", file => {
  loadPage(file);
  expect(document.querySelector("footer")!.textContent).toContain("© 2026 Ravi Sathanur");
});

it("joins from a shared link, shows the tutorial, then the game", async () => {
  loadPage("index.html");
  const names = ["A", "B"], active = () => document.querySelector(".screen.active")!.id;
  mock.player.mockResolvedValue({
    onState: (cb: (s: PublicState) => void) => { mock.push = cb as (_: unknown) => void; cb({ phase: "idle", names }); },
    join: mock.join, close() {},
  });
  expect(document.getElementById("joinPin")!.textContent).toContain("How to play");
  await import("../src/game");
  await vi.waitFor(() => expect(active()).toBe("joinName"));
  expect(mock.player).toHaveBeenCalledWith("AB23");
  expect(document.getElementById("version")!.textContent).toMatch(/^v\d+\.\d+\.\d+ \(/);

  document.querySelector<HTMLInputElement>("input[name=team][value='1']")!.checked = true;
  mock.push({ phase: "idle", names }); // a host update must not reset the chosen team
  document.getElementById("joinBtn")!.click();
  await vi.waitFor(() => expect(active()).toBe("lobby"));
  expect(mock.join).toHaveBeenCalledWith({ name: "Player", team: 1 });
  expect(document.getElementById("lobby")!.textContent).toContain("How to play");

  // Firebase leaves out empty lists, so hints and emojis can be missing
  mock.push({ phase: "ready", names, round: 1, rounds: 5, single: "", secs: 60, elapsed: 0, pts: 6, winner: -1, won: 0, title: "" });
  expect(active()).toBe("game");

  const text = (id: string) => document.getElementById(id)!.textContent;
  const round = { names, round: 1, rounds: 5, single: "", secs: 60, pts: 5, emojis: ["🎬"], hints: ["Released: 2000"], winner: -1, won: 0, title: "" };
  mock.push({ ...round, phase: "playing", elapsed: 20 });
  expect(text("timeLeft")).toBe("40s");
  mock.push({ ...round, phase: "playing", elapsed: 60 });
  expect(text("timeLeft")).toContain("Time's up");
  expect(text("phaseLabel")).toContain("Waiting for host");
  expect(text("resultBox")).toBe("");
  mock.push({ ...round, phase: "result", elapsed: 60, title: "Sample Film" });
  expect(text("resultBox")).toBe("⏰ Nobody got it!Sample Film");
  mock.push({ ...round, phase: "final", elapsed: 60, scores: [3, 9] });
  expect(active()).toBe("final");
  expect(text("winner")).toContain("B wins");
});
