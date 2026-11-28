export type FiledOutcome = "weight" | "warning" | "ban";

export interface MisconductState {
  weight: number;
  misconduct_count: number;
  warning_gate_open: boolean;
  banned_until: string | null;
  guidelines_version_accepted: number | null;
  guidelines_accepted_at: string | null;
}

export interface FiledConsequence {
  weight: number;
  misconduct_count: number;
  outcome: FiledOutcome;
  banned_until: string | null;
  warning_gate_open: boolean;
  weight_delta: number;
  prior_weight: number;
  prior_misconduct_count: number;
  prior_warning_gate_open: boolean;
  prior_banned_until: string | null;
  prior_guidelines_version_accepted: number | null;
  prior_guidelines_accepted_at: string | null;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function clampWeight(weight: number) {
  return Math.min(100, Math.max(0, weight));
}

// Filing applies the weight change and the misconduct count once.
// A warning or a 24-hour ban, when the thresholds are met, resets the count.
export function applyFiledReport(state: MisconductState, at: number, reverseGoodSession: boolean): { state: MisconductState; consequence: FiledConsequence } {
  const delta = reverseGoodSession ? -4 : 0;
  const weight = clampWeight(state.weight + delta);
  let count = state.misconduct_count + 1;
  let warning = state.warning_gate_open;
  let bannedUntil = state.banned_until;
  let guidelinesVersion = state.guidelines_version_accepted;
  let guidelinesAt = state.guidelines_accepted_at;
  let outcome: FiledOutcome = "weight";
  if (weight <= 5 || count >= 3) {
    outcome = "ban";
    count = 0;
    warning = false;
    bannedUntil = new Date(at + DAY_MS).toISOString();
  } else if (weight <= 20 || count >= 2) {
    outcome = "warning";
    count = 0;
    warning = true;
    guidelinesVersion = null;
    guidelinesAt = null;
  }
  return {
    state: {
      weight,
      misconduct_count: count,
      warning_gate_open: warning,
      banned_until: bannedUntil,
      guidelines_version_accepted: guidelinesVersion,
      guidelines_accepted_at: guidelinesAt,
    },
    consequence: {
      weight,
      misconduct_count: count,
      outcome,
      banned_until: outcome === "ban" ? bannedUntil : null,
      warning_gate_open: warning,
      weight_delta: delta,
      prior_weight: state.weight,
      prior_misconduct_count: state.misconduct_count,
      prior_warning_gate_open: state.warning_gate_open,
      prior_banned_until: state.banned_until,
      prior_guidelines_version_accepted: state.guidelines_version_accepted,
      prior_guidelines_accepted_at: state.guidelines_accepted_at,
    },
  };
}

// Dismiss undoes the filing change. A later weight change stays in place.
export function reverseFiledReport(current: MisconductState, filed: FiledConsequence): MisconductState {
  const weight = clampWeight(current.weight - (filed.weight - filed.prior_weight));
  const misconductCount = Math.max(0, current.misconduct_count - (filed.misconduct_count - filed.prior_misconduct_count));
  let warning = current.warning_gate_open;
  let bannedUntil = current.banned_until;
  let guidelinesVersion = current.guidelines_version_accepted;
  let guidelinesAt = current.guidelines_accepted_at;
  if (
    filed.outcome === "warning"
    && current.warning_gate_open
    && current.guidelines_version_accepted === null
    && current.guidelines_accepted_at === null
  ) {
    warning = filed.prior_warning_gate_open;
    guidelinesVersion = filed.prior_guidelines_version_accepted;
    guidelinesAt = filed.prior_guidelines_accepted_at;
  }
  if (filed.outcome === "ban" && current.banned_until === filed.banned_until) {
    bannedUntil = filed.prior_banned_until;
    if (current.warning_gate_open === filed.warning_gate_open) {
      warning = filed.prior_warning_gate_open;
    }
  }
  return {
    weight,
    misconduct_count: misconductCount,
    warning_gate_open: warning,
    banned_until: bannedUntil,
    guidelines_version_accepted: guidelinesVersion,
    guidelines_accepted_at: guidelinesAt,
  };
}

// A ceiling. A reporter already under 20 stays there.
export function applyAbusiveReporter(state: MisconductState): MisconductState {
  return {
    ...state,
    weight: Math.min(state.weight, 20),
    warning_gate_open: true,
    guidelines_version_accepted: null,
    guidelines_accepted_at: null,
  };
}
