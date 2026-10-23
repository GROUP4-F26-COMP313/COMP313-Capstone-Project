import type { CefrLevel, LanguageTag } from "./utils/languages";

export type UserRole = "learner" | "admin";

export interface UserRecord {
  id: string;
  email: string | null;
  username: string | null;
  password_hash: string | null;
  google_subject: string | null;
  display_name: string;
  role: UserRole;
  created_at: string;
}

export interface NewAccountInput {
  email: string;
  username: string | null;
  passwordHash: string | null;
  googleSubject: string | null;
  displayName: string;
}

export interface ProficientRow {
  id: string;
  language: string;
  claimed_cefr: string;
  verified: boolean;
  verified_cefr: string | null;
}

export interface ProfileRecord {
  native_language: string | null;
  introduction: string;
  weight: number;
  consecutive_misconduct_reports: number;
  warning_gate_open: boolean;
  banned_until: string | null;
  guidelines_version_accepted: number | null;
  proficient: ProficientRow[];
  targets: string[];
}

export interface AccountRecord {
  user: UserRecord;
  profile: ProfileRecord;
}

export interface ProfileInput {
  native_language: LanguageTag;
  introduction: string;
  proficient: { language: LanguageTag; claimed_cefr: CefrLevel }[];
  targets: LanguageTag[];
}

export interface AccountRepository {
  findUserByEmail(email: string): Promise<UserRecord | null>;
  findUserByUsername(username: string): Promise<UserRecord | null>;
  findUserByGoogleSubject(subject: string): Promise<UserRecord | null>;
  createUserWithShell(input: NewAccountInput): Promise<AccountRecord>;
  attachGoogleSubject(userId: string, googleSubject: string): Promise<AccountRecord | null>;
  setUsername(userId: string, username: string): Promise<AccountRecord | null>;
  getByUserId(userId: string): Promise<AccountRecord | null>;
  saveProfile(userId: string, value: ProfileInput): Promise<AccountRecord | null>;
}

export interface GoogleIdentity {
  subject: string;
  email: string | null;
  emailVerified: boolean;
}

export interface SessionPayload {
  userId: string;
  googleSubject: string | null;
  issuedAt: number;
}
