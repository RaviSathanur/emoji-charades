import type { AudioSource } from "./types";

/** Resolve a playable clip URL. Deezer preview links expire; always fetch fresh on Play. */
export async function resolveClipUrl(source: AudioSource, fetchImpl: typeof fetch = fetch): Promise<string | null> {
  if (source.kind === "url") return source.url;
  if (source.kind === "spotify") return null;
  try {
    const r = await fetchImpl(`/deezer/track/${source.id}`);
    if (!r.ok) return null;
    const data = (await r.json()) as { preview?: string | null };
    return data.preview || null;
  } catch {
    return null;
  }
}
