import { describe, expect, it, vi } from "vitest";
import { resolveClipUrl } from "../src/deezer";

describe("resolveClipUrl", () => {
  it("returns local urls as-is", async () => {
    await expect(resolveClipUrl({ kind: "url", url: "private/clips/a.mp3" })).resolves.toBe("private/clips/a.mp3");
  });
  it("fetches a fresh Deezer preview", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ preview: "https://cdn.example/p.mp3" }), { status: 200 }));
    await expect(resolveClipUrl({ kind: "deezer", id: 42 }, fetchImpl as unknown as typeof fetch))
      .resolves.toBe("https://cdn.example/p.mp3");
    expect(fetchImpl).toHaveBeenCalledWith("/deezer/track/42");
  });
  it("returns null when preview is missing or the request fails", async () => {
    const empty = vi.fn(async () => new Response(JSON.stringify({ preview: "" }), { status: 200 }));
    await expect(resolveClipUrl({ kind: "deezer", id: 1 }, empty as unknown as typeof fetch)).resolves.toBeNull();
    const bad = vi.fn(async () => new Response("", { status: 500 }));
    await expect(resolveClipUrl({ kind: "deezer", id: 1 }, bad as unknown as typeof fetch)).resolves.toBeNull();
  });
});
