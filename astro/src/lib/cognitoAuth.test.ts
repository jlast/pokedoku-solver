import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildLoginUrl,
  clearSession,
  finishLoginFromCallback,
  getLoginPageHref,
  getSessionUserProfile,
  getValidSessionIdToken,
} from "./cognitoAuth";

const TOKEN_KEY = "cognito_id_token";
const REFRESH_TOKEN_KEY = "cognito_refresh_token";
const EXPIRES_AT_KEY = "cognito_token_expires_at";
const LAST_REFRESH_AT_KEY = "cognito_last_refresh_at";

function createLocalStorage() {
  const store = new Map<string, string>();

  return {
    getItem: vi.fn((key: string) => store.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => {
      store.set(key, value);
    }),
    removeItem: vi.fn((key: string) => {
      store.delete(key);
    }),
    clear: vi.fn(() => {
      store.clear();
    }),
  } satisfies Storage;
}

function createUnsignedJwt(payload: Record<string, unknown>): string {
  const encode = (value: unknown) =>
    Buffer.from(JSON.stringify(value), "utf8")
      .toString("base64url");

  return `${encode({ alg: "none", typ: "JWT" })}.${encode(payload)}.`;
}

beforeEach(() => {
  vi.restoreAllMocks();

  Object.assign(import.meta.env, {
    BASE_URL: "/",
    PUBLIC_COGNITO_DOMAIN: "auth.example.com",
    PUBLIC_COGNITO_CLIENT_ID: "client-id",
    PUBLIC_COGNITO_REDIRECT_SIGN_IN: "https://example.com/auth/callback",
  });

  Object.defineProperty(globalThis, "localStorage", {
    value: createLocalStorage(),
    configurable: true,
    writable: true,
  });

  clearSession();
});

function createLoginCallback(authorizeHref: string): URL {
  const authorize = new URL(authorizeHref);
  const callback = new URL("https://example.com/auth/callback");
  callback.searchParams.set("code", "test-code");
  callback.searchParams.set("state", authorize.searchParams.get("state") ?? "");
  return callback;
}

describe("cognitoAuth login destination", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({
      id_token: "id-token",
      refresh_token: "refresh-token",
      expires_in: 3600,
    })));
  });

  it("returns to today's puzzle after sign-in from its login link", async () => {
    const loginPage = new URL(getLoginPageHref(true), "https://example.com");
    const authorizeHref = await buildLoginUrl("Google", loginPage.search);
    const callback = createLoginCallback(authorizeHref);

    await expect(finishLoginFromCallback(callback)).resolves.toBe("/pokedoku-answers-today/");
    expect(localStorage.getItem(REFRESH_TOKEN_KEY)).toBe("refresh-token");
  });

  it("returns to the profile when a later sign-in starts from the regular login page", async () => {
    await buildLoginUrl("Google", "?returnTo=today");

    const loginPage = new URL(getLoginPageHref(), "https://example.com");
    const callback = createLoginCallback(await buildLoginUrl("Google", loginPage.search));

    await expect(finishLoginFromCallback(callback)).resolves.toBe("/user/");
  });

  it("returns to the profile for an unknown destination", async () => {
    const callback = createLoginCallback(await buildLoginUrl("Google", "?returnTo=unknown"));

    await expect(finishLoginFromCallback(callback)).resolves.toBe("/user/");
  });

  it("requires a matching state before completing sign-in", async () => {
    const callback = createLoginCallback(await buildLoginUrl("Google", "?returnTo=today"));
    callback.searchParams.set("state", "unmatched-state");

    await expect(finishLoginFromCallback(callback)).resolves.toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("uses the stored destination for a successful legacy callback", async () => {
    const authorize = new URL(await buildLoginUrl("Google", "?returnTo=today"));
    const callback = new URL("https://example.com/auth/callback");
    callback.hash = new URLSearchParams({
      state: authorize.searchParams.get("state") ?? "",
      id_token: "id-token",
      expires_in: "3600",
    }).toString();

    await expect(finishLoginFromCallback(callback)).resolves.toBe("/pokedoku-answers-today/");
  });
});

