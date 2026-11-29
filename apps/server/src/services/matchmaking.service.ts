import type { MatchRecord, MatchRepository } from "../repositories/match.repository";
import type { QueueCandidate, QueueRepository } from "../repositories/queue.repository";

function practiceLanguage(learner: QueueCandidate, partner: QueueCandidate): string | undefined {
  const offered = new Set([partner.profile.native_language, ...partner.profile.proficient.map(row => row.language)]);
  return learner.target_languages.find(language => offered.has(language));
}

export function createMatchmakingService(
  queue: QueueRepository,
  matches: MatchRepository,
  isBlocked: (first: string, second: string) => boolean = () => false,
) {
  return {
    match(): MatchRecord[] {
      const created: MatchRecord[] = [];
      const candidates = queue.list();
      for (let firstIndex = 0; firstIndex < candidates.length; firstIndex += 1) {
        const first = candidates[firstIndex];
        if (!queue.get(first.user_id)) continue;
        for (const second of candidates.slice(firstIndex + 1)) {
          if (!queue.get(second.user_id)) continue;
          if (isBlocked(first.user_id, second.user_id)) continue;
          const firstLanguage = practiceLanguage(first, second);
          const secondLanguage = practiceLanguage(second, first);
          if (!firstLanguage || !secondLanguage) continue;
          queue.remove(first.user_id, first.connection_id);
          queue.remove(second.user_id, second.connection_id);
          created.push(matches.add(
            { ...first, target_language: firstLanguage },
            { ...second, target_language: secondLanguage },
          ));
          break;
        }
      }
      return created;
    },
  };
}
