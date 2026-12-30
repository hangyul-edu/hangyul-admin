import { describe, expect, it } from "vitest";
import { endpoint, endpointKey, fixture, violations } from "./contract";

// The guard that keeps the mocked API honest: a mock the real API could not
// have sent, or a request it was never known to take, must not pass.

describe("fixture", () => {
  it("completes a response from the contract", () => {
    expect(fixture("GET /admin/me", { email: "a@b.c", scopes: ["users:read"] })).toEqual({
      user_id: "",
      email: "a@b.c",
      name: "",
      nickname: null,
      admin_role: "",
      scopes: ["users:read"],
    });
  });

  it.each([
    ["a field the API does not send", { emial: "typo" }, /emial: not in the contract/],
    ["a wrong type", { email: 3 }, /email: 3 is not a string/],
    ["null where the API never sends it", { email: null }, /email: null/],
    ["a wrong type inside a list", { scopes: [1] }, /scopes\[0\]: 1 is not a string/],
  ])("refuses %s", (_, given, message) => {
    expect(() => fixture("GET /admin/me", given)).toThrow(message);
  });

  it("refuses an endpoint the app does not call", () => {
    expect(() => fixture("GET /nowhere")).toThrow(/not in contract/);
  });
});

describe("requests", () => {
  const login = endpoint("POST /auth/login/email").request!.schema;

  it("matches a path to its endpoint, a literal segment before a parameter", () => {
    expect(endpointKey("GET", "/admin/users/user_1")).toBe("GET /admin/users/{user_id}");
    expect(endpointKey("GET", "/admin/leagues/unassigned")).toBe("GET /admin/leagues/unassigned");
    expect(endpointKey("DELETE", "/admin/users/user_1")).toBeUndefined();
  });

  it("reports missing and unknown fields", () => {
    expect(violations(login, { email: "a", password: "b" }, "body", "request")).toEqual([]);
    expect(violations(login, { email: "a", otp: "1" }, "body", "request")).toEqual([
      "body.password: missing",
      "body.otp: not in the contract",
    ]);
    expect(violations(login, null, "body", "request")).toEqual(["body: null"]);
  });
});
