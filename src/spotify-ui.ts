import { $, button, errorText, esc, select } from "./dom";
import {
  SpotifyError, completeLogin, disconnect, getDevice, isConnected, listDevices, login, redirectUri, setDevice,
  type SpotifyDevice,
} from "./spotify";

/** Host-page Spotify bar: connect, pick the device that will play intros (e.g. the iPhone's Spotify app). */
export async function initSpotifyPanel(): Promise<void> {
  const status = $("spStatus"), msg = $("spMsg"), dev = select("spDevice");
  const connect = button("spConnect"), refresh = button("spRefresh"), off = button("spDisconnect");
  const say = (t: string) => { msg.textContent = t; };

  function paint(devices: SpotifyDevice[] = []) {
    const on = isConnected();
    connect.classList.toggle("hidden", on);
    dev.classList.toggle("hidden", !on);
    refresh.classList.toggle("hidden", !on);
    off.classList.toggle("hidden", !on);
    status.textContent = on ? (getDevice() ? "· connected" : "· connected, pick a device") : "· not connected";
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
      say(devices.length ? "" : "No devices yet: open the Spotify app on your phone or PC (play something once), then tap ↻ Devices.");
    } catch (e) {
      paint();
      say(errorText(e, "Could not reach Spotify."));
      if (e instanceof SpotifyError && e.status === 401) { disconnect(); paint(); }
    }
  }

  connect.onclick = () => login().catch(e => say(errorText(e, "Could not start Spotify login.")));
  refresh.onclick = () => void load();
  off.onclick = () => { disconnect(); paint(); say("Disconnected."); };
  dev.onchange = () => { setDevice(dev.value || null); void load(); };

  paint();
  say(`Redirect URI for this page: ${redirectUri()}`);
  const err = await completeLogin();
  if (err) { say(err); return; }
  if (isConnected()) { say(""); await load(); }
}
