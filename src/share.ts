/** Folder the site lives in, whatever the host page is called (/host.html and /host both work on GitHub Pages). */
export const siteUrl = (href: string) => new URL("./", href).href;

export function joinLink(href: string, pin: string) {
  const u = new URL(siteUrl(href));
  u.searchParams.set("pin", pin);
  return u.href;
}

/** TinyURL blocks calls from other sites' scripts, so this is opened in a tab, where it shows the short link. */
export const tinyUrlPage = (link: string) => "https://tinyurl.com/api-create.php?url=" + encodeURIComponent(link);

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
