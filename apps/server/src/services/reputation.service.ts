import { ApplicationError } from "../errors";
import type { AccountRepository } from "../types";

export const INITIAL_WEIGHT = 75;
export const WARNING_WEIGHT = 50;
export const CROSS_POOL_WAIT_MS = 30_000;
export type ReputationPool = "good" | "neutral" | "bad";

export function reputationPool(weight: number): ReputationPool {
  return weight >= 80 ? "good" : weight >= 65 ? "neutral" : "bad";
}

export function displayedReputation(weight: number): number {
  return Math.round(weight / 10) / 2;
}

export function adjustedWeight(weight: number, delta: number): number {
  return Math.min(100, Math.max(0, weight + delta));
}

export function createReputationService(repository: AccountRepository, onChanged?: () => Promise<void>) {
  return {
    async adjustWeight(userId: string, delta: number) {
      if (!Number.isSafeInteger(delta)) {
        throw new ApplicationError("VALIDATION_ERROR", "A reputation adjustment must be an integer.");
      }
      const account = await repository.applyWeightDelta(userId, delta);
      if (!account) throw new ApplicationError("USER_NOT_FOUND", "Account not found.");
      try {
        await onChanged?.();
      } catch {
        // The score is already committed. A failed queue refresh must not invite a duplicate adjustment.
        console.error("Reputation saved; queued eligibility will refresh on its next check.");
      }
      return account;
    },
  };
}
