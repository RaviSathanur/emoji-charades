import { esc } from "./dom";
import { INTRO_SECS, SpotifyError, getDevice, isConnected, isIntroPlaying, playIntro, stopIntro } from "./spotify";
import type { Hint } from "./types";

/** Host-page context so a Spotify hint knows which song to play (never stored in the hint). */
export interface ClipContext { spotify?: { title: string; artist: string } }

function asHint(h: Hint | string): Hint {
  return typeof h === "string" ? { type: "text", text: h } : h;
}

/** Render typed hints into an <ol>/<ul>. Audio rows get Play + Pause (Play always restarts from 0). */
export function renderHintsHtml(hints: Array<Hint | string>, classFor?: (i: number, h: Hint) => string): string {
  return hints.map((raw, i) => {
    const h = asHint(raw);
    const cls = classFor?.(i, h);
    const attr = cls ? ` class="${cls}"` : "";
    if (h.type === "text") return `<li${attr}>${esc(h.text)}</li>`;
    const ready = isConnected() && !!getDevice();
    const via = ready
      ? `<span class="clipMeta sub small"> Intro from start via Spotify · first ${INTRO_SECS}s</span>`
      : `<span class="clipMeta sub small"> Connect Spotify (top of page) to play the intro</span>`;
    return `<li${attr}><span class="clipControls" data-spotify="1">`
      + `<button type="button" class="ghost small clipPlay">▶ Play</button>`
      + `<button type="button" class="ghost small clipPause" disabled>⏸ Pause</button>`
      + `</span>${via}</li>`;
  }).join("");
}

function setPlaying(playBtn: HTMLButtonElement, pauseBtn: HTMLButtonElement, playing: boolean) {
  playBtn.disabled = false;
  pauseBtn.disabled = !playing;
  playBtn.textContent = "▶ Play";
}

export function wireClipButtons(root: ParentNode, ctx: ClipContext = {}): void {
  root.querySelectorAll<HTMLElement>("span.clipControls").forEach(box => {
    if (box.dataset.wired === "1") return;
    box.dataset.wired = "1";
    const playBtn = box.querySelector<HTMLButtonElement>("button.clipPlay")!;
    const pauseBtn = box.querySelector<HTMLButtonElement>("button.clipPause")!;

    if (isIntroPlaying()) pauseBtn.disabled = false; // survives the host re-rendering every tick

    pauseBtn.onclick = () => {
      void stopIntro();
      setPlaying(playBtn, pauseBtn, false);
    };

    playBtn.onclick = async () => {
      if (!isConnected() || !getDevice()) {
        playBtn.textContent = isConnected() ? "Pick a device" : "Connect Spotify";
        return;
      }
      if (!ctx.spotify) return;
      playBtn.disabled = true;
      playBtn.textContent = "Loading…";
      try {
        await playIntro(ctx.spotify.title, ctx.spotify.artist, getDevice()!);
        setPlaying(playBtn, pauseBtn, true);
      } catch (e) {
        playBtn.disabled = false;
        playBtn.textContent = "▶ Play";
        playBtn.title = e instanceof SpotifyError ? e.message : "Spotify playback failed";
        const meta = box.parentElement?.querySelector(".clipMeta");
        if (meta) meta.textContent = " " + playBtn.title;
      }
    };
  });
}
