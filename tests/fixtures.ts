import { readFileSync } from "node:fs";
import type { Catalog, Movie, Song } from "../src/types";

// Made-up titles: this repo is public, so real titles must not appear in tests.
export const movies: Movie[] = Array.from({ length: 12 }, (_, i) => ({
  title: `Sample Film ${i}`,
  industry: i % 2 ? "Hollywood" : "Bollywood",
  diff: (i % 3) + 1,
  emojis: ["🎬", "🍿", "⭐"],
  year: 2000 + i,
  cast: "Some Actor",
  story: "Something happens.",
  why: "one|two|three",
}));

export const songs: Song[] = Array.from({ length: 12 }, (_, i) => ({
  kind: "song",
  title: `Sample Song ${i}`,
  genre: i % 2 ? "Pop" : "Rock",
  decade: ["70s", "80s", "90s", "2000s", "2010s", "2020s"][i % 6]!,
  diff: (i % 3) + 1,
  emojis: ["🎤", "🎶", "⭐"],
  year: 1970 + i * 4,
  artist: "Some Artist",
  hook: "Something catchy happens.",
  why: "one|two|three",
  ...(i % 3 === 0 ? { deezerId: 1000 + i } : {}),
  ...(i === 1 ? { clip: "tests/fixtures/beep.mp3" } : {}),
}));

export const catalog: Catalog = { movies, songs };

export function loadPage(file: string) {
  const html = readFileSync(file, "utf8");
  document.body.innerHTML = new DOMParser().parseFromString(html, "text/html").body.innerHTML;
}
