import { ApplicationError } from "../errors";
import type { CallSessionRepository } from "../repositories/callSession.repository";
import type { FriendshipRecord, FriendshipRepository } from "../repositories/friendship.repository";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// FR-017 integration point. The implementation must check BOTH directions.
// Required: do not substitute an always-false implementation in the app.
export type BlockCheck = (userId: string, otherUserId: string) => Promise<boolean>;

export function createFriendshipService(
  friendships: FriendshipRepository,
  calls: Pick<CallSessionRepository, "haveSharedConnectedCall">,
  isBlockedBetween: BlockCheck,
) {
  return {
    // requesterId must come from the authenticated session, never the body.
    async sendRequest(requesterId: string, body: unknown): Promise<FriendshipRecord> {
      requesterId = parseId(requesterId);
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        throw new ApplicationError("VALIDATION_ERROR", "A user_id is required.");
      }
      const addresseeId = parseId((body as Record<string, unknown>).user_id);
      if (requesterId === addresseeId) {
        throw new ApplicationError("VALIDATION_ERROR", "You cannot add yourself as a friend.");
      }
      if (!(await calls.haveSharedConnectedCall(requesterId, addresseeId))) {
        throw new ApplicationError("NOT_A_MATCH", "This user is unavailable.");
      }
      // Keep the block private; never reveal the direction or existence of a block.
      if (await isBlockedBetween(requesterId, addresseeId)) {
        throw new ApplicationError("UNAVAILABLE", "This user is unavailable.");
      }
      return friendships.createPending(requesterId, addresseeId);
    },

    // Reusable by future direct messaging and friend-call invitation services.
    // Pending requests are not friendships, and blocked pairs are unavailable.
    async areFriends(userId: string, otherUserId: string): Promise<boolean> {
      userId = parseId(userId);
      otherUserId = parseId(otherUserId);
      if (userId === otherUserId || await isBlockedBetween(userId, otherUserId)) return false;
      const row = await friendships.findBetween(userId, otherUserId);
      return row?.status === "accepted";
    },
  };
}

export type FriendshipService = ReturnType<typeof createFriendshipService>;

function parseId(value: unknown): string {
  if (typeof value !== "string" || !UUID.test(value)) {
    throw new ApplicationError("VALIDATION_ERROR", "A valid user_id is required.");
  }
  return value.toLowerCase();
}
