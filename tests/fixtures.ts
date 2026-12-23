import { readFileSync } from "node:fs";
import type { Movie } from "../src/types";

// Made-up films: this repo is public, so real titles must not appear in tests.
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

export function loadPage(file: string) {
  const html = readFileSync(file, "utf8");
  document.body.innerHTML = new DOMParser().parseFromString(html, "text/html").body.innerHTML;
}
