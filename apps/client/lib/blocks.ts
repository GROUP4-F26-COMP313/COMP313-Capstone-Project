import { offerLeaveGroups } from "@/lib/leaveGroupsOffer";

export interface BlockedUser {
  user_id: string;
  display_name: string;
  blocked_at: string;
}

export class BlockApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
    this.name = "BlockApiError";
  }
}

async function request<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const response = await fetch(`/api${path}`, {
    ...options,
    credentials: "include",
    cache: "no-store",
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  });

  if (!response.ok) {
    const body = await response.json().catch(() => null);

    throw new BlockApiError(
      response.status,
      body?.message ?? "Blocking is temporarily unavailable.",
    );
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return response.json() as Promise<T>;
}

// Only the people the signed-in user blocked.
export async function fetchBlocked(signal?: AbortSignal) {
  const body = await request<{ blocks: BlockedUser[] }>("/blocks", { signal });

  return body.blocks;
}

export function unblockUser(userId: string) {
  return request<void>(`/blocks/${encodeURIComponent(userId)}`, {
    method: "DELETE",
  });
}

// Call history has no partner ids, so it blocks by the call instead.
export type BlockTarget = { user_id: string } | { session_id: string };

// A successful block also offers to leave any group chats shared with that
// person (18.10).
export async function blockUser(target: BlockTarget) {
  const reply = await request<unknown>("/blocks", {
    method: "POST",
    body: JSON.stringify(target),
  });
  offerLeaveGroups(reply);
  return reply;
}
