import type { CertificateScores, ExamId, ModuleResult } from "./utils/cefrModule";
import type { CefrLevel, LanguageTag } from "./utils/languages";
import type { FiledConsequence } from "./utils/misconductRules";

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
  guidelines_accepted_at: string | null;
  proficient: ProficientRow[];
  targets: string[];
}

export interface AccountRecord {
  user: UserRecord;
  profile: ProfileRecord;
}

export interface QueueEligibility {
  user_id: string;
  weight: number;
  warning_gate_open: boolean;
  banned_until: string | null;
}

export interface ProfileInput {
  native_language: LanguageTag;
  introduction: string;
  proficient: { language: LanguageTag; claimed_cefr: CefrLevel }[];
  targets: LanguageTag[];
}

export interface OwnedProficientRow extends ProficientRow {
  user_id: string;
}

export type CertificateStatus = "pending" | "approved" | "rejected";

export interface CertificateSubmission {
  id: string;
  user_id: string;
  proficient_language_id: string;
  exam: ExamId;
  scores: CertificateScores;
  file_object_key: string;
  original_filename: string;
  media_type: string;
  size_bytes: number;
  module_result: ModuleResult;
  status: CertificateStatus;
  admin_cefr: CefrLevel | null;
  reviewed_by: string | null;
}

export interface AdminCertificateSubmission extends CertificateSubmission {
  username: string | null;
  display_name: string;
  email: string | null;
  language: string;
}

export interface NewCertificateInput {
  userId: string;
  proficientLanguageId: string;
  exam: ExamId;
  scores: CertificateScores;
  originalFilename: string;
  mediaType: string;
  sizeBytes: number;
  moduleResult: ModuleResult;
}

export interface AccountRepository {
  getQueueEligibility(userIds: string[]): Promise<QueueEligibility[]>;
  findUserByEmail(email: string): Promise<UserRecord | null>;
  findUserByUsername(username: string): Promise<UserRecord | null>;
  findUserByGoogleSubject(subject: string): Promise<UserRecord | null>;
  createUserWithShell(input: NewAccountInput): Promise<AccountRecord>;
  attachGoogleSubject(userId: string, googleSubject: string): Promise<AccountRecord | null>;
  setUsername(userId: string, username: string): Promise<AccountRecord | null>;
  getByUserId(userId: string): Promise<AccountRecord | null>;
  saveProfile(userId: string, value: ProfileInput): Promise<AccountRecord | null>;
  findProficientLanguage(id: string): Promise<OwnedProficientRow | null>;
  createCertificateSubmission(input: NewCertificateInput): Promise<CertificateSubmission | null>;
  listCertificateSubmissions(): Promise<AdminCertificateSubmission[]>;
  reviewCertificateSubmission(
    submissionId: string,
    adminId: string,
    decision: "approved" | "rejected",
    cefr: CefrLevel | null,
    reason: string | null,
  ): Promise<CertificateSubmission | null>;
  hasActiveMatch(userId: string, otherUserId: string): Promise<boolean>;
  acceptGuidelines(userId: string, version: number): Promise<AccountRecord | null>;
  // Adds an integer delta, then clamps. Does not change the misconduct count.
  applyWeightDelta(userId: string, delta: number): Promise<AccountRecord | null>;
  // The filing action. Confirming a report must not call this again.
  recordMisconductReport(userId: string, at: number, reverseGoodSession: boolean): Promise<FiledConsequence | null>;
  // Caps the reporter at 20 and opens the guidelines warning. Does not raise a lower weight.
  markAbusiveReporter(userId: string): Promise<AccountRecord | null>;
  // Undoes the filing change. A second dismiss must not call this again.
  reverseMisconductReport(userId: string, filed: FiledConsequence): Promise<AccountRecord | null>;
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
