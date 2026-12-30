import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, NetworkError, errorMessage, http, setAuthHandlers } from "./http";

/** Minimal Response-shaped stub (the request layer only reads these fields). */
function res(status: number, body?: unknown) {
  return {
    status,
    ok: status >= 200 && status < 300,
    text: async () => (body === undefined ? "" : JSON.stringify(body)),
    json: async () => body,
  };
}

const unauthorized = () => res(401, { code: "invalid_token", detail: "Token expired." });

/** A session held the way the providers hold it: a mutable pair plus callbacks. */
function session(access: string, refresh: string) {
  const s = {
    access,
    refresh,
    onExpired: vi.fn(),
    onRefreshed: vi.fn((a: string, r: string) => {
      s.access = a;
      s.refresh = r;
    }),
  };
  setAuthHandlers({
    getAccessToken: () => s.access,
    getRefreshToken: () => s.refresh,
    onRefreshed: s.onRefreshed,
    onExpired: s.onExpired,
  });
  return s;
}

function isRefresh(url: unknown) {
  return String(url).includes("/auth/token/refresh");
}

function bearer(init: unknown) {
  return (init as { headers: Record<string, string> }).headers.authorization;
}

describe("apiFetch token refresh", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("refreshes once on 401 and retries with the new access token", async () => {
    const s = session("a1", "r1");
    fetchMock.mockImplementation(async (url: string, init: RequestInit) => {
      if (isRefresh(url)) return res(200, { access_token: "a2", refresh_token: "r2", expires_in: 1800 });
      return bearer(init) === "Bearer a2" ? res(200, { ok: true }) : unauthorized();
    });

    await expect(http.get("/users/me")).resolves.toEqual({ ok: true });
    expect(s.onRefreshed).toHaveBeenCalledWith("a2", "r2", 1800);
    expect(s.onExpired).not.toHaveBeenCalled();
  });

  it("signs out when the server rejects the refresh token", async () => {
    const s = session("a1", "r1");
    fetchMock.mockImplementation(async (url: string) =>
      isRefresh(url) ? res(401, { code: "invalid_refresh_token" }) : unauthorized(),
    );

    await expect(http.get("/users/me")).rejects.toBeInstanceOf(ApiError);
    expect(s.onExpired).toHaveBeenCalledTimes(1);
  });

  it("keeps the session when the refresh call cannot reach the server", async () => {
    // A dropped connection says nothing about the refresh token. Signing out
    // here would throw away a valid 30-day session over a network blip.
    const s = session("a1", "r1");
    fetchMock.mockImplementation(async (url: string) => {
      if (isRefresh(url)) throw new TypeError("Failed to fetch");
      return unauthorized();
    });

    await expect(http.get("/users/me")).rejects.toBeInstanceOf(NetworkError);
    expect(s.onExpired).not.toHaveBeenCalled();
  });

  it("keeps the session when the refresh endpoint fails with a server error", async () => {
    const s = session("a1", "r1");
    fetchMock.mockImplementation(async (url: string) =>
      isRefresh(url) ? res(503, { code: "http_503", detail: "down" }) : unauthorized(),
    );

    const err = await http.get("/users/me").catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(503);
    expect(s.onExpired).not.toHaveBeenCalled();
  });

  it("does not spend the refresh token when the 401 came from an already-replaced access token", async () => {
    // Refresh tokens are single-use. A request that left with the old access
    // token and came back 401 after another call already refreshed only needs
    // a retry with the current token.
    const s = session("a1", "r1");
    fetchMock.mockImplementation(async (url: string, init: RequestInit) => {
      if (isRefresh(url)) return res(401, { code: "invalid_refresh_token" });
      if (bearer(init) === "Bearer a1") {
        // Another request refreshed while this one was in flight.
        s.access = "a2";
        s.refresh = "r2";
        return unauthorized();
      }
      return res(200, { ok: true });
    });

    await expect(http.get("/users/me")).resolves.toEqual({ ok: true });
    expect(fetchMock.mock.calls.some(([url]) => isRefresh(url))).toBe(false);
    expect(s.onExpired).not.toHaveBeenCalled();
  });

  it("retries instead of signing out when the refresh token was rotated elsewhere meanwhile", async () => {
    // Two tabs share one stored session. When both refresh with the same
    // token, the loser's token is already rotated — but the winner's new pair
    // is now the current session, so the request can simply be retried.
    const s = session("a1", "r1");
    fetchMock.mockImplementation(async (url: string, init: RequestInit) => {
      if (isRefresh(url)) {
        s.access = "a2";
        s.refresh = "r2";
        return res(401, { code: "invalid_refresh_token" });
      }
      return bearer(init) === "Bearer a2" ? res(200, { ok: true }) : unauthorized();
    });

    await expect(http.get("/users/me")).resolves.toEqual({ ok: true });
    expect(s.onExpired).not.toHaveBeenCalled();
  });
});

describe("apiFetch target", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("never sends the bearer token to a host other than the API", async () => {
    session("a1", "r1");
    const fetchMock = vi.fn(async () => res(200, { ok: true }));
    vi.stubGlobal("fetch", fetchMock);
    await http.get("https://elsewhere.example/file");
    const [url] = fetchMock.mock.calls[0] as unknown as [string];
    expect(new URL(url).host).toBe(window.location.host);
  });
});

