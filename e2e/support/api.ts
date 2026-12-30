import type { Page, Request, Route } from "@playwright/test";
import { API_ORIGIN, PORT } from "./env";
import { endpoint, endpointKey, fixture, violations } from "./contract";

export interface Call {
  key: string;
  path: string;
  query: Record<string, string>;
  body: unknown;
}
/** A refusal, as the API words one (a problem document). */
export class Problem {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly details?: Record<string, unknown>,
  ) {}
}
type Answer = unknown | ((call: Call) => unknown);

/** Endpoints that answer without a signed-in admin. */
const OPEN = ["POST /auth/login/email", "POST /auth/token/refresh", "POST /auth/logout"];

/**
 * The API as the page sees it. Every request must be one the contract knows
 * (method, path, query names, body) and one the test mocked; anything else is
 * recorded in `problems`, which fails the test. Answers are completed and
 * checked against the contract too.
 *
 * It also plays the session: a bearer token other than the current one gets a
 * 401, and a refresh token works once.
 */
export class MockApi {
  readonly calls: Call[] = [];
  readonly problems: string[] = [];
  private readonly answers = new Map<string, Answer>();
  private pair: { access: string; refresh: string } | null = null;
  private issued = 0;

  constructor() {
    this.on("POST /auth/login/email", () => this.issue());
    this.on("POST /auth/token/refresh", ({ body }: Call) =>
      this.pair?.refresh === (body as { refresh_token: string }).refresh_token
        ? this.issue()
        : new Problem(401, "invalid_refresh_token"),
    );
    this.on("POST /auth/logout", () => {
      this.pair = null;
    });
  }

  /** What an endpoint answers from now on: fields of its response, a Problem, or a function giving either. */
  on(key: string, answer: Answer = {}): this {
    endpoint(key);
    this.answers.set(key, answer);
    return this;
  }

  callsTo(key: string): Call[] {
    endpoint(key);
    return this.calls.filter((call) => call.key === key);
  }

  /** The access token is no longer accepted; the refresh token still is. */
  expireAccessToken(): void {
    if (this.pair) this.pair.access = "expired";
  }

  /** The session was ended on the server: neither token is accepted. */
  endSession(): void {
    this.pair = null;
  }

  get signedIn(): boolean {
    return this.pair !== null;
  }

  /** A new token pair; as the page's first pair, it is a session that already exists. */
  issue() {
    this.issued += 1;
    this.pair = { access: `access-${this.issued}`, refresh: `refresh-${this.issued}` };
    return { access_token: this.pair.access, refresh_token: this.pair.refresh, expires_in: 1800 };
  }

  async attach(page: Page): Promise<void> {
    await page.route("**/*", async (route, request) => {
      const url = new URL(request.url());
      if (url.origin === `http://localhost:${PORT}` || url.protocol === "data:" || url.protocol === "blob:") {
        await route.fallback();
      } else if (url.origin === API_ORIGIN) {
        await this.answer(route, request, url);
      } else {
        this.problems.push(`a request to another site: ${request.method()} ${request.url()}`);
        await route.abort();
      }
    });
  }

  private async answer(route: Route, request: Request, url: URL): Promise<void> {
    const reply = (status: number, body?: unknown) =>
      route.fulfill({
        status,
        headers: { "access-control-allow-origin": "*", "content-type": "application/json" },
        body: body === undefined ? "" : JSON.stringify(body),
      });
    const refuse = ({ status, code, details }: Problem) => reply(status, { status, code, detail: code, details });

    const method = request.method();
    const key = endpointKey(method, url.pathname);
    if (!key) {
      this.problems.push(`not in the contract: ${method} ${url.pathname}`);
      return reply(501);
    }
    const { query, request: accepts, response, status } = endpoint(key);
    const call: Call = {
      key,
      path: url.pathname,
      query: Object.fromEntries(url.searchParams),
      body: accepts?.contentType === "application/json" ? request.postDataJSON() : null,
    };
    this.calls.push(call);
    for (const name of Object.keys(call.query)) {
      if (!query[name]) this.problems.push(`${key}: query "${name}" is not in the contract`);
    }
    if (accepts?.contentType === "application/json" && (call.body !== null || accepts.required)) {
      this.problems.push(...violations(accepts.schema, call.body, `${key} body`, "request"));
    } else if (!accepts && request.postData()) this.problems.push(`${key}: the API takes no body`);

    if (!this.answers.has(key)) {
      this.problems.push(`no mock for ${key}`);
      return reply(501);
    }
    const sent = (await request.allHeaders()).authorization;
    if (!OPEN.includes(key) && (!this.pair || sent !== `Bearer ${this.pair.access}`)) {
      return refuse(new Problem(401, "invalid_token"));
    }
    const given = this.answers.get(key);
    const answer = typeof given === "function" ? (given as (call: Call) => unknown)(call) : given;
    if (answer instanceof Problem) return refuse(answer);
    if (!response) return reply(status[0]);
    try {
      return await reply(status[0], fixture(key, answer));
    } catch (error) {
      this.problems.push(String(error));
      return reply(501);
    }
  }
}
