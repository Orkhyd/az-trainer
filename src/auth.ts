import { createHash, timingSafeEqual } from "node:crypto";
import { type Context, Hono, type MiddlewareHandler } from "hono";
import { deleteCookie, getSignedCookie, setSignedCookie } from "hono/cookie";
import { z } from "zod";
import type { AuthStatus } from "../shared/types.ts";
import type { AppContext } from "./context.ts";
import { readJson } from "./http.ts";
import { getOrCreateSecret } from "./repo.ts";
import { DAY_MS, HttpError, MINUTE_MS } from "./util.ts";

export const SESSION_COOKIE = "az900_session";
const SESSION_DAYS = 30;
const MAX_FAILURES = 5;
const LOCKOUT_MS = 5 * MINUTE_MS;

function isHttpsRequest(c: Context): boolean {
  const forwarded = c.req.header("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
  if (forwarded) {
    return forwarded === "https";
  }
  return new URL(c.req.url).protocol === "https:";
}

function digest(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

export function pinMatches(expected: string, given: string): boolean {
  return timingSafeEqual(digest(expected), digest(given));
}

function sessionSecret(ctx: AppContext): string {
  return ctx.config.sessionSecret ?? getOrCreateSecret(ctx.db, "sessionSecret");
}

export async function isAuthenticated(ctx: AppContext, c: Context): Promise<boolean> {
  if (!ctx.config.appPin) {
    return true;
  }
  const value = await getSignedCookie(c, sessionSecret(ctx), SESSION_COOKIE);
  if (!value) {
    return false;
  }
  const expires = Number(value);
  return Number.isFinite(expires) && expires > ctx.now().getTime();
}

export function authMiddleware(ctx: AppContext): MiddlewareHandler {
  return async (c, next) => {
    if (!ctx.config.appPin) {
      return next();
    }
    const path = c.req.path;
    if (path === "/api/health" || path.startsWith("/api/auth/")) {
      return next();
    }
    if (!(await isAuthenticated(ctx, c))) {
      return c.json({ error: "Authentication required" }, 401);
    }
    return next();
  };
}

const loginSchema = z.object({ pin: z.string().min(1).max(128) });

export function authRoutes(ctx: AppContext): Hono {
  const app = new Hono();
  const failures: number[] = [];

  app.get("/auth/status", async (c) => {
    const body: AuthStatus = {
      pinRequired: Boolean(ctx.config.appPin),
      authenticated: await isAuthenticated(ctx, c),
    };
    return c.json(body);
  });

  app.post("/auth/login", async (c) => {
    const pin = ctx.config.appPin;
    if (!pin) {
      const body: AuthStatus = { pinRequired: false, authenticated: true };
      return c.json(body);
    }
    const nowMs = ctx.now().getTime();
    while (failures.length > 0 && (failures[0] ?? 0) < nowMs - LOCKOUT_MS) {
      failures.shift();
    }
    if (failures.length >= MAX_FAILURES) {
      throw new HttpError(429, "Too many attempts, try again in a few minutes");
    }
    const { pin: given } = await readJson(c, loginSchema);
    if (!pinMatches(pin, given)) {
      failures.push(nowMs);
      throw new HttpError(401, "Invalid PIN");
    }
    failures.length = 0;
    const expires = nowMs + SESSION_DAYS * DAY_MS;
    await setSignedCookie(c, SESSION_COOKIE, String(expires), sessionSecret(ctx), {
      httpOnly: true,
      sameSite: "Lax",
      secure: isHttpsRequest(c),
      path: "/",
      maxAge: SESSION_DAYS * 86_400,
    });
    const body: AuthStatus = { pinRequired: true, authenticated: true };
    return c.json(body);
  });

  app.post("/auth/logout", (c) => {
    deleteCookie(c, SESSION_COOKIE, { path: "/" });
    const body: AuthStatus = { pinRequired: Boolean(ctx.config.appPin), authenticated: false };
    return c.json(body);
  });

  return app;
}
