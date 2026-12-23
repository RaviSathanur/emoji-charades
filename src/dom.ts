function find<T extends HTMLElement>(id: string, type: new () => T): T {
  const el = document.getElementById(id);
  if (!(el instanceof type)) throw new Error(`Missing or unexpected element #${id}`);
  return el;
}

export const $ = (id: string) => find(id, HTMLElement);
export const input = (id: string) => find(id, HTMLInputElement);
export const select = (id: string) => find(id, HTMLSelectElement);
export const button = (id: string) => find(id, HTMLButtonElement);

const ENTITIES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };
export const esc = (s: unknown) => String(s).replace(/[&<>"]/g, c => ENTITIES[c]!);
export const errorText = (e: unknown, fallback: string) => (e instanceof Error && e.message) || fallback;

/** Version label in the page footer, e.g. "v1.1.0 (abc1234)". Values are filled in at build time. */
export function showVersion() {
  $("version").textContent = `v${__APP_VERSION__} (${__APP_COMMIT__})`;
}
