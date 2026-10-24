import { ApplicationError } from "../errors";
import type { AccountRepository } from "../types";
import { CURRENT_GUIDELINES_VERSION } from "../utils/guidelines";

export type GuidelinesService = ReturnType<typeof createGuidelinesService>;

export function createGuidelinesService(repository: AccountRepository) {
  return {
    async accept(userId: string, body: unknown) {
      const version = (body as { version?: unknown } | null)?.version;
      if (!Number.isInteger(version)) {
        throw new ApplicationError("VALIDATION_ERROR", "version must be an integer.");
      }
      if (version !== CURRENT_GUIDELINES_VERSION) {
        throw new ApplicationError(
          "CONFLICT",
          "These guidelines are out of date. Reload and try again.",
        );
      }
      const saved = await repository.acceptGuidelines(userId, CURRENT_GUIDELINES_VERSION);
      if (!saved) {
        throw new ApplicationError("USER_NOT_FOUND", "Account not found.");
      }
    },
  };
}