import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync("src/style.css", "utf8");
const blocks = [...css.matchAll(/:root\{([^}]*)\}/g)].map(m =>
  Object.fromEntries([...m[1]!.matchAll(/--([\w-]+):(#[0-9a-f]{6})/g)].map(v => [v[1]!, v[2]!])));
const light = blocks[0]!, dark = blocks[1]!;

const channels = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const luminance = (hex: string) => {
  const [r, g, b] = channels(hex).map(v => v / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};

describe("theme", () => {
  it("is white by default and follows the device's dark setting", () => {
    expect(light.bg).toBe("#ffffff");
    expect(css).toMatch(/@media \(prefers-color-scheme:dark\)\{\s*:root\{/);
  });
  it("uses a neutral dark background, not a tinted one", () => {
    for (const name of ["bg", "surface", "surface2"]) expect(new Set(channels(dark[name]!)).size, name).toBe(1);
  });
  it("defines every colour in both themes", () => {
    const used = new Set([...css.matchAll(/var\(--([\w-]+)\)/g)].map(m => m[1]!));
    for (const name of used) { expect(light, name).toHaveProperty(name); expect(dark, name).toHaveProperty(name); }
  });
  it.each([["light", light], ["dark", dark]])("has readable text in the %s theme", (_, t) => {
    for (const text of ["fg", "muted", "accent", "warn", "ok", "hints"])
      for (const bg of ["bg", "surface"]) expect(contrast(t[text]!, t[bg]!), `${text} on ${bg}`).toBeGreaterThanOrEqual(4.5);
    expect(contrast(t.ver!, t.bg!), "version").toBeGreaterThanOrEqual(4.5);
  });
});
