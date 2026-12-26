import { $, button, errorText, esc, select } from "./dom";
import {
  SpotifyError, completeLogin, disconnect, getDevice, isConnected, listDevices, login, redirectUri, setDevice,
  type SpotifyDevice,
} from "./spotify";

/** Host-page Spotify bar: connect, pick the device that will play song intros (e.g. phone Spotify app). */
export async function initSpotifyPanel(): Promise<void> {
  const status = $("spStatus"), msg = $("spMsg"), dev = select("spDevice");
  const connect = button("spConnect"), refresh = button("spRefresh"), off = button("spDisconnect");
  const say = (t: string) => { msg.textContent = t; };

  function setupHint(): string {
    const uri = redirectUri();
    return `Premium host account required. If Connect fails with “redirect_uri”, add this exact URI in the Spotify app settings: ${uri}`;
  }

  function paint(devices: SpotifyDevice[] = []) {
    const on = isConnected();
    connect.classList.toggle("hidden", on);
    dev.classList.toggle("hidden", !on);
    refresh.classList.toggle("hidden", !on);
    off.classList.toggle("hidden", !on);
    status.textContent = on ? (getDevice() ? "· ready" : "· pick a device") : "· optional for song intros";
    const saved = getDevice();
    dev.innerHTML = `<option value="">Choose device…</option>` + devices.map(d =>
      `<option value="${esc(d.id)}"${d.id === saved ? " selected" : ""}>${esc(d.name)} (${esc(d.type)})</option>`).join("");
  }

  async function load() {
    try {
      const devices = await listDevices();
      if (getDevice() && !devices.some(d => d.id === getDevice())) setDevice(null);
      if (!getDevice() && devices.length === 1) setDevice(devices[0]!.id);
      paint(devices);
      say(devices.length ? "" : "No devices yet: open Spotify on your phone or PC (play anything once), then tap ↻ Devices.");
    } catch (e) {
      paint();
      say(errorText(e, "Could not reach Spotify."));
      if (e instanceof SpotifyError && e.status === 401) { disconnect(); paint(); say(setupHint()); }
    }
  }

  connect.onclick = () => login().catch(e => say(errorText(e, "Could not start Spotify login.")));
  refresh.onclick = () => void load();
  off.onclick = () => { disconnect(); paint(); say(setupHint()); };
  dev.onchange = () => { setDevice(dev.value || null); void load(); };

  paint();
  say(setupHint());
  const err = await completeLogin();
  if (err) { say(err); return; }
  if (isConnected()) { say(""); await load(); }
}
