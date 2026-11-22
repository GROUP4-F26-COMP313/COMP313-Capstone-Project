import assert from "node:assert/strict";
import { type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { COOKIE_NAME, cookieValue } from "../../apps/server/src/utils/sessionCookie";
import type { GoogleIdentity } from "../../apps/server/src/types";

export const testPassword = "Sup3r-Secret!";

export function openServer(server: Server): Promise<{ baseUrl: string; close: () => Promise<void> }> {
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address() as AddressInfo;
      resolve({
        baseUrl: `http://127.0.0.1:${address.port}`,
        close: () =>
          new Promise((done, reject) => {
            server.close((error) => (error ? reject(error) : done()));
          }),
      });
    });
  });
}

export async function serve(t: { after: (hook: () => unknown) => void }, server: Server) {
  const started = await openServer(server);
  t.after(() => started.close());
  return started.baseUrl;
}

export function googleVerifier(identities: Map<string, GoogleIdentity>) {
  return async (credential: string) => {
    const identity = identities.get(credential);
    if (!identity) throw new Error("Rejected Google token");
    return identity;
  };
}

export function setCookieLines(response: Response): string[] {
  const headers = response.headers as Headers & { getSetCookie?: () => string[] };
  if (typeof headers.getSetCookie === "function") return headers.getSetCookie();
  const single = response.headers.get("set-cookie");
  return single ? [single] : [];
}

export function sessionToken(response: Response): string | null {
  for (const line of setCookieLines(response)) {
    const value = cookieValue(line, COOKIE_NAME);
    if (value) return value;
  }
  return null;
}

export function postJson(baseUrl: string, path: string, body: unknown, cookie?: string) {
  return fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(cookie ? { cookie: `${COOKIE_NAME}=${cookie}` } : {}),
    },
    body: JSON.stringify(body),
  });
}

export function withSession(token: string, method: string, body?: unknown) {
  return {
    method,
    headers: {
      "Content-Type": "application/json",
      Cookie: `${COOKIE_NAME}=${token}`,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  };
}

export async function signedUp(baseUrl: string, email: string, username: string) {
  const response = await postJson(baseUrl, "/session/signup", {
    email,
    username,
    password: testPassword,
  });
  assert.equal(response.status, 200);
  const token = sessionToken(response);
  assert.ok(token);
  const body = (await response.json()) as { user: { id: string } };
  return { token, userId: body.user.id };
}
