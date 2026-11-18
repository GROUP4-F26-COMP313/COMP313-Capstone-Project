import { createServer } from "./app";
import { createPool } from "./db/pool";
import { verifyGoogleIdToken } from "./utils/googleVerify";
import { createPostgresRepository } from "./repositories/postgres";
import { createPostgresCallSessionRepository } from "./repositories/callSession.repository";
import { createPostgresReviewRepository } from "./repositories/review.repository";

const sessionSecret = process.env.SESSION_SECRET;
const googleClientId = process.env.GOOGLE_CLIENT_ID;
const databaseUrl = process.env.DATABASE_URL;
const port = Number(process.env.PORT || 4000);

if (!sessionSecret || !googleClientId || !databaseUrl) {
  console.error("SESSION_SECRET, GOOGLE_CLIENT_ID, and DATABASE_URL are required");
  process.exit(1);
}

const pool = createPool(databaseUrl);
const server = createServer({
  repository: createPostgresRepository(pool),
  verifyIdToken: (credential) => verifyGoogleIdToken(credential, googleClientId),
  sessionSecret,
  callSessions: createPostgresCallSessionRepository(pool),
  reviews: createPostgresReviewRepository(pool),
});

server.listen(port, () => {
  console.log(`HolaThere server listening on ${port}`);
});
