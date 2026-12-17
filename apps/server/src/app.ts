import express from "express";
import { createRecordingController } from "./controllers/recording.controller";
import { MAX_RECORDING_BYTES, type RecordingOptions } from "./services/recording.service";
import { createMemoryRecordingRepository } from "./repositories/recording.repository";
import { createServer as createHttpServer } from "node:http";
import { createAuthController } from "./controllers/auth.controller";
import { createCallSessionController } from "./controllers/callSession.controller";
import {
  assignRequestId,
  createRequireSession,
  requireAdmin,
  handleError,
} from "./controllers/middleware";
import { createCertificateController } from "./controllers/certificate.controller";
import { createGuidelinesController } from "./controllers/guidelines.controller";
import { createProfileController } from "./controllers/profile.controller";
import { createQueueController } from "./controllers/queue.controller";
import { createInviteController } from "./controllers/invite.controller";
import { createInviteService } from "./services/invite.service";
import { createGroupInviteController } from "./controllers/groupInvite.controller";
import { attachGroupSignal, forwardGroupInviteEvents } from "./controllers/groupInvite.socket";
import { createGroupSignalService } from "./services/groupSignal.service";
import { createGroupInviteService } from "./services/groupInvite.service";
import { createBlockController } from "./controllers/block.controller";
import { createReportController } from "./controllers/report.controller";
import { createReviewController } from "./controllers/review.controller";
import { attachQueueSocket } from "./controllers/queue.socket";
import { attachPresenceSocket } from "./controllers/presence.socket";
import { createPresenceService } from "./services/presence.service";
import { createPresenceAccessService } from "./services/presenceAccess.service";
import { createPresenceController } from "./controllers/presence.controller";
import {
  attachChatSocket,
  createChatNotifications,
} from "./controllers/chat.socket";
import { createAuthService } from "./services/auth.service";
import { createCallSessionService } from "./services/callSession.service";
import { createCallService } from "./services/call.service";
import { createCallHistoryService } from "./services/callHistory.service";
import { createCertificateService } from "./services/certificate.service";
import { createGuidelinesService } from "./services/guidelines.service";
import { createProfileService } from "./services/profile.service";
import { createSessionService } from "./services/session.service";
import { createQueueService } from "./services/queue.service";
import { createBlockService, createSharedGroupsLookup } from "./services/block.service";
import { createReportService } from "./services/report.service";
import { createReviewService } from "./services/review.service";
import { createQueueRepository } from "./repositories/queue.repository";
import {
  createMemoryCallSessionRepository,
  type CallSessionRepository,
} from "./repositories/callSession.repository";
import {
  createBlockDirectory,
  createMemoryBlockRepository,
  type BlockDirectory,
  type BlockRepository,
} from "./repositories/block.repository";
import { createMatchRepository } from "./repositories/match.repository";
import {
  createMemoryReportRepository,
  type ReportRepository,
} from "./repositories/report.repository";
import {
  createMemoryReportNoticeRepository,
  type ReportNoticeRepository,
} from "./repositories/reportNotice.repository";
import {
  createMemoryReviewRepository,
  type ReviewRepository,
} from "./repositories/review.repository";
import type { AccountRepository, GoogleIdentity } from "./types";
import { createFriendshipController } from "./controllers/friendship.controller";
import { createChatController } from "./controllers/chat.controller";
import { createChatService } from "./services/chat.service";
import { startChatCleanup } from "./services/chatCleanup.service";
import type { ChatRepository } from "./repositories/chat.repository";

import {
  createFriendshipService,
  type BlockCheck,
} from "./services/friendship.service";

import {
  createMemoryFriendshipRepository,
  type FriendshipRepository,
} from "./repositories/friendship.repository";


interface CreateAppOptions {
  repository: AccountRepository;
  verifyIdToken: (credential: string) => Promise<GoogleIdentity>;
  sessionSecret: string;

  // index.ts passes the Postgres repositories.
  // Tests may omit them.
  callSessions?: CallSessionRepository;
  reviews?: ReviewRepository;
  recording?: RecordingOptions;
  reports?: ReportRepository;
  blocks?: BlockRepository;
  blockDirectory?: BlockDirectory;
  notices?: ReportNoticeRepository;
  friendships?: FriendshipRepository;
  chats?: ChatRepository;
  isBlockedBetween?: BlockCheck;
  transcribeReport?: (reportId: string, objectKey: string) => Promise<string>;
  now?: () => number;
}

export function createApp(options: CreateAppOptions) {
  return createApplication(options).app;
}

