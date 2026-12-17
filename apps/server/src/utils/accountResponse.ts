import type { AccountRecord, ProficientRow, UserRecord } from "../types";
import { CURRENT_GUIDELINES_VERSION } from "./guidelines";
import { displayedReputation } from "../services/reputation.service";

function publicUser(user: UserRecord) {
  return {
    id: user.id,
    email: user.email,
    username: user.username,
    google_subject: user.google_subject,
    display_name: user.display_name,
    created_at: user.created_at,
  };
}

export function sessionBody(record: AccountRecord) {
  return {
    user: publicUser(record.user),
    profile: {
      native_language: record.profile.native_language,
      introduction: record.profile.introduction,
      reputation: displayedReputation(record.profile.weight),
      consecutive_misconduct_reports: record.profile.consecutive_misconduct_reports,
      warning_gate_open: record.profile.warning_gate_open,
      banned_until: record.profile.banned_until,
      guidelines_version_accepted: record.profile.guidelines_version_accepted,
      proficient: record.profile.proficient.map(publicProficient),
      targets: record.profile.targets,
    },
  };
}

export function editableProfile(record: AccountRecord) {
  return {
    display_name: record.user.display_name,
    username: record.user.username,
    role: record.user.role,
    reputation: displayedReputation(record.profile.weight),
    warning_gate_open: record.profile.warning_gate_open,
    native_language: record.profile.native_language,
    introduction: record.profile.introduction,
    proficient: record.profile.proficient.map(ownerProficient),
    targets: record.profile.targets,
    guidelines_accepted:
      record.profile.guidelines_version_accepted === CURRENT_GUIDELINES_VERSION && !record.profile.warning_gate_open,
    guidelines_version: CURRENT_GUIDELINES_VERSION,
  };
}

function publicProficient(row: ProficientRow) {
  return {
    language: row.language,
    claimed_cefr: row.claimed_cefr,
    verified: row.verified,
  };
}

export function partnerCard(record: AccountRecord, feedbackTags: Array<{ tag: string; count: number; sentiment: "positive" | "negative" }> = []) {
  return {
    reputation: displayedReputation(record.profile.weight),
    feedback_tags: feedbackTags,
    display_name: record.user.display_name,
    native_language: record.profile.native_language,
    proficient: record.profile.proficient.map(publicProficient),
    targets: record.profile.targets,
  };
}

function ownerProficient(row: ProficientRow) {
  return {
    id: row.id,
    language: row.language,
    claimed_cefr: row.claimed_cefr,
    verified: row.verified,
  };
}
