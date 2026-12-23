// @vitest-environment jsdom
// Host sign-in: Safari on iPhones blocks popups, so phones use a redirect, and a blocked
// desktop popup falls back to a redirect too.
import { beforeEach, describe, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => ({
  popup: vi.fn(),
  redirect: vi.fn(async () => {}),
  params: vi.fn(),
  user: null as null | { email: string; isAnonymous: boolean; uid: string },
}));

vi.mock("firebase/app", () => ({ initializeApp: () => ({}) }));
vi.mock("firebase/auth", () => {
  const auth = {
    get currentUser() { return fake.user; },
    authStateReady: async () => {},
  };
  return {
    getAuth: () => auth,
    GoogleAuthProvider: class { setCustomParameters(p: Record<string, string>) { fake.params(p); } },
    getRedirectResult: async () => null,
    signInWithPopup: (_auth: unknown, _provider: unknown) => fake.popup(),
    signInWithRedirect: (_auth: unknown, _provider: unknown) => fake.redirect(),
    signInAnonymously: async () => ({ user: { uid: "anon" } }),
    signOut: async () => {},
  };
});
vi.mock("firebase/database", () => ({
  getDatabase: () => ({}),
  ref: () => ({}),
  get: async () => ({ val: () => true, exists: () => true }),
  set: async () => {},
  onValue: () => {},
  remove: async () => {},
}));

import { transport } from "../src/transport";

const setUA = (ua: string) => Object.defineProperty(navigator, "userAgent", { value: ua, configurable: true });
const DESKTOP = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15";

beforeEach(() => {
  fake.popup.mockReset();
  fake.redirect.mockClear();
  fake.user = null;
  setUA(DESKTOP);
  Object.defineProperty(navigator, "maxTouchPoints", { value: 0, configurable: true });
});

describe("host sign-in", () => {
  it("uses the popup on desktop", async () => {
    fake.popup.mockResolvedValue({ user: { email: "host@example.com" } });
    await expect(transport.hostSignIn()).resolves.toBe("host@example.com");
    expect(fake.params).toHaveBeenCalledWith({ prompt: "select_account" });
    expect(fake.popup).toHaveBeenCalledTimes(1);
    expect(fake.redirect).not.toHaveBeenCalled();
  });

  it("falls back to a redirect when the popup is blocked", async () => {
    fake.popup.mockRejectedValue(Object.assign(new Error("blocked"), { code: "auth/popup-blocked" }));
    await expect(transport.hostSignIn()).rejects.toThrow(/redirecting/i);
    expect(fake.redirect).toHaveBeenCalledTimes(1);
  });

  it("uses a popup on iPhone too (synchronously, so Safari allows it)", async () => {
    setUA(IPHONE);
    fake.popup.mockResolvedValue({ user: { email: "host@example.com" } });
    await expect(transport.hostSignIn()).resolves.toBe("host@example.com");
    expect(fake.popup).toHaveBeenCalledTimes(1);
    expect(fake.redirect).not.toHaveBeenCalled();
  });

  it("resumes an existing or redirect sign-in on page load", async () => {
    fake.user = { email: "host@example.com", isAnonymous: false, uid: "u1" };
    await expect(transport.resumeHostSignIn?.()).resolves.toBe("host@example.com");
    expect(fake.popup).not.toHaveBeenCalled();
    expect(fake.redirect).not.toHaveBeenCalled();
  });

  it("does not redirect for other popup errors", async () => {
    fake.popup.mockRejectedValue(Object.assign(new Error("closed"), { code: "auth/popup-closed-by-user" }));
    await expect(transport.hostSignIn()).rejects.toThrow("closed");
    expect(fake.redirect).not.toHaveBeenCalled();
  });
});
