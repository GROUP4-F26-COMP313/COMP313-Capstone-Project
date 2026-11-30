// Re-request invites (FR-016): call a previous partner again without the queue.

export interface IncomingInvite {
  invite_id: string;
  expires_at: string;
  from: { display_name: string; username: string | null };
}

export type InviteOutcome = "accepted" | "no_response";

export class InviteApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
    this.name = "InviteApiError";
  }
}

async function request<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(`/api${path}`, {
    method: "POST",
    credentials: "include",
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    throw new InviteApiError(
      response.status,
      payload?.message ?? "Calling is temporarily unavailable.",
    );
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return response.json() as Promise<T>;
}

// Call history has no partner ids, so the invite names the past call.
export function sendInvite(sessionId: string, connectionId: string) {
  return request<{ invite_id: string; expires_at: string }>("/invites", {
    session_id: sessionId,
    connection_id: connectionId,
  });
}

export function acceptInvite(inviteId: string, connectionId: string) {
  return request<{ match_id: string }>(
    `/invites/${encodeURIComponent(inviteId)}/accept`,
    { connection_id: connectionId },
  );
}

export function declineInvite(inviteId: string) {
  return request<void>(`/invites/${encodeURIComponent(inviteId)}/decline`, {});
}
