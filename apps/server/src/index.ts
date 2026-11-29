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
import {
  createBlockDirectory,
  createPostgresBlockRepository,
} from "./repositories/block.repository";
import { createTurboScribeTranscriber } from "./services/transcription.service";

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

const resolvedSessionSecret = sessionSecret;
const resolvedGoogleClientId = googleClientId;

const pool = createPool(databaseUrl);
const recordingBucket = process.env.RECORDING_S3_BUCKET;
const recordingRegion =
  process.env.RECORDING_AWS_REGION || "us-east-1";
const recordingStorage = recordingBucket
  ? createS3RecordingStorage(recordingBucket, recordingRegion)
  : undefined;
const turboEndpoint = process.env.TURBOSCRIBE_API_URL;
const turboKey = process.env.TURBOSCRIBE_API_KEY;

const blocks = createPostgresBlockRepository(pool);
const blockDirectory = createBlockDirectory();

async function main() {
  for (const [blockerId, blockedId] of await blocks.listPairs()) {
    blockDirectory.remember(blockerId, blockedId);
  }

  const server = createServer({
    repository: createPostgresRepository(pool),

    verifyIdToken: (credential) =>
      verifyGoogleIdToken(credential, resolvedGoogleClientId),
  callSessions: createPostgresCallSessionRepository(pool),
  reviews: createPostgresReviewRepository(pool),
  reports: createPostgresReportRepository(pool),
  notices: createPostgresReportNoticeRepository(pool),
  friendships: createPostgresFriendshipRepository(pool),
  chats: createPostgresChatRepository(pool),

    sessionSecret: resolvedSessionSecret,

    callSessions: createPostgresCallSessionRepository(pool),
    reviews: createPostgresReviewRepository(pool),
    reports: createPostgresReportRepository(pool),
    blocks,
    blockDirectory,
    friendships: createPostgresFriendshipRepository(pool),
    chats: createPostgresChatRepository(pool),
    isBlockedBetween: (first, second) => Promise.resolve(blockDirectory.isBlocked(first, second)),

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
  recording: {
    repository: createPostgresRecordingRepository(pool),
    storage: recordingStorage,
    allowDevelopmentUploads:
      process.env.NODE_ENV !== "production" &&
      process.env.RECORDING_ALLOW_DEV_UPLOADS === "true",
  },
  transcribeReport: recordingStorage && turboEndpoint && turboKey
    ? createTurboScribeTranscriber({
        endpoint: turboEndpoint,
        apiKey: turboKey,
        read: (key) => recordingStorage.get(key),
      })
    : undefined,
});

  server.listen(port, () => {
    console.log(`HolaThere server listening on ${port}`);
  });
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Server failed to start");
  process.exit(1);
});
