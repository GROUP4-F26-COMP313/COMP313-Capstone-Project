import { randomUUID } from "crypto";
import { AccountConflictError } from "../errors";
import { applyAbusiveReporter, applyFiledReport, reverseFiledReport, type MisconductState } from "../utils/misconductRules";
import { adjustedWeight, INITIAL_WEIGHT, WARNING_WEIGHT } from "../services/reputation.service";
import type {
  AccountRecord,
  AccountRepository,
  AdminCertificateSubmission,
  CertificateSubmission,
  NewAccountInput,
  NewCertificateInput,
  ProfileInput,
  ProfileRecord,
  UserRecord,
  UserRole,
} from "../types";

interface StoredProfile {
  native_language: string | null;
  introduction: string;
  weight: number;
  consecutive_misconduct_reports: number;
  warning_gate_open: boolean;
  banned_until: string | null;
  guidelines_version_accepted: number | null;
  guidelines_accepted_at: string | null;
}

export interface MemoryRepository extends AccountRepository {
  users: UserRecord[];
  seedUser(input: {
    email: string;
    role: UserRole;
    username?: string | null;
    googleSubject?: string | null;
    displayName?: string;
  }): UserRecord;
  submissions: CertificateSubmission[];
  recordActiveMatch(userId: string, otherUserId: string): void;
  setProficientVerified(
    userId: string,
    language: string,
    verified: boolean,
    verifiedCefr?: string | null,
  ): boolean;
}

