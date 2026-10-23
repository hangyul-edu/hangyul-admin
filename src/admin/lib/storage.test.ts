import { afterEach, describe, expect, it, vi } from "vitest";
import { clearAdminSession, loadAdminSession, saveAdminSession } from "./storage";

const SESSION = { accessToken: "acc", refreshToken: "ref", accessExpiresAt: 1 };

describe("admin session storage", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it("round-trips the session", () => {
    saveAdminSession(SESSION);
    expect(loadAdminSession()).toEqual(SESSION);
    clearAdminSession();
    expect(loadAdminSession()).toBeNull();
  });

  // Blocked site data makes every access throw a SecurityError; a full quota
  // makes writes throw. Neither may break signing in or out.
  it("never throws when storage refuses access", () => {
    const refuse = () => {
      throw new DOMException("blocked", "SecurityError");
    };
    vi.spyOn(localStorage, "setItem").mockImplementation(refuse);
    vi.spyOn(localStorage, "removeItem").mockImplementation(refuse);
    vi.spyOn(localStorage, "getItem").mockImplementation(refuse);
    expect(() => saveAdminSession(SESSION)).not.toThrow();
    expect(() => clearAdminSession()).not.toThrow();
    expect(loadAdminSession()).toBeNull();
  });
});
