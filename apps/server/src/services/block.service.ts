import { ApplicationError } from "../errors";
import type { BlockDirectory, BlockRepository } from "../repositories/block.repository";
import type { CallSessionRepository } from "../repositories/callSession.repository";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function createBlockService(
  blocks: BlockRepository,
  calls: Pick<CallSessionRepository, "haveSharedConnectedCall">,
  directory: BlockDirectory,
) {
  return {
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
      return { user_id: saved.blocked_id };
    },
  };
}

function parseUserId(body: unknown): string {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new ApplicationError("VALIDATION_ERROR", "A valid user_id is required.");
  }
  const userId = (body as Record<string, unknown>).user_id;
  if (typeof userId !== "string" || !UUID.test(userId)) {
    throw new ApplicationError("VALIDATION_ERROR", "A valid user_id is required.");
  }
  return userId.toLowerCase();
}
