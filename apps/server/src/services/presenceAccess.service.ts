
import type {
  ActivityStatus,
  PresenceService,
} from "./presence.service";

interface PresenceAccessDependencies {
  presence: PresenceService;

  areFriends: (
    first: string,
    second: string,
  ) => Promise<boolean>;

  haveSharedEndedCall: (
    first: string,
    second: string,
  ) => Promise<boolean>;

  isBlockedBetween: (
    first: string,
    second: string,
  ) => Promise<boolean>;
}

export function createPresenceAccessService({
  presence,
  areFriends,
  haveSharedEndedCall,
  isBlockedBetween,
}: PresenceAccessDependencies) {
  async function getStatus(
    viewerId: string,
    targetId: string,
  ): Promise<ActivityStatus> {
    if (viewerId === targetId) {
      return "offline";
    }

    if (await isBlockedBetween(viewerId, targetId)) {
      return "offline";
    }

    const friends = await areFriends(viewerId, targetId);

    const previousPartners =
      friends ||
      await haveSharedEndedCall(viewerId, targetId);

    if (!previousPartners) {
      return "offline";
    }

    // Recheck blocking after asynchronous relationship lookups.
    if (await isBlockedBetween(viewerId, targetId)) {
      return "offline";
    }

    return presence.getStatus(targetId);
  }

  return { getStatus };
}

export type PresenceAccessService =
  ReturnType<typeof createPresenceAccessService>;