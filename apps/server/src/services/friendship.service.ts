import { ApplicationError } from "../errors";
import type { CallSessionRepository } from "../repositories/callSession.repository";
import type {
  FriendshipRecord,
  FriendshipRepository,
} from "../repositories/friendship.repository";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// FR-017 integration point.
// The implementation must check BOTH directions.
// Do not substitute an always-false implementation in the app.
export type BlockCheck = (
  userId: string,
  otherUserId: string,
) => Promise<boolean>;

export function createFriendshipService(
  friendships: FriendshipRepository,
  calls: Pick<
    CallSessionRepository,
    "haveSharedConnectedCall"
  >,
  isBlockedBetween: BlockCheck,
) {
  // Keep blocked relationships private.
  async function availableRows(
    userId: string,
    rows: FriendshipRecord[],
  ): Promise<FriendshipRecord[]> {
    const results = await Promise.all(
      rows.map(async (row) => {
        const otherUserId =
          row.requester_id === userId
            ? row.addressee_id
            : row.requester_id;

        const blocked = await isBlockedBetween(
          userId,
          otherUserId,
        );

        return blocked ? null : row;
      }),
    );

    return results.filter(
      (row): row is FriendshipRecord => row !== null,
    );
  }

  return {
    // Send a friend request.
    // requesterId must come from the authenticated session.
    async sendRequest(
      requesterId: string,
      body: unknown,
    ): Promise<FriendshipRecord> {
      requesterId = parseId(requesterId);

      if (
        !body ||
        typeof body !== "object" ||
        Array.isArray(body)
      ) {
        throw new ApplicationError(
          "VALIDATION_ERROR",
          "A user_id is required.",
        );
      }

      const addresseeId = parseId(
        (body as Record<string, unknown>).user_id,
      );

      if (requesterId === addresseeId) {
        throw new ApplicationError(
          "VALIDATION_ERROR",
          "You cannot add yourself as a friend.",
        );
      }

      const sharedCall =
        await calls.haveSharedConnectedCall(
          requesterId,
          addresseeId,
        );

      if (!sharedCall) {
        throw new ApplicationError(
          "NOT_A_MATCH",
          "This user is unavailable.",
        );
      }

      if (
        await isBlockedBetween(requesterId, addresseeId)
      ) {
        throw new ApplicationError(
          "UNAVAILABLE",
          "This user is unavailable.",
        );
      }

      return friendships.createPending(
        requesterId,
        addresseeId,
      );
    },

    // Retrieve incoming pending friend requests.
    async listIncoming(
      userId: string,
    ): Promise<FriendshipRecord[]> {
      userId = parseId(userId);

      const rows = await friendships.listIncoming(userId);

      return availableRows(userId, rows);
    },

    // Accept a request. Only the intended recipient may accept.
    async acceptRequest(
      userId: string,
      requestId: string,
    ): Promise<FriendshipRecord> {
      userId = parseId(userId);
      requestId = parseId(requestId, "request_id");

      const row = await friendships.findById(requestId);

      if (
        !row ||
        row.addressee_id !== userId ||
        row.status !== "pending"
      ) {
        throw new ApplicationError(
          "NOT_FOUND",
          "Friend request not found.",
        );
      }

      if (
        await isBlockedBetween(
          userId,
          row.requester_id,
        )
      ) {
        throw new ApplicationError(
          "UNAVAILABLE",
          "This user is unavailable.",
        );
      }

      const accepted = await friendships.acceptPending(
        requestId,
        userId,
      );

      if (!accepted) {
        throw new ApplicationError(
          "NOT_FOUND",
          "Friend request not found.",
        );
      }

      return accepted;
    },

    // Decline a pending request.
    // Only the intended recipient may decline.
    async declineRequest(
      userId: string,
      requestId: string,
    ): Promise<void> {
      userId = parseId(userId);
      requestId = parseId(requestId, "request_id");

      const removed = await friendships.declinePending(
        requestId,
        userId,
      );

      if (!removed) {
        throw new ApplicationError(
          "NOT_FOUND",
          "Friend request not found.",
        );
      }
    },

    // Retrieve accepted friendships.
    async listFriends(
      userId: string,
    ): Promise<FriendshipRecord[]> {
      userId = parseId(userId);

      const rows = await friendships.listFriends(userId);

      return availableRows(userId, rows);
    },

    // Either participant may remove an accepted friendship.
    async unfriend(
      userId: string,
      otherUserId: string,
    ): Promise<void> {
      userId = parseId(userId);
      otherUserId = parseId(otherUserId);

      if (userId === otherUserId) {
        throw new ApplicationError(
          "VALIDATION_ERROR",
          "You cannot unfriend yourself.",
        );
      }

      const removed = await friendships.removeAccepted(
        userId,
        otherUserId,
      );

      if (!removed) {
        throw new ApplicationError(
          "NOT_FOUND",
          "Friendship not found.",
        );
      }
    },

    // Reusable by future messaging and invitation services.
    // Pending requests are not accepted friendships.
    async areFriends(
      userId: string,
      otherUserId: string,
    ): Promise<boolean> {
      userId = parseId(userId);
      otherUserId = parseId(otherUserId);

      if (
        userId === otherUserId ||
        await isBlockedBetween(userId, otherUserId)
      ) {
        return false;
      }

      const row = await friendships.findBetween(
        userId,
        otherUserId,
      );

      return row?.status === "accepted";
    },
  };
}

export type FriendshipService = ReturnType<
  typeof createFriendshipService
>;

function parseId(
  value: unknown,
  field = "user_id",
): string {
  if (
    typeof value !== "string" ||
    !UUID.test(value)
  ) {
    throw new ApplicationError(
      "VALIDATION_ERROR",
      `A valid ${field} is required.`,
    );
  }

  return value.toLowerCase();
}
