import { createApp } from "../apps/server/src/app";
import { createMemoryRepository } from "../apps/server/src/repositories/memory";
import type { GoogleIdentity } from "../apps/server/src/types";

const port = Number(process.env.PORT || 4000);
const sessionSecret = process.env.SESSION_SECRET || "e2e-session-secret";

const app = createApp({
  repository: createMemoryRepository(),
  verifyIdToken: verifyE2EGoogleToken,
  sessionSecret,
});

app.get("/health", (_req, res) => {
  res.status(200).type("text/plain").send("ok");
});

app.listen(port, "127.0.0.1", () => {
  console.log(`e2e api listening on ${port}`);
});

function verifyE2EGoogleToken(credential: string): Promise<GoogleIdentity> {
  const prefix = "e2e-google:";
  if (!credential.startsWith(prefix)) {
    return Promise.reject(new Error("rejected"));
  }
  const email = credential.slice(prefix.length).trim().toLowerCase();
  if (!email.includes("@")) {
    return Promise.reject(new Error("rejected"));
  }
  return Promise.resolve({
    subject: `e2e-${email}`,
    email,
    emailVerified: true,
  });
}
