import { randomUUID } from "crypto";
import { AccountConflictError } from "../errors";
import type {
  AccountRecord,
  AccountRepository,
  NewAccountInput,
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
}

export function createMemoryRepository(): MemoryRepository {
  const users: UserRecord[] = [];
  const profiles = new Map<string, StoredProfile>();
  const proficient = new Map<string, ProfileRecord["proficient"]>();
  const targets = new Map<string, string[]>();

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
      proficient.set(
        userId,
        value.proficient.map((row) => ({
          id: randomUUID(),
          language: row.language,
          claimed_cefr: row.claimed_cefr,
          verified: false,
          verified_cefr: null,
        })),
      );
      targets.set(userId, [...value.targets]);
      return bundle(user);
    },
  };
}

function emptyProfile(): StoredProfile {
  return {
    native_language: null,
    introduction: "",
    weight: 70,
    consecutive_misconduct_reports: 0,
    warning_gate_open: false,
    banned_until: null,
    guidelines_version_accepted: null,
  };
}