export function createMemoryRepository(): MemoryRepository {
  const users: UserRecord[] = [];
  const profiles = new Map<string, StoredProfile>();
  const proficient = new Map<string, ProfileRecord["proficient"]>();
  const targets = new Map<string, string[]>();
  const activeMatches = new Set<string>();
  const submissions: CertificateSubmission[] = [];

  function pairKey(left: string, right: string): string {
    return left < right ? `${left}\0${right}` : `${right}\0${left}`;
  }

  function bundle(user: UserRecord): AccountRecord {
    const profile = profiles.get(user.id);
    if (!profile) {
      throw new Error("Profile shell is missing.");
    }
    return {
      user: { ...user },
      profile: {
        ...profile,
        proficient: (proficient.get(user.id) ?? []).map((row) => ({ ...row })),
        targets: [...(targets.get(user.id) ?? [])],
      },
    };
  }

  function sameUsername(left: string | null, right: string): boolean {
    return left !== null && left.toLowerCase() === right.toLowerCase();
  }

  return {
    users,
    submissions,
    async findUserByEmail(email) {
      const normalized = email.trim().toLowerCase();
      return users.find((user) => user.email?.toLowerCase() === normalized) ?? null;
    },
    async findUserByUsername(username) {
      const normalized = username.trim().toLowerCase();
      return users.find((user) => user.username?.toLowerCase() === normalized) ?? null;
    },
    async findUserByGoogleSubject(subject) {
      return users.find((user) => user.google_subject === subject) ?? null;
    },
    async createUserWithShell(input: NewAccountInput) {
      const email = input.email.trim().toLowerCase();
      if (users.some((user) => user.email?.toLowerCase() === email)) {
        throw new AccountConflictError("email");
      }
      if (
        input.username &&
        users.some((user) => sameUsername(user.username, input.username as string))
      ) {
        throw new AccountConflictError("username");
      }
      if (
        input.googleSubject &&
        users.some((user) => user.google_subject === input.googleSubject)
      ) {
        throw new AccountConflictError("google_subject");
      }
      const user: UserRecord = {
        id: randomUUID(),
        email,
        username: input.username,
        password_hash: input.passwordHash,
        google_subject: input.googleSubject,
        display_name: input.displayName,
        role: "learner",
        created_at: new Date().toISOString(),
      };
      users.push(user);
      profiles.set(user.id, emptyProfile());
      proficient.set(user.id, []);
      targets.set(user.id, []);
      return bundle(user);
    },
    seedUser(input) {
      const email = input.email.trim().toLowerCase();
      if (users.some((user) => user.email?.toLowerCase() === email)) {
        throw new AccountConflictError("email");
      }
      const username = input.username ?? null;
      const user: UserRecord = {
        id: randomUUID(),
        email,
        username,
        password_hash: null,
        google_subject: input.googleSubject ?? null,
        display_name: input.displayName ?? username ?? "",
        role: input.role,
        created_at: new Date().toISOString(),
      };
      users.push(user);
      profiles.set(user.id, emptyProfile());
      proficient.set(user.id, []);
      targets.set(user.id, []);
      return user;
    },
    async attachGoogleSubject(userId, googleSubject) {
      const user = users.find((row) => row.id === userId);
      if (!user) {
        return null;
      }
      if (user.google_subject === googleSubject) {
        return bundle(user);
      }
      if (user.google_subject) {
        return bundle(user);
      }
      const taken = users.some(
        (row) => row.id !== userId && row.google_subject === googleSubject,
      );
      if (!taken) {
        user.google_subject = googleSubject;
      }
      return bundle(user);
    },
    async setUsername(userId, username) {
      const user = users.find((row) => row.id === userId);
      if (!user) {
        return null;
      }
      if (user.username) {
        throw new AccountConflictError("username", "already_set");
      }
      if (users.some((row) => row.id !== userId && sameUsername(row.username, username))) {
        throw new AccountConflictError("username");
      }
      user.username = username;
      user.display_name = username;
      return bundle(user);
    },
    async acceptGuidelines(userId, version) {
      const user = users.find((row) => row.id === userId);
      const current = profiles.get(userId);
      if (!user || !current) {
        return null;
      }
      profiles.set(userId, {
        ...current,
        guidelines_version_accepted: version,
        guidelines_accepted_at: new Date().toISOString(),
        warning_gate_open: false,
      });
      return bundle(user);
    },
    async applyWeightDelta(userId, delta) {
      const user = users.find((row) => row.id === userId);
      const current = profiles.get(userId);
      if (!user || !current || !Number.isSafeInteger(delta)) {
        return null;
      }
      const misconduct = current.consecutive_misconduct_reports;
      profiles.set(userId, {
        ...current,
        weight: adjustedWeight(current.weight, delta),
        warning_gate_open: current.warning_gate_open || (current.weight > WARNING_WEIGHT && adjustedWeight(current.weight, delta) <= WARNING_WEIGHT),
      });
      const saved = bundle(user);
      if (saved.profile.consecutive_misconduct_reports !== misconduct) {
        throw new Error("A weight change must not change the misconduct count.");
      }
      return saved;
    },
    async recordMisconductReport(userId, at, reverseGoodSession) {
      const user = users.find((row) => row.id === userId);
      const current = profiles.get(userId);
      if (!user || !current) return null;
      const next = applyFiledReport(moderationState(current), at, reverseGoodSession);
      if (current.weight > WARNING_WEIGHT && next.state.weight <= WARNING_WEIGHT && next.consequence.outcome !== "ban") {
        next.state.warning_gate_open = true;
        next.consequence.warning_gate_open = true;
      }
      profiles.set(userId, { ...current, ...storedModeration(next.state) });
      return next.consequence;
    },
    async markAbusiveReporter(userId) {
      const user = users.find((row) => row.id === userId);
      const current = profiles.get(userId);
      if (!user || !current) return null;
      const count = current.consecutive_misconduct_reports;
      const next = applyAbusiveReporter(moderationState(current));
      profiles.set(userId, { ...current, ...storedModeration(next) });
      const saved = bundle(user);
      if (saved.profile.consecutive_misconduct_reports !== count) {
        throw new Error("An abusive-reporter action must not change the misconduct count.");
      }
      if (saved.profile.weight > 20 || saved.profile.weight > current.weight) {
        throw new Error("An abusive-reporter action must not raise the weight.");
      }
      return saved;
    },
    async reverseMisconductReport(userId, filed) {
      const user = users.find((row) => row.id === userId);
      const current = profiles.get(userId);
      if (!user || !current) return null;
      const next = reverseFiledReport(moderationState(current), filed);
      profiles.set(userId, { ...current, ...storedModeration(next) });
      return bundle(user);
    },
    async getQueueEligibility(userIds) {
      return userIds.flatMap(user_id => {
        const profile = profiles.get(user_id);
        return profile ? [{ user_id, weight: profile.weight, warning_gate_open: profile.warning_gate_open, banned_until: profile.banned_until }] : [];
      });
    },
    async getByUserId(userId) {
      const user = users.find((row) => row.id === userId);
      if (!user) {
        return null;
      }
      return bundle(user);
    },
    async saveProfile(userId, value: ProfileInput) {
      const user = users.find((row) => row.id === userId);
      const current = profiles.get(userId);
      if (!user || !current) {
        return null;
      }
      profiles.set(userId, {
        ...current,
        native_language: value.native_language,
        introduction: value.introduction,
      });
      const existing = proficient.get(userId) ?? [];
      const next = value.proficient.map((row) => {
        const previous = existing.find((item) => item.language === row.language);
        if (previous) {
          return {
            id: previous.id,
            language: row.language,
            claimed_cefr: row.claimed_cefr,
            verified: previous.verified,
            verified_cefr: previous.verified_cefr,
          };
        }
        return {
          id: randomUUID(),
          language: row.language,
          claimed_cefr: row.claimed_cefr,
          verified: false,
          verified_cefr: null,
        };
      });
      const kept = new Set(next.map((row) => row.id));
      for (let index = submissions.length - 1; index >= 0; index -= 1) {
        const submission = submissions[index];
        if (submission.user_id === userId && !kept.has(submission.proficient_language_id)) {
          submissions.splice(index, 1);
        }
      }
      proficient.set(userId, next);
      targets.set(userId, [...value.targets]);
      return bundle(user);
    },
    async findProficientLanguage(id) {
      for (const [userId, rows] of proficient) {
        const row = rows.find((item) => item.id === id);
        if (row) {
          return { ...row, user_id: userId };
        }
      }
      return null;
    },
    async createCertificateSubmission(input: NewCertificateInput) {
      let ownerId: string | null = null;
      for (const [userId, rows] of proficient) {
        if (rows.some((item) => item.id === input.proficientLanguageId)) {
          ownerId = userId;
          break;
        }
      }
      if (!ownerId || ownerId !== input.userId) {
        return null;
      }
      const submission: CertificateSubmission = {
        id: randomUUID(),
        user_id: input.userId,
        proficient_language_id: input.proficientLanguageId,
        exam: input.exam,
        scores: input.scores,
        file_object_key: "",
        original_filename: input.originalFilename,
        media_type: input.mediaType,
        size_bytes: input.sizeBytes,
        module_result: input.moduleResult,
        status: "pending",
        admin_cefr: null,
        reviewed_by: null,
      };
      submissions.push(submission);
      return submission;
    },
    async listCertificateSubmissions(): Promise<AdminCertificateSubmission[]> {
      return submissions
        .map((submission) => {
          const user = users.find(
            (user) => user.id === submission.user_id
          );

          const language = proficient
            .get(submission.user_id)
            ?.find(
              (row) => row.id === submission.proficient_language_id
            );

          if (!user || !language) {
            return null;
          }

          return {
            ...submission,
            username: user.username,
            display_name: user.display_name,
            email: user.email,
            language: language.language,
          };
        })
        .filter(
          (item): item is AdminCertificateSubmission =>
            item !== null
        )
        .sort((a, b) => a.id.localeCompare(b.id));
    },

    async reviewCertificateSubmission(submissionId, adminId, decision, cefr) {
      const admin = users.find(
        (user) => user.id === adminId && user.role === "admin"
      );

      if (!admin) {
        return null;
      }

      const submission = submissions.find(
        (item) =>
          item.id === submissionId &&
          item.status === "pending"
      );

      if (!submission) {
        return null;
      }

      if (decision === "approved") {
        if (!cefr) {
          return null;
        }
        const row = proficient
          .get(submission.user_id)
          ?.find((item) => item.id === submission.proficient_language_id);
        if (!row) {
          return null;
        }
        row.verified = true;
        row.verified_cefr = cefr;
        submission.admin_cefr = cefr;
      } else {
        submission.admin_cefr = null;
      }

      submission.status = decision;
      submission.reviewed_by = adminId;

      return { ...submission };
    },


    async hasActiveMatch(userId, otherUserId) {
      if (userId === otherUserId) {
        return false;
      }
      return activeMatches.has(pairKey(userId, otherUserId));
    },
    recordActiveMatch(userId, otherUserId) {
      if (userId === otherUserId) {
        return;
      }
      activeMatches.add(pairKey(userId, otherUserId));
    },
    setProficientVerified(userId, language, verified, verifiedCefr) {
      const row = proficient.get(userId)?.find((item) => item.language === language);
      if (!row) {
        return false;
      }
      row.verified = verified;
      if (verifiedCefr !== undefined) {
        row.verified_cefr = verifiedCefr;
      }
      return true;
    },
  };
}

function moderationState(profile: StoredProfile): MisconductState {
  return {
    weight: profile.weight,
    misconduct_count: profile.consecutive_misconduct_reports,
    warning_gate_open: profile.warning_gate_open,
    banned_until: profile.banned_until,
    guidelines_version_accepted: profile.guidelines_version_accepted,
    guidelines_accepted_at: profile.guidelines_accepted_at,
  };
}

function storedModeration(state: MisconductState): Pick<StoredProfile, "weight" | "consecutive_misconduct_reports" | "warning_gate_open" | "banned_until" | "guidelines_version_accepted" | "guidelines_accepted_at"> {
  return {
    weight: state.weight,
    consecutive_misconduct_reports: state.misconduct_count,
    warning_gate_open: state.warning_gate_open,
    banned_until: state.banned_until,
    guidelines_version_accepted: state.guidelines_version_accepted,
    guidelines_accepted_at: state.guidelines_accepted_at,
  };
}

function emptyProfile(): StoredProfile {
  return {
    native_language: null,
    introduction: "",
    weight: INITIAL_WEIGHT,
    consecutive_misconduct_reports: 0,
    warning_gate_open: false,
    banned_until: null,
    guidelines_version_accepted: null,
    guidelines_accepted_at: null,
  };
}