describe("cognitoAuth refresh handling", () => {
  it("keeps the current token when refresh fails before expiry", async () => {
    localStorage.setItem(TOKEN_KEY, "current-id-token");
    localStorage.setItem(REFRESH_TOKEN_KEY, "refresh-token");
    localStorage.setItem(EXPIRES_AT_KEY, String(Date.now() + 30_000));
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("network down")));

    await expect(getValidSessionIdToken()).resolves.toBe("current-id-token");
    expect(localStorage.getItem(TOKEN_KEY)).toBe("current-id-token");
    expect(localStorage.getItem(REFRESH_TOKEN_KEY)).toBe("refresh-token");
  });

  it("does not clear session on transient refresh response failures", async () => {
    localStorage.setItem(TOKEN_KEY, "expired-id-token");
    localStorage.setItem(REFRESH_TOKEN_KEY, "refresh-token");
    localStorage.setItem(EXPIRES_AT_KEY, String(Date.now() - 5_000));
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response("temporary upstream issue", {
          status: 503,
          headers: { "Content-Type": "text/plain" },
        }),
      ),
    );

    await expect(getValidSessionIdToken()).resolves.toBeNull();
    expect(localStorage.getItem(TOKEN_KEY)).toBe("expired-id-token");
    expect(localStorage.getItem(REFRESH_TOKEN_KEY)).toBe("refresh-token");
  });

  it("clears session when the refresh token is rejected", async () => {
    localStorage.setItem(TOKEN_KEY, "expired-id-token");
    localStorage.setItem(REFRESH_TOKEN_KEY, "refresh-token");
    localStorage.setItem(EXPIRES_AT_KEY, String(Date.now() - 5_000));
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: "invalid_grant" }), {
          status: 400,
          headers: { "Content-Type": "application/json" },
        }),
      ),
    );

    await expect(getValidSessionIdToken()).resolves.toBeNull();
    expect(localStorage.getItem(TOKEN_KEY)).toBeNull();
    expect(localStorage.getItem(REFRESH_TOKEN_KEY)).toBeNull();
  });

  it("persists replacement refresh tokens from refresh-token rotation", async () => {
    localStorage.setItem(TOKEN_KEY, "expired-id-token");
    localStorage.setItem(REFRESH_TOKEN_KEY, "old-refresh-token");
    localStorage.setItem(EXPIRES_AT_KEY, String(Date.now() - 5_000));
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            id_token: "new-id-token",
            access_token: "new-access-token",
            refresh_token: "new-refresh-token",
            expires_in: 3600,
          }),
          {
            status: 200,
            headers: { "Content-Type": "application/json" },
          },
        ),
      ),
    );

    await expect(getValidSessionIdToken()).resolves.toBe("new-id-token");
    expect(localStorage.getItem(TOKEN_KEY)).toBe("new-id-token");
    expect(localStorage.getItem(REFRESH_TOKEN_KEY)).toBe("new-refresh-token");
    expect(Number(localStorage.getItem(EXPIRES_AT_KEY))).toBeGreaterThan(Date.now());
  });

  it("proactively refreshes active sessions after the refresh interval", async () => {
    localStorage.setItem(TOKEN_KEY, "fresh-id-token");
    localStorage.setItem(REFRESH_TOKEN_KEY, "old-refresh-token");
    localStorage.setItem(EXPIRES_AT_KEY, String(Date.now() + 60 * 60 * 1000));
    localStorage.setItem(LAST_REFRESH_AT_KEY, String(Date.now() - 13 * 60 * 60 * 1000));
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            id_token: "rotated-id-token",
            access_token: "rotated-access-token",
            refresh_token: "rotated-refresh-token",
            expires_in: 3600,
          }),
          {
            status: 200,
            headers: { "Content-Type": "application/json" },
          },
        ),
      ),
    );

    await expect(getValidSessionIdToken()).resolves.toBe("rotated-id-token");
    expect(localStorage.getItem(REFRESH_TOKEN_KEY)).toBe("rotated-refresh-token");
  });

  it("does not proactively refresh sessions refreshed recently", async () => {
    const fetchMock = vi.fn();
    localStorage.setItem(TOKEN_KEY, "fresh-id-token");
    localStorage.setItem(REFRESH_TOKEN_KEY, "refresh-token");
    localStorage.setItem(EXPIRES_AT_KEY, String(Date.now() + 60 * 60 * 1000));
    localStorage.setItem(LAST_REFRESH_AT_KEY, String(Date.now()));
    vi.stubGlobal("fetch", fetchMock);

    await expect(getValidSessionIdToken()).resolves.toBe("fresh-id-token");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reads the admin flag from Cognito group claims", () => {
    localStorage.setItem(
      TOKEN_KEY,
      createUnsignedJwt({
        sub: "user-123",
        "cognito:groups": ["admin"],
      }),
    );
    localStorage.setItem(EXPIRES_AT_KEY, String(Date.now() + 60_000));

    expect(getSessionUserProfile()).toMatchObject({ isAdmin: true });
  });
});
