import { esc } from "./dom";
import { resolveClipUrl } from "./deezer";
import type { AudioSource, Hint } from "./types";

/** Max seconds to play so a mid-song Deezer hook does not run the full giveaway preview. */
export const CLIP_PLAY_SECS = 12;

function asHint(h: Hint | string): Hint {
  return typeof h === "string" ? { type: "text", text: h } : h;
}

function getClipAudio(): HTMLAudioElement {
  let audio = document.getElementById("clipAudio") as HTMLAudioElement | null;
  if (!audio) {
    audio = document.createElement("audio");
    audio.id = "clipAudio";
    audio.preload = "auto";
    document.body.appendChild(audio);
  }
  return audio;
}

/** Render typed hints into an <ol>/<ul>. Audio rows get Play + Pause (Play always restarts from 0). */
export function renderHintsHtml(hints: Array<Hint | string>, classFor?: (i: number, h: Hint) => string): string {
  return hints.map((raw, i) => {
    const h = asHint(raw);
    const cls = classFor?.(i, h);
    const attr = cls ? ` class="${cls}"` : "";
    if (h.type === "text") return `<li${attr}>${esc(h.text)}</li>`;
    const payload = esc(JSON.stringify(h.source));
    const deezer = h.source.kind === "deezer";
    const via = deezer
      ? `<span class="clipMeta sub small"> Deezer preview (often mid-song) · first ${CLIP_PLAY_SECS}s</span>`
      : `<span class="clipMeta sub small"> Intro from start · first ${CLIP_PLAY_SECS}s</span>`;
    return `<li${attr}><span class="clipControls" data-clip="${payload}">`
      + `<button type="button" class="ghost small clipPlay">▶ Play</button>`
      + `<button type="button" class="ghost small clipPause" disabled>⏸ Pause</button>`
      + `</span>${via}</li>`;
  }).join("");
}

function setPlaying(playBtn: HTMLButtonElement, pauseBtn: HTMLButtonElement, playing: boolean) {
  // Play stays enabled so the host can restart from 0:00 while a clip is going.
  playBtn.disabled = false;
  pauseBtn.disabled = !playing;
  playBtn.textContent = "▶ Play";
}

export function wireClipButtons(root: ParentNode): void {
  const audio = getClipAudio();

  root.querySelectorAll<HTMLElement>("span.clipControls").forEach(box => {
    if (box.dataset.wired === "1") return;
    box.dataset.wired = "1";
    const playBtn = box.querySelector<HTMLButtonElement>("button.clipPlay")!;
    const pauseBtn = box.querySelector<HTMLButtonElement>("button.clipPause")!;
    let stopTimer: ReturnType<typeof setTimeout> | undefined;
    let loadedUrl: string | null = null;

    const clearStop = () => { if (stopTimer !== undefined) { clearTimeout(stopTimer); stopTimer = undefined; } };

    const stopAtCap = () => {
      clearStop();
      const left = Math.max(0, CLIP_PLAY_SECS - audio.currentTime) * 1000;
      stopTimer = setTimeout(() => {
        audio.pause();
        setPlaying(playBtn, pauseBtn, false);
      }, left);
    };

    pauseBtn.onclick = () => {
      clearStop();
      audio.pause();
      setPlaying(playBtn, pauseBtn, false);
    };

    playBtn.onclick = async () => {
      const raw = box.getAttribute("data-clip");
      if (!raw) return;
      let source: AudioSource;
      try { source = JSON.parse(raw); }
      catch {
        playBtn.textContent = "Unavailable";
        playBtn.disabled = true;
        return;
      }

      playBtn.disabled = true;
      playBtn.textContent = "Loading…";
      const url = await resolveClipUrl(source);
      if (!url) {
        playBtn.textContent = "Unavailable";
        return;
      }

      // Fresh source or same: always start from the beginning of the clip file.
      if (loadedUrl !== url) {
        audio.src = url;
        loadedUrl = url;
      }
      clearStop();
      audio.pause();
      audio.currentTime = 0;

      try {
        await audio.play();
      } catch {
        playBtn.textContent = "Unavailable";
        playBtn.disabled = true;
        return;
      }

      setPlaying(playBtn, pauseBtn, true);
      playBtn.textContent = "▶ Play";
      stopAtCap();
      audio.onended = () => {
        clearStop();
        setPlaying(playBtn, pauseBtn, false);
      };
    };
  });
}
