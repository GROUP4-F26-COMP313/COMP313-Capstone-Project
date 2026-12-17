import type { Socket } from "socket.io-client";

// Group calls (FR-019, stories #257, #258, #260). These types mirror
// apps/server/src/services/groupInvite.service.ts. Routes are in
// docs/group-call-handoff.md. No media is sent here: this is invites,
// membership and each person's own mute and camera state.

export const MAX_GROUP_PARTICIPANTS = 5;
export const MAX_GROUP_INVITEES = 4;
export const GROUP_INVITE_WINDOW_SECONDS = 30;

export type GroupCallState = "inviting" | "ready" | "ended";
export type GroupEndReason = "too_few_participants" | "no_response";
export type GroupInviteOutcome = "accepted" | "no_response";

export interface GroupMediaState {
  muted: boolean;
  camera_off: boolean;
}

export interface GroupParticipant extends GroupMediaState {
  user_id: string;
}

export interface GroupSnapshot {
  group_id: string;
  state: GroupCallState;
  inviter_id: string;
  participants: GroupParticipant[];
  max_participants: number;
  ended_reason: GroupEndReason | null;
}

export interface GroupInviteSent {
  group_id: string;
  expires_at: string;
  invites: { invite_id: string; user_id: string }[];
}

export interface GroupInviteReceived {
  group_id: string;
  invite_id: string;
  expires_at: string;
  from: { display_name: string; username: string | null };
}

export interface GroupInviteResult {
  group_id: string;
  invite_id: string;
  user_id: string;
  outcome: GroupInviteOutcome;
}

// What one browser sends another to set up their direct connection. The
// server relays it only between participants of a ready group.
export type GroupSignalPayload =
  | { type: "offer" | "answer"; sdp: string }
  | {
      type: "candidate";
      candidate: {
        candidate: string;
        sdpMid: string | null;
        sdpMLineIndex: number | null;
        usernameFragment: string | null;
      };
    };

// Sent as "group.signal" with { group_id, to_user_id, payload }. Received as
// "group.signal" with { group_id, from_user_id, payload }.
export interface GroupSignalIn {
  group_id: string;
  from_user_id: string;
  payload: GroupSignalPayload;
}

// Socket.IO events, all delivered to the signed-in user's own sockets.
export interface GroupSocketEvents {
  "group.invite.received": GroupInviteReceived;
  "group.invite.closed": { invite_id: string };
  "group.invite.result": GroupInviteResult;
  "group.ready": GroupSnapshot;
  "group.joined": { group_id: string; user_id: string };
  "group.left": { group_id: string; user_id: string };
  "group.media": { group_id: string; user_id: string } & GroupMediaState;
  "group.ended": { group_id: string; reason: GroupEndReason };
  "group.signal": GroupSignalIn;
}

export class GroupCallApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
    this.name = "GroupCallApiError";
  }
}

async function request<T>(path: string, method: string, body?: unknown): Promise<T> {
  const response = await fetch(`/api${path}`, {
    method,
    credentials: "include",
    cache: "no-store",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    throw new GroupCallApiError(
      response.status,
      payload?.error_code ?? "",
      payload?.message ?? "Group calls are temporarily unavailable.",
    );
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return response.json() as Promise<T>;
}

// 1 to 4 friends. 422 for a bad list, 403 for someone who is not a friend.
export function sendGroupInvites(userIds: string[]) {
  return request<GroupInviteSent>("/group-calls", "POST", { user_ids: userIds });
}

export function acceptGroupInvite(inviteId: string) {
  return request<GroupSnapshot>(
    `/group-calls/invites/${encodeURIComponent(inviteId)}/accept`,
    "POST",
  );
}

export function declineGroupInvite(inviteId: string) {
  return request<void>(
    `/group-calls/invites/${encodeURIComponent(inviteId)}/decline`,
    "POST",
  );
}

export function getGroupCall(groupId: string) {
  return request<GroupSnapshot>(`/group-calls/${encodeURIComponent(groupId)}`, "GET");
}

export function leaveGroupCall(groupId: string) {
  return request<GroupSnapshot>(`/group-calls/${encodeURIComponent(groupId)}/leave`, "POST");
}

// Only the signed-in person's own state. Leave a field out to keep it.
export function setGroupMedia(groupId: string, change: Partial<GroupMediaState>) {
  return request<GroupSnapshot>(
    `/group-calls/${encodeURIComponent(groupId)}/media`,
    "PUT",
    change,
  );
}

export type GroupSocketHandlers = {
  [K in keyof GroupSocketEvents]?: (payload: GroupSocketEvents[K]) => void;
};

// Listens for group events on a socket and returns a function that stops.
export function listenToGroupCall(socket: Socket, handlers: GroupSocketHandlers): () => void {
  const entries = Object.entries(handlers) as [string, (payload: unknown) => void][];
  for (const [name, handler] of entries) socket.on(name, handler);
  return () => {
    for (const [name, handler] of entries) socket.off(name, handler);
  };
}
