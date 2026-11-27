export interface FriendshipRecord {
  id: string;
  requester_id: string;
  addressee_id: string;
  status: "pending" | "accepted";
  created_at: string;
  accepted_at: string | null;

  partner?: {
    id: string;
    display_name: string;
    username: string | null;
  };
}

export class FriendshipApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
    this.name = "FriendshipApiError";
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

    throw new FriendshipApiError(
      response.status,
      body?.message ?? "Friendship service is unavailable.",
    );
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return response.json() as Promise<T>;
}

export function sendFriendRequest(userId: string) {
  return request<FriendshipRecord>("/friend-requests", {
    method: "POST",
    body: JSON.stringify({ user_id: userId }),
  });
}

export async function fetchIncomingRequests(
  signal?: AbortSignal,
) {
  const body = await request<{
    requests: FriendshipRecord[];
  }>("/friend-requests", { signal });

  return body.requests;
}

export function acceptFriendRequest(id: string) {
  return request<FriendshipRecord>(
    `/friend-requests/${encodeURIComponent(id)}/accept`,
    { method: "POST" },
  );
}

export function declineFriendRequest(id: string) {
  return request<void>(
    `/friend-requests/${encodeURIComponent(id)}/decline`,
    { method: "POST" },
  );
}

export function fetchFriends(signal?: AbortSignal) {
  return request<{
    friends: FriendshipRecord[];
    current_user_id: string;
  }>("/friends", { signal });
}

export function unfriend(userId: string) {
  return request<void>(
    `/friends/${encodeURIComponent(userId)}`,
    { method: "DELETE" },
  );
}
