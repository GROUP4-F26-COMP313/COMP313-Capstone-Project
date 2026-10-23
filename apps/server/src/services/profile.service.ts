import { ApplicationError } from "../errors";
import type { AccountRepository } from "../types";
import type { MatchRepository } from "../repositories/match.repository";
import { validateProfile } from "../utils/validateProfile";

export function createProfileService(repository: AccountRepository, matches: MatchRepository) {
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
      if (!matches.hasActiveMatch(userId, partnerUser.id)) {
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