export function createServer(options: CreateAppOptions) {
  const {
    app,
    sessionService,
    queueService,
    inviteService,
    groupInviteService,
    matches,
    callSessionService,
    recordingSessions,
    chatService,
    chatNotifications,
    presence,
  } = createApplication(options);

  const server = createHttpServer(app);

  const calls = createCallService(
    matches,
    queueService,
  );

  //const presence = createPresenceService();

  const history = createCallHistoryService(
    queueService,
    calls,
    callSessionService,
    recordingSessions,
  );

  // Reuse the existing authenticated Socket.IO server.
  const io = attachQueueSocket(
    server,
    sessionService,
    queueService,
    calls,
    inviteService,
  );


  // Feature #205 — User online heartbeat.
  const presenceSocket = attachPresenceSocket(
    io,
    sessionService,
    presence,
  );

  function onCallConnected(match: {
    id: string;
    participants: readonly { user_id: string }[];
  }) {
    presence.startCall(
      match.id,
      match.participants.map(
        (participant) => participant.user_id,
      ),
    );
  }

  function onCallEnded(match: {
    id: string;
    participants: readonly { user_id: string }[];
  }) {
    presence.endCall(
      match.id,
      match.participants.map(
        (participant) => participant.user_id,
      ),
    );
  }

  calls.events.on("connected", onCallConnected);
  queueService.events.on("ended", onCallEnded);
  queueService.events.on("logout", presenceSocket.logout);

  server.once("close", () => {
    calls.events.off("connected", onCallConnected);
    queueService.events.off("ended", onCallEnded);
    queueService.events.off("logout", presenceSocket.logout);
    presence.close();
  });



  // Chat remains disabled without its required dependencies.
  if (chatService) {
    const detachChat = attachChatSocket(
      io,
      chatNotifications,
    );

    server.once("close", detachChat);
  }

    // Automatically scrub expired messages while
  // the HTTP server is running.
  const chatRepository = options.chats;

  if (chatRepository) {
    server.once("listening", () => {
      const stopCleanup = startChatCleanup(
        () => chatRepository.deleteExpiredMessages(),
      );

      server.once("close", stopCleanup);
    });
  }

  // FR-019 group invite events reach each user's room, like the invites above.
  if (groupInviteService) {
    server.once("close", forwardGroupInviteEvents(io, groupInviteService));
    server.once("close", attachGroupSignal(io, createGroupSignalService(groupInviteService)));
  }

  server.once("close", () => { history.close(); queueService.close(); });

  return server;
}

