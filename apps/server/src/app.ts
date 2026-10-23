import express from "express";
import { createAuthController } from "./controllers/auth.controller";
import { assignRequestId, createRequireSession, handleError } from "./controllers/middleware";
import { createProfileController } from "./controllers/profile.controller";
import { createAuthService } from "./services/auth.service";
import { createProfileService } from "./services/profile.service";
import { createSessionService } from "./services/session.service";
import type { AccountRepository, GoogleIdentity } from "./types";

interface CreateAppOptions {
  repository: AccountRepository;
  verifyIdToken: (credential: string) => Promise<GoogleIdentity>;
  sessionSecret: string;
}

export function createApp({ repository, verifyIdToken, sessionSecret }: CreateAppOptions) {
  const app = express();
  const authService = createAuthService({ repository, verifyIdToken });
  const sessionService = createSessionService(repository, sessionSecret);
  const profileService = createProfileService(repository);
  const auth = createAuthController(authService, sessionService);
  const profile = createProfileController(profileService);
  const requireSession = createRequireSession(sessionService);

  app.use(assignRequestId);
  app.use(express.json());

  app.post("/session/signup", auth.signup);
  app.post("/session/login", auth.login);
  app.post("/session/google", auth.google);
  app.post("/session/username", requireSession, auth.setUsername);
  app.post("/session/logout", auth.logout);
  app.get("/profile", requireSession, profile.getProfile);
  app.put("/profile", requireSession, profile.saveProfile);

  app.use(handleError);
  return app;
}
