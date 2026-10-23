import { ApplicationError } from "../errors";
import type { AccountRepository } from "../types";
import { validateProfile } from "../utils/validateProfile";

export function createProfileService(repository: AccountRepository) {
  return {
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
