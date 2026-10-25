import { ApplicationError } from "../errors";
import type { AccountRepository } from "../types";
import type { CallSessionRepository } from "../repositories/callSession.repository";
import type { MatchRepository } from "../repositories/match.repository";
import { validateProfile } from "../utils/validateProfile";

export function createProfileService(
  repository: AccountRepository,
  matches: MatchRepository,
  callSessions?: CallSessionRepository,
) {
  // The card opens for a current match, or from call history for someone the
  // caller already finished a call with (FR-009).
  async function canViewCard(userId: string, partnerId: string) {
    if (userId === partnerId) {
      return false;
    }
    if (matches.hasActiveMatch(userId, partnerId)) {
      return true;
    }
    return (await callSessions?.haveSharedEndedCall(userId, partnerId)) ?? false;
  }

  return {
    async getPartnerProfile(userId: string, username: string) {
      const partnerUser = await repository.findUserByUsername(username);
      if (!partnerUser) {
        throw new ApplicationError("USER_NOT_FOUND", "User not found.");
      }
      const partner = await repository.getByUserId(partnerUser.id);
      if (!partner) {
        throw new ApplicationError("USER_NOT_FOUND", "User not found.");
      }
      if (!(await canViewCard(userId, partnerUser.id))) {
        throw new ApplicationError("NOT_A_MATCH", "Only a matched partner can view this card.");
      }
      return partner;
    },
    async saveProfile(userId: string, body: unknown) {
      const parsed = validateProfile(body);
      if (!parsed.ok) {
        throw new ApplicationError("VALIDATION_ERROR", parsed.message);
      }
      const saved = await repository.saveProfile(userId, parsed.value);
      if (!saved) {
        throw new ApplicationError("UNAUTHENTICATED", "Sign in required.");
      }
      return saved;
    },
  };
}

export type ProfileService = ReturnType<typeof createProfileService>;
