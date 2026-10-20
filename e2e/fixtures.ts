import type { Server } from "node:http";
import { expect, test as base, type Playwright } from "@playwright/test";
import { createApp } from "../apps/server/src/app";
import { createMemoryRepository, type MemoryRepository } from "../apps/server/src/repositories/memory";
import type { GoogleIdentity } from "../apps/server/src/types";

export const SESSION_SECRET = "test-secret";

export interface ApiResult {
  status: number;
  json: Record<string, any> | null;
  setCookie: string[];
}

type GoogleMock = {
  verify: (credential: string) => Promise<GoogleIdentity>;
};

type ApiFixtures = {
  repository: MemoryRepository;
  google: GoogleMock;
};

export const test = base.extend<ApiFixtures>({
  repository: async ({}, use) => {
    await use(createMemoryRepository());
  },
  google: async ({}, use) => {
    await use({
      verify: async () => {
        throw new Error("unused");
      },
    });
  },
  baseURL: async ({ repository, google }, use) => {
    const app = createApp({
      repository,
      verifyIdToken: (credential) => google.verify(credential),
      sessionSecret: SESSION_SECRET,
    });
    const server = app.listen(0, "127.0.0.1");
    try {
      await waitForListening(server);
      const address = server.address();
      if (!address || typeof address === "string") {
        throw new Error("Test server did not bind to a TCP port.");
      }
      await use(`http://127.0.0.1:${address.port}`);
    } finally {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    }
  },
});

export { expect };

export function sessionCookie(setCookie: string[]): string | null {
  const line = setCookie.find((value) => value.startsWith("holathere_session="));
  if (!line) {
    return null;
  }
  return line.split(";")[0] ?? null;
}

export async function send(
  playwright: Playwright,
  baseURL: string,
  {
    method,
    path,
    body,
    cookie,
  }: {
    method: string;
    path: string;
    body?: unknown;
    cookie?: string | null;
  },
): Promise<ApiResult> {
  const context = await playwright.request.newContext({
    baseURL,
    storageState: cookie ? storageStateForCookie(cookie, baseURL) : undefined,
  });
  try {
    const response = await context.fetch(path, {
      method,
      ...(body !== undefined ? { data: body } : {}),
    });
    const text = await response.text();
    return {
      status: response.status(),
      json: text ? (JSON.parse(text) as Record<string, any>) : null,
      setCookie: response
        .headersArray()
        .filter((header) => header.name.toLowerCase() === "set-cookie")
        .map((header) => header.value),
    };
  } finally {
    await context.dispose();
  }
}

function storageStateForCookie(cookie: string, baseURL: string) {
  const pair = cookie.split(";")[0] ?? cookie;
  const separator = pair.indexOf("=");
  const name = pair.slice(0, separator);
  const value = pair.slice(separator + 1);
  const url = new URL(baseURL);
  return {
    cookies: [
      {
        name,
        value,
        domain: url.hostname,
        path: "/",
        expires: Math.floor(Date.now() / 1000) + 60 * 60,
        httpOnly: true,
        secure: false,
        sameSite: "Lax" as const,
      },
    ],
    origins: [],
  };
}

function waitForListening(server: Server): Promise<void> {
  if (server.listening) {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    const onListening = () => {
      server.off("error", onError);
      resolve();
    };
    const onError = (error: Error) => {
      server.off("listening", onListening);
      reject(error);
    };
    server.once("listening", onListening);
    server.once("error", onError);
  });
}
