// The post-call screen opens only for a call that has ended and names the
// other participant. Leaving the screen does not use this value.

export interface FeedbackPartner {
  id?: string;
  display_name: string;
  native_language: string | null;
  proficient: string[];
  targets: string[];
}

export interface EndedCall {
  id: string;
  kind: string;
  started_at: string;
  ended_at: string | null;
  duration_seconds: number;
  connected: boolean;
  path: string | null;
  partner: FeedbackPartner | null;
}

export function feedbackForEndedCall(call: EndedCall | null | undefined): call is EndedCall & { ended_at: string; partner: FeedbackPartner } {
  return Boolean(
    call &&
    typeof call.id === "string" &&
    call.id.length > 0 &&
    typeof call.ended_at === "string" &&
    call.ended_at.length > 0 &&
    call.partner &&
    typeof call.partner.display_name === "string" &&
    call.partner.display_name.length > 0,
  );
}
