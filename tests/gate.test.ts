// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from "vitest";
import { catalog, loadPage } from "./fixtures";

const t = vi.hoisted(() => ({
  mode: "firebase",
  hostSignIn: vi.fn(), resumeHostSignIn: vi.fn(), catalog: vi.fn(), host: vi.fn(), player: vi.fn(),
}));
vi.mock("../src/transport", () => ({ transport: t }));

const el = (id: string) => document.getElementById(id)!;
const panelOpen = () => !el("app").classList.contains("hidden") && el("gate").classList.contains("hidden");
const open = async () => { vi.resetModules(); await import("../src/gate"); };

beforeEach(() => {
  loadPage("host.html");
  localStorage.clear(); sessionStorage.clear();
  t.mode = "firebase";
  t.hostSignIn.mockReset().mockResolvedValue("host@example.com");
  t.resumeHostSignIn.mockReset().mockResolvedValue(null);
  t.catalog.mockReset().mockResolvedValue(catalog);
  t.host.mockReset().mockResolvedValue({ pin: "AB23", publish() {}, onPlayers() {}, close() {} });
});

it("opens the panel without a tap when already signed in", async () => {
  t.resumeHostSignIn.mockResolvedValue("host@example.com");
  await open();
  await vi.waitFor(() => expect(el("pin").textContent).toBe("AB23"));
  expect(panelOpen()).toBe(true);
  expect(t.hostSignIn).not.toHaveBeenCalled();
  expect(el("version").textContent).toMatch(/^v\d/);
});

it("stays closed until the host signs in", async () => {
  await open();
  await vi.waitFor(() => expect(t.resumeHostSignIn).toHaveBeenCalled());
  expect(panelOpen()).toBe(false);
  expect(t.catalog).not.toHaveBeenCalled();
  el("gateGoogle").click();
  await vi.waitFor(() => expect(panelOpen()).toBe(true));
});

it("explains a rejected account and allows another try", async () => {
  t.hostSignIn.mockRejectedValue(new Error("not an authorised host"));
  await open();
  el("gateGoogle").click();
  await vi.waitFor(() => expect(el("gateMsg").textContent).toContain("not an authorised host"));
  expect(panelOpen()).toBe(false);
  await vi.waitFor(() => expect((el("gateGoogle") as HTMLButtonElement).disabled).toBe(false));
});

it("stays closed with a message when the movies cannot be loaded", async () => {
  t.catalog.mockRejectedValue(new Error("The movie list is empty."));
  await open();
  el("gateGoogle").click();
  await vi.waitFor(() => expect(el("gateMsg").textContent).toContain("empty"));
  expect(panelOpen()).toBe(false);
});

it("local mode checks the password", async () => {
  t.mode = "local";
  const submit = (pw: string, again = pw) => {
    (el("gatePw") as HTMLInputElement).value = pw;
    (el("gatePw2") as HTMLInputElement).value = again;
    el("gateForm").dispatchEvent(new Event("submit", { cancelable: true }));
  };
  await open();
  submit("abc"); expect(el("gateMsg").textContent).toContain("at least 4");
  submit("secret", "other"); expect(el("gateMsg").textContent).toContain("don't match");
  submit("secret");
  await vi.waitFor(() => expect(panelOpen()).toBe(true));

  sessionStorage.clear();
  loadPage("host.html");
  await open();
  submit("wrong"); expect(el("gateMsg").textContent).toBe("Wrong password.");
  expect(panelOpen()).toBe(false);
  submit("secret");
  await vi.waitFor(() => expect(panelOpen()).toBe(true));
});
