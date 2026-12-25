/** Folder the site lives in, whatever the host page is called (/host.html and /host both work on GitHub Pages). */
export const siteUrl = (href: string) => new URL("./", href).href;

export function joinLink(href: string, pin: string) {
  const u = new URL(siteUrl(href));
  u.searchParams.set("pin", pin);
  return u.href;
}

// Permanent TinyURL of the live site. TinyURL passes ?pin=... through, so it works for every game and
// nothing has to be requested (TinyURL blocks calls from other sites' scripts).
const LIVE_SITE = "https://ravisathanur.github.io/emoji-charades/";
const LIVE_TINY = "https://tinyurl.com/23a29qjm";

/** Short join link, or null when not on the live site (e.g. localhost). */
export const shortLink = (href: string, pin: string) =>
  siteUrl(href) === LIVE_SITE ? `${LIVE_TINY}?pin=${encodeURIComponent(pin)}` : null;

export const normPin = (p: string | null | undefined) => (p ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");

/** Copies the text of a visible input. Leaves it selected if copying is blocked, so Ctrl+C works. */
export async function copyFrom(field: HTMLInputElement): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(field.value);
    return true;
  } catch {
    field.focus();
    field.select();
    try { return document.execCommand("copy"); } catch { return false; }
  }
}
