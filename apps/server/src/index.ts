import { createServer } from "./app";
import { createPostgresRecordingRepository } from "./repositories/recording.repository";
import { createS3RecordingStorage } from "./services/recordingStorage";
import { createPool } from "./db/pool";
import { verifyGoogleIdToken } from "./utils/googleVerify";
import { createPostgresRepository } from "./repositories/postgres";
import { createPostgresCallSessionRepository } from "./repositories/callSession.repository";
import { createPostgresReportRepository } from "./repositories/report.repository";
import { createPostgresReportNoticeRepository } from "./repositories/reportNotice.repository";
import { createPostgresReviewRepository } from "./repositories/review.repository";
import { createPostgresFriendshipRepository } from "./repositories/friendship.repository";
import { createPostgresChatRepository } from "./repositories/chat.repository";

const sessionSecret = process.env.SESSION_SECRET;
const googleClientId = process.env.GOOGLE_CLIENT_ID;
const databaseUrl = process.env.DATABASE_URL;
const port = Number(process.env.PORT || 4000);

if (!sessionSecret || !googleClientId || !databaseUrl) {
  console.error(
    "SESSION_SECRET, GOOGLE_CLIENT_ID, and DATABASE_URL are required",
  );
  process.exit(1);
}

const pool = createPool(databaseUrl);
const recordingBucket = process.env.RECORDING_S3_BUCKET;
const recordingRegion =
  process.env.RECORDING_AWS_REGION || "us-east-1";

const server = createServer({
  repository: createPostgresRepository(pool),

  verifyIdToken: (credential) =>
    verifyGoogleIdToken(credential, googleClientId),

  sessionSecret,

  callSessions: createPostgresCallSessionRepository(pool),
  reviews: createPostgresReviewRepository(pool),
  reports: createPostgresReportRepository(pool),
  notices: createPostgresReportNoticeRepository(pool),
  friendships: createPostgresFriendshipRepository(pool),
  chats: createPostgresChatRepository(pool),

  // TODO(FR-017): Supply isBlockedBetween using the
  // blocking repository or service once available.
  // Must check blocks in both directions.
  // Do not replace with an always-false callback.

  recording: {
    repository: createPostgresRecordingRepository(pool),

    storage: recordingBucket
      ? createS3RecordingStorage(
          recordingBucket,
          recordingRegion,
        )
      : undefined,

    allowDevelopmentUploads:
      process.env.NODE_ENV !== "production" &&
      process.env.RECORDING_ALLOW_DEV_UPLOADS === "true",
  },
});

server.listen(port, () => {
  console.log(`HolaThere server listening on ${port}`);
});
