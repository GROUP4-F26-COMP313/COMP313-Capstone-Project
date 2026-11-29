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
  calls: Pick<CallSessionRepository, "haveSharedConnectedCall">,
  directory: BlockDirectory,
  accounts: Pick<AccountRepository, "getByUserId">,
  friendships: Pick<FriendshipRepository, "removeBetween">,
) {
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
    async block(callerId: string, body: unknown): Promise<{ user_id: string }> {
      const blockerId = callerId.toLowerCase();
      const blockedId = parseUserId(body);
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
      return { user_id: saved.blocked_id };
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

function parseUserId(body: unknown): string {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new ApplicationError("VALIDATION_ERROR", "A valid user_id is required.");
  }
  return parseId((body as Record<string, unknown>).user_id);
}

function parseId(userId: unknown): string {
  if (typeof userId !== "string" || !UUID.test(userId)) {
    throw new ApplicationError("VALIDATION_ERROR", "A valid user_id is required.");
  }
  return userId.toLowerCase();
}