function createApplication({
  repository,
  verifyIdToken,
  sessionSecret,
  callSessions = createMemoryCallSessionRepository(),
  reviews = createMemoryReviewRepository(repository),
  recording = { repository: createMemoryRecordingRepository() },
  reports = createMemoryReportRepository(),
  blocks = createMemoryBlockRepository(),
  blockDirectory = createBlockDirectory(),
  notices = createMemoryReportNoticeRepository(),
  friendships = createMemoryFriendshipRepository(),
  chats,
  isBlockedBetween,
  transcribeReport,
  now,
}: CreateAppOptions) {
  const app = express();
  const presence = createPresenceService();
  const chatNotifications = createChatNotifications();
  const authService = createAuthService({ repository, verifyIdToken });
  const sessionService = createSessionService(repository, sessionSecret);
  const matches = createMatchRepository();
  const profileService = createProfileService(repository, matches, callSessions, reviews);
  const block = createBlockController(createBlockService(
    blocks,
    callSessions,
    blockDirectory,
    repository,
    friendships,
    (blockerId, blockedId) => queueService.endMatchBetween(blockerId, blockedId),
    createSharedGroupsLookup(chats),
  ));
  const queueService = createQueueService(createQueueRepository(), matches, {
    accounts: repository, now, isBlocked: blockDirectory.isBlocked,
  });
  const auth = createAuthController(authService, sessionService);
  const profile = createProfileController(profileService);
  const certificate = createCertificateController(createCertificateService(repository));
  const guidelines = createGuidelinesController(createGuidelinesService(repository));
  const queue = createQueueController(queueService);
  // FR-016 re-request invites. Blocks in either direction look like no response.
  const inviteService = createInviteService(callSessions, repository, queueService, blockDirectory.isBlocked);
  const invite = createInviteController(inviteService);
  const callSessionService = createCallSessionService(callSessions, repository);
  const callSession = createCallSessionController(callSessionService);
  const reportService = createReportService(reports, repository, {
    storage: recording.storage,
    transcribe: transcribeReport,
    now: now ?? recording.now,
    reviews,
    calls: callSessionService,
    notices,
  });
  const review = createReviewController(createReviewService(callSessionService, reviews, reports));
  const report = createReportController(reportService);
  const requireSession = createRequireSession(sessionService);
    // FR-017 integration dependency.
  // Friendship and chat functionality require a real
  // bidirectional blocking checker.
  const friendshipService = isBlockedBetween
    ? createFriendshipService(
        friendships,
        callSessions,
        isBlockedBetween,
      )
    : null;


  const presenceController =
    friendshipService && isBlockedBetween
      ? createPresenceController(
          createPresenceAccessService({
            presence,
            areFriends: (first, second) =>
              friendshipService.areFriends(first, second),
            haveSharedEndedCall: (first, second) =>
              callSessions.haveSharedEndedCall(first, second),
            isBlockedBetween,
          }),
          callSessionService,
        )
      : null;



  // FR-019 group invites need accepted friends, so they exist only where the
  // friendship service does (the same condition as the friend routes).
  const groupInviteService = friendshipService
    ? createGroupInviteService({
        areFriends: (userId, otherUserId) =>
          friendshipService.areFriends(userId, otherUserId),
        isBlocked: blockDirectory.isBlocked,
        now,
      })
    : null;
  const groupInvite = groupInviteService
    ? createGroupInviteController(groupInviteService)
    : null;

  const friendship = friendshipService
    ? createFriendshipController(
        friendshipService,
        repository,
      )
    : null;

    const chatService = chats && friendshipService
    ? createChatService(
        chats,
        friendshipService,
        chatNotifications.notify,
        async (viewerId) => {
          const [blockedByMe, blockedMe] = await Promise.all([
            blocks.listForBlocker(viewerId),
            blocks.listForBlocked(viewerId),
          ]);
          return new Set([
            ...blockedByMe.map((row) => row.blocked_id),
            ...blockedMe.map((row) => row.blocker_id),
          ]);
        },
      )
    : null;

  const chat = chatService
    ? createChatController(chatService)
    : null;
  const recordingSessions = new Map<string, Promise<string>>();
  const evidence = createRecordingController(callSessions, {
    ...recording,
    authorizeReport: recording.authorizeReport ?? (async (reportId, userId, sessionId) => {
      const row = await reports.find(reportId);
      return Boolean(row && row.reporter_id === userId && row.session_id === sessionId);
    }),
    onStored: recording.onStored ?? (async (record) => {
      if (record.purpose !== "report" || !record.report_id) return;
      await reportService.retainClip(record.report_id, {
        object_key: record.object_key,
        duration_seconds: record.duration_seconds,
        size_bytes: record.size_bytes,
        expires_at: record.expires_at,
      }, record.captured_by, record.session_id);
    }),
  }, matches, recordingSessions);

  app.use(assignRequestId);
  app.use(express.json());

  app.post("/session/signup", auth.signup);
  app.post("/session/login", auth.login);
  app.post("/session/google", auth.google);
  app.post("/session/username", requireSession, auth.setUsername);
  app.post("/session/logout", queue.logout, auth.logout);
  app.get("/profile", requireSession, profile.getProfile);
  app.put("/profile", requireSession, profile.saveProfile);
  app.post("/guidelines/accept", requireSession, guidelines.accept);
  app.post("/proficient-languages/:id/certificates", requireSession, certificate.submit);
  app.get("/exams", requireSession, certificate.exams);
  // Verify that the current session belongs to an administrator.
  app.get(
    "/admin/me",
    requireSession,
    requireAdmin,
    (_req, res) => {
      res.status(200).json({
        role: "admin",
      });
    }
  );
  app.get(
    "/admin/certificates",
    requireSession,
    requireAdmin,
    certificate.list
  );
  app.post(
    "/admin/certificates/:id/review",
    requireSession,
    requireAdmin,
    certificate.review
  );
  app.get("/partners/:username/profile", requireSession, profile.getPartnerProfile);
  app.get("/queue", requireSession, queue.get);
  app.post("/queue", requireSession, queue.join);
  app.delete("/queue", requireSession, queue.leave);
  app.get("/sessions", requireSession, callSession.history);
  app.get("/sessions/:id", requireSession, callSession.feedback);
  app.post("/calls/:sessionId/reviews", requireSession, review.submit);
  app.post("/calls/:sessionId/report", requireSession, report.file);
  app.get("/blocks", requireSession, block.list);
  app.post("/blocks", requireSession, block.block);
  app.post("/invites", requireSession, invite.send);
  app.post("/invites/:id/accept", requireSession, invite.accept);
  app.post("/invites/:id/decline", requireSession, invite.decline);
  app.delete("/blocks/:userId", requireSession, block.unblock);
  app.get("/report-notices", requireSession, report.listNotices);
  app.get("/profile/misconducts", requireSession, report.ownHistory);
  app.post("/report-notices/:id/read", requireSession, report.acknowledgeNotice);
  app.delete("/match", requireSession, queue.endMatch);

  app.get("/matches/:matchId/recording-context", requireSession, evidence.context);
  app.post("/calls/:sessionId/recordings", requireSession, express.raw({ type: "video/webm", limit: MAX_RECORDING_BYTES }), evidence.upload, evidence.uploadError);
  app.get("/recordings/:id/playback", requireSession, requireAdmin, evidence.playback);
  app.get("/admin/reports", requireSession, report.list);
  app.get("/admin/reports/:id/video", requireSession, report.video);
  app.post("/admin/reports/:id/transcript", requireSession, report.retry);
  app.post("/admin/reports/:id/confirm", requireSession, report.confirm);
  app.post("/admin/reports/:id/dismiss", requireSession, report.dismiss);
  app.post("/admin/reports/:id/abusive", requireSession, report.abusive);
  app.get("/admin/reports/:id", requireSession, report.get);

  // FR-019 — Group calls: invites, answers, leave and per-person media state.
  if (groupInvite) {
    app.post("/group-calls", requireSession, groupInvite.send);
    app.post("/group-calls/invites/:inviteId/accept", requireSession, groupInvite.accept);
    app.post("/group-calls/invites/:inviteId/decline", requireSession, groupInvite.decline);
    app.get("/group-calls/:groupId", requireSession, groupInvite.get);
    app.post("/group-calls/:groupId/leave", requireSession, groupInvite.leave);
    app.put("/group-calls/:groupId/media", requireSession, groupInvite.media);
  }

  // FR-018 — Friendship system.
  if (friendship) {
    app.post(
      "/friend-requests",
      requireSession,
      friendship.sendRequest,
    );

    app.get(
      "/friend-requests",
      requireSession,
      friendship.listIncoming,
    );

    app.post(
      "/friend-requests/:id/accept",
      requireSession,
      friendship.acceptRequest,
    );

    app.post(
      "/friend-requests/:id/decline",
      requireSession,
      friendship.declineRequest,
    );

    app.get(
      "/friends",
      requireSession,
      friendship.listFriends,
    );

    app.delete(
      "/friends/:userId",
      requireSession,
      friendship.unfriend,
    );
  }
    // Feature #206 — Ephemeral Chat System.
  if (chat) {
    app.get(
      "/chat/conversations",
      requireSession,
      chat.listConversations,
    );

    app.post(
      "/chat/direct",
      requireSession,
      chat.openDirectConversation,
    );

    app.post(
      "/chat/groups",
      requireSession,
      chat.createGroupConversation,
    );

    app.get(
      "/chat/conversations/:conversationId",
      requireSession,
      chat.getConversationDetails,
    );

    app.get(
      "/chat/conversations/:conversationId/messages",
      requireSession,
      chat.listMessages,
    );

    app.post(
      "/chat/conversations/:conversationId/messages",
      requireSession,
      chat.sendMessage,
    );

    app.post(
      "/chat/conversations/:conversationId/members",
      requireSession,
      chat.addGroupMember,
    );

    app.delete(
      "/chat/conversations/:conversationId/members/:memberId",
      requireSession,
      chat.removeGroupMember,
    );

    app.post(
      "/chat/conversations/:conversationId/leave",
      requireSession,
      chat.leaveGroup,
    );

    app.patch(
      "/chat/conversations/:conversationId/members/:memberId/promote",
      requireSession,
      chat.promoteGroupMember,
    );

    app.patch(
      "/chat/conversations/:conversationId/name",
      requireSession,
      chat.updateGroupName,
    );

    app.patch(
      "/chat/conversations/:conversationId/picture",
      requireSession,
      chat.updateGroupPicture,
    );

    app.patch(
      "/chat/conversations/:conversationId/retention",
      requireSession,
      chat.updateRetention,
    );
  }


  // Feature #205 / #248 — User activity status.
  if (presenceController) {
    app.get(
      "/presence/:userId",
      requireSession,
      presenceController.getStatus,
    );

    app.get(
      "/presence/session/:sessionId",
      requireSession,
      presenceController.getSessionStatus,
    );
  }


  app.use(handleError);

  return {
    app,
    sessionService,
    queueService,
    inviteService,
    groupInviteService,
    matches,
    callSessionService,
    recordingSessions,
    chatService,
    chatNotifications,
    presence,
  };
}
