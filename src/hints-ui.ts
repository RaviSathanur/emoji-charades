import { esc } from "./dom";
import { resolveClipUrl } from "./deezer";
import { INTRO_SECS, SpotifyError, getDevice, isConnected, isIntroPlaying, playIntro, stopIntro } from "./spotify";
import type { AudioSource, Hint } from "./types";

/** Max seconds to play so a mid-song Deezer hook does not run the full giveaway preview. */
export const CLIP_PLAY_SECS = 12;
/** Clips that genuinely start at 0:00 (trimmed to 30s) may play in full. */
export const INTRO_PLAY_SECS = 30;

/** Host-page context so a Spotify-capable hint knows which song to play (never stored in the hint). */
export interface ClipContext { spotify?: { title: string; artist: string } }

/** Spotify beats a public preview, but a local file that really starts at 0:00 still wins (works offline). */
function spotifyWins(s: AudioSource, flagged: boolean): boolean {
  return flagged && isConnected() && !!getDevice() && !(s.kind === "url" && s.from !== "preview");
}

function capFor(s: AudioSource): number {
  return s.kind === "url" && s.from !== "preview" ? INTRO_PLAY_SECS : CLIP_PLAY_SECS;
}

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
    const viaSpotify = spotifyWins(h.source, !!h.spotify);
    const cap = viaSpotify ? INTRO_SECS : capFor(h.source);
    const intro = h.source.kind === "url" && h.source.from !== "preview";
    const via = viaSpotify
      ? `<span class="clipMeta sub small"> Intro from start via Spotify · first ${cap}s</span>`
      : h.source.kind === "spotify"
      ? `<span class="clipMeta sub small"> Connect Spotify (top of page) to play the intro</span>`
      : intro
      ? `<span class="clipMeta sub small"> Intro from start · first ${cap}s</span>`
      : `<span class="clipMeta sub small"> Preview (often mid-song) · first ${cap}s</span>`;
    return `<li${attr}><span class="clipControls" data-clip="${payload}"${h.spotify ? ' data-spotify="1"' : ""}>`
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

export function wireClipButtons(root: ParentNode, ctx: ClipContext = {}): void {
  const audio = getClipAudio();

  root.querySelectorAll<HTMLElement>("span.clipControls").forEach(box => {
    if (box.dataset.wired === "1") return;
    box.dataset.wired = "1";
    const playBtn = box.querySelector<HTMLButtonElement>("button.clipPlay")!;
    const pauseBtn = box.querySelector<HTMLButtonElement>("button.clipPause")!;
    let stopTimer: ReturnType<typeof setTimeout> | undefined;
    let loadedUrl: string | null = null;
    let cap = CLIP_PLAY_SECS;

    const clearStop = () => { if (stopTimer !== undefined) { clearTimeout(stopTimer); stopTimer = undefined; } };

    const stopAtCap = () => {
      clearStop();
      const left = Math.max(0, cap - audio.currentTime) * 1000;
      stopTimer = setTimeout(() => {
        audio.pause();
        setPlaying(playBtn, pauseBtn, false);
      }, left);
    };

    if (isIntroPlaying()) pauseBtn.disabled = false; // survives the host re-rendering every tick

    pauseBtn.onclick = () => {
      clearStop();
      void stopIntro();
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

      if (source.kind === "spotify" && !spotifyWins(source, true)) {
        playBtn.textContent = isConnected() ? "Pick a device" : "Connect Spotify";
        return;
      }
      if (spotifyWins(source, box.dataset.spotify === "1") && ctx.spotify) {
        playBtn.disabled = true;
        playBtn.textContent = "Loading…";
        clearStop();
        audio.pause();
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
        return;
      }
      cap = capFor(source);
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
      void stopIntro();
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