describe("apiFetch upload refusals", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("says a proxy's bare 413 was the file's size", async () => {
    session("a1", "r1");
    // What a proxy in front of the API sends: HTML, no problem document.
    const proxy413 = { ...res(413), text: async () => "<html>413 Request Entity Too Large</html>" };
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => proxy413),
    );
    const error = await http.upload("/admin/media", new FormData()).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(errorMessage(error)).toBe("파일이 너무 커서 서버가 받지 않았어요. 더 작은 파일을 올려 주세요.");
  });

  it("words a refused refresh's rate limit as that, not as a bad request", async () => {
    session("a1", "r1");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: unknown) => (isRefresh(url) ? res(429) : unauthorized())),
    );
    const error = await http.get("/admin/me").catch((e: unknown) => e);
    expect((error as ApiError).status).toBe(429);
    expect(errorMessage(error)).toBe("요청이 너무 많아요. 잠시 후 다시 시도해 주세요.");
  });

  it("words the server's own too-large refusal with its limit", async () => {
    session("a1", "r1");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        res(422, {
          code: "validation_error",
          detail: "Video exceeds the 2 GiB limit.",
          details: { reason: "video_too_large", max_mb: 2048 },
        }),
      ),
    );
    const error = await http.post("/admin/lectures/lec_1/video/upload-session", {}).catch((e: unknown) => e);
    expect(errorMessage(error)).toBe("영상은 2048MB보다 작아야 해요.");
  });
});

describe("apiFetch session edges", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());
  const refreshes = () => fetchMock.mock.calls.filter(([url]) => isRefresh(url));

  it("shares one refresh between requests that expire together", async () => {
    // Refresh tokens are single-use: a second rotation would end the session.
    const s = session("a1", "r1");
    fetchMock.mockImplementation(async (url: string, init: RequestInit) => {
      if (isRefresh(url)) return res(200, { access_token: "a2", refresh_token: "r2", expires_in: 1800 });
      return bearer(init) === "Bearer a2" ? res(200, { url }) : unauthorized();
    });
    await Promise.all([http.get("/admin/me"), http.get("/admin/users"), http.post("/admin/media", {})]);
    expect(refreshes()).toHaveLength(1);
    expect(JSON.parse((refreshes()[0][1] as RequestInit).body as string)).toEqual({ refresh_token: "r1" });
    expect(s.onRefreshed).toHaveBeenCalledTimes(1);
    expect(s.onExpired).not.toHaveBeenCalled();
  });

  it("gives up after one retry when the new token is refused too", async () => {
    session("a1", "r1");
    fetchMock.mockImplementation(async (url: string) =>
      isRefresh(url) ? res(200, { access_token: "a2", refresh_token: "r2" }) : unauthorized(),
    );
    await expect(http.get("/admin/me")).rejects.toMatchObject({ status: 401, code: "invalid_token" });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("neither sends nor refreshes the session on a call made without it", async () => {
    // A wrong password is a 401 as well.
    session("a1", "r1");
    fetchMock.mockResolvedValue(res(401, { code: "invalid_credentials" }));
    await expect(http.post("/auth/login/email", {}, { auth: false })).rejects.toMatchObject({
      code: "invalid_credentials",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(bearer(fetchMock.mock.calls[0][1])).toBeUndefined();
  });

  it("repeats the refused request unchanged after a refresh", async () => {
    session("a1", "r1");
    fetchMock.mockImplementation(async (url: string, init: RequestInit) => {
      if (isRefresh(url)) return res(200, { access_token: "a2", refresh_token: "r2" });
      return bearer(init) === "Bearer a2" ? res(200, {}) : unauthorized();
    });
    await http.patch("/admin/users/u1", { status: "suspended" });
    const sent = fetchMock.mock.calls
      .filter(([url]) => !isRefresh(url))
      .map(([url, init]) => [url, init.method, init.body]);
    expect(sent).toHaveLength(2);
    expect(sent[1]).toEqual(sent[0]);
  });
});

describe("apiFetch answers", () => {
  afterEach(() => vi.unstubAllGlobals());
  const answering = (response: unknown) => {
    session("a1", "r1");
    const fetchMock = vi.fn(async () => response);
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  };

  it("leaves empty query values out and keeps false and 0", async () => {
    const fetchMock = answering(res(200, {}));
    await http.get("/admin/users", { q: "", role: undefined, status: null, active: false, page: 0 });
    const [url] = fetchMock.mock.calls[0] as unknown as [string];
    expect(new URL(url).search).toBe("?active=false&page=0");
  });

  it("reads a 204 as nothing and a text answer as it came", async () => {
    answering(res(204));
    await expect(http.del("/admin/users/u1")).resolves.toBeUndefined();
    answering({ ...res(200), text: async () => "a,b\n1,2" });
    await expect(http.get("/export", undefined, { responseType: "text" })).resolves.toBe("a,b\n1,2");
  });

  it("passes a cancelled request on as cancelled, not as a network failure", async () => {
    session("a1", "r1");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new DOMException("cancelled", "AbortError");
      }),
    );
    await expect(http.get("/admin/me")).rejects.toMatchObject({ name: "AbortError" });
  });

  it("keeps where a field error is, never the value", async () => {
    answering(
      res(422, {
        code: "validation_error",
        errors: [{ loc: ["body", "email"], type: "value_error", msg: "bad", input: "secret" }, "junk"],
      }),
    );
    const error = (await http.post("/admin/admins", {}).catch((e: unknown) => e)) as ApiError;
    expect(error.fieldErrors).toEqual([{ loc: ["body", "email"], type: "value_error", msg: "bad" }]);
  });
});
