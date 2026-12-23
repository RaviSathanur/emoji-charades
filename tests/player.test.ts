// @vitest-environment jsdom
// @vitest-environment-options {"url":"https://example.github.io/emoji-charades/?pin=ab23"}
import { expect, it, vi } from "vitest";
import type { PublicState } from "../src/types";
import { loadPage } from "./fixtures";

const mock = vi.hoisted(() => ({ player: vi.fn(), join: vi.fn(), push: (_: unknown) => {} }));
vi.mock("../src/transport", () => ({ transport: { mode: "firebase", player: mock.player } }));

it("joins from a shared link, shows the tutorial, then the game", async () => {
  loadPage("index.html");
  const names = ["A", "B"], active = () => document.querySelector(".screen.active")!.id;
  mock.player.mockResolvedValue({
    onState: (cb: (s: PublicState) => void) => { mock.push = cb as (_: unknown) => void; cb({ phase: "idle", names }); },
    join: mock.join, close() {},
  });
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
});
