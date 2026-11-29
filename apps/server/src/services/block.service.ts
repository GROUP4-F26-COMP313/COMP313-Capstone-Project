import { ApplicationError } from "../errors";
import type { BlockDirectory, BlockRepository } from "../repositories/block.repository";
import type { CallSessionRepository } from "../repositories/callSession.repository";
import type { FriendshipRepository } from "../repositories/friendship.repository";
import type { AccountRepository } from "../types";

export interface BlockedUser {
  user_id: string;
  display_name: string;
  blocked_at: string;
}

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function createBlockService(
  blocks: BlockRepository,
  calls: Pick<CallSessionRepository, "haveSharedConnectedCall" | "find">,
  directory: BlockDirectory,
  accounts: Pick<AccountRepository, "getByUserId">,
  friendships: Pick<FriendshipRepository, "removeBetween">,
  // Ends a live call between the pair. The other person sees a normal leave.
  endLiveCall: (blockerId: string, blockedId: string) => void = () => {},
) {
  // The one other person in a connected call the caller took part in.
  async function partnerInCall(callerId: string, sessionId: string): Promise<string> {
    const session = await calls.find(sessionId);
    const inCall = session?.participants.some((row) => row.user_id.toLowerCase() === callerId);
    const others = session?.participants.filter((row) => row.user_id.toLowerCase() !== callerId) ?? [];
    if (!session || !inCall || !session.connected || others.length !== 1) {
      throw new ApplicationError("UNAVAILABLE", "That person is not available.");
    }
    return others[0].user_id.toLowerCase();
  }

  return {
    // Only the caller's own blocks. Who blocked the caller is never shown.
    async list(callerId: string): Promise<BlockedUser[]> {
      const rows = await blocks.listForBlocker(callerId.toLowerCase());
      return Promise.all(rows.map(async (row) => {
        const account = await accounts.getByUserId(row.blocked_id);
        return {
          user_id: row.blocked_id,
          display_name:
            account?.user.display_name?.trim() ||
            account?.user.username ||
            "Language partner",
          blocked_at: row.created_at,
        };
      }));
    },

    // Stores a block for the caller. The misconduct report is a different row.
    // The body names either the person (user_id) or a past one-to-one call
    // (session_id). Call history has no partner ids, so it blocks by call, and
    // the reply then names the call, not the person.
    async block(
      callerId: string,
      body: unknown,
    ): Promise<{ user_id: string } | { session_id: string }> {
      const blockerId = callerId.toLowerCase();
      const target = parseTarget(body);
      const blockedId = "user_id" in target
        ? target.user_id
        : await partnerInCall(blockerId, target.session_id);
      if (blockerId === blockedId) {
        throw new ApplicationError("VALIDATION_ERROR", "You cannot choose yourself.");
      }
      const shared = await calls.haveSharedConnectedCall(blockerId, blockedId);
      if (!shared) {
        throw new ApplicationError("UNAVAILABLE", "That person is not available.");
      }
      const saved = await blocks.create(blockerId, blockedId);
      directory.remember(saved.blocker_id, saved.blocked_id);
      // A block ends the friendship, and any pending request, for both people.
      await friendships.removeBetween(saved.blocker_id, saved.blocked_id);
      // Blocking mid-call leaves the call, even if the blocker's tab never hangs up.
      endLiveCall(saved.blocker_id, saved.blocked_id);
      return "user_id" in target
        ? { user_id: saved.blocked_id }
        : { session_id: target.session_id };
    },

    // Removes the caller's own block only. Someone else's block reads as missing.
    async unblock(callerId: string, userId: unknown): Promise<void> {
      const blockerId = callerId.toLowerCase();
      const blockedId = parseId(userId);
      const removed = await blocks.remove(blockerId, blockedId);
      if (!removed) {
        throw new ApplicationError("NOT_FOUND", "You have not blocked that person.");
      }
      // A block the other person made still keeps the pair apart.
      if (!(await blocks.exists(blockedId, blockerId))) {
        directory.forget(blockerId, blockedId);
      }
    },
  };
}

function parseTarget(body: unknown): { user_id: string } | { session_id: string } {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new ApplicationError("VALIDATION_ERROR", "A valid user_id or session_id is required.");
  }
  const { user_id: userId, session_id: sessionId } = body as Record<string, unknown>;
  if (userId !== undefined && sessionId !== undefined) {
    throw new ApplicationError("VALIDATION_ERROR", "Send user_id or session_id, not both.");
  }
  if (sessionId !== undefined) {
    if (typeof sessionId !== "string" || !UUID.test(sessionId)) {
      throw new ApplicationError("VALIDATION_ERROR", "A valid session_id is required.");
    }
    return { session_id: sessionId.toLowerCase() };
  }
  return { user_id: parseId(userId) };
}

function parseId(userId: unknown): string {
  if (typeof userId !== "string" || !UUID.test(userId)) {
    throw new ApplicationError("VALIDATION_ERROR", "A valid user_id is required.");
  }
  return userId.toLowerCase();
}
