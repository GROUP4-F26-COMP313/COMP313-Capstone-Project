// ========================================
// Chat Models
// ========================================

export type ConversationType = "direct" | "group";

export type ConversationRole = "admin" | "member";

export const RETENTION_OPTIONS = [
  { value: 3600, label: "1 hour" },
  { value: 86400, label: "24 hours" },
  { value: 604800, label: "7 days" },
  { value: 2592000, label: "30 days" },
] as const;

export interface ConversationRecord {
  id: string;
  type: ConversationType;
  name: string | null;
  avatar_url: string | null;
  created_by: string;
  retention_seconds: number;
  created_at: string;
  updated_at: string;
}

export interface ConversationMember {
  user_id: string;
  role: ConversationRole;
  joined_at: string;
}

export interface CurrentConversationMember
  extends ConversationMember {
  conversation_id: string;
  retention_seconds: number;
}

export interface ConversationDetails {
  conversation: ConversationRecord;
  current_member: CurrentConversationMember;
  members: ConversationMember[];
}

export interface MessageRecord {
  id: string;
  conversation_id: string;
  sender_id: string;
  content: string;
  created_at: string;
  expires_at: string;
}

export interface ConversationList {
  conversations: ConversationRecord[];
  current_user_id: string;
}

interface MutationResult {
  success: boolean;
}

// ========================================
// API Error Handling
// ========================================

export class ChatApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
  ) {
    super(message);
    this.name = "ChatApiError";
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

    throw new ChatApiError(
      response.status,
      body?.message ?? "Chat is temporarily unavailable.",
      body?.error_code,
    );
  }

  return response.json() as Promise<T>;
}

function conversationPath(conversationId: string) {
  return `/chat/conversations/${encodeURIComponent(
    conversationId,
  )}`;
}

// ========================================
// Conversations
// ========================================

export function fetchConversations(
  signal?: AbortSignal,
) {
  return request<ConversationList>(
    "/chat/conversations",
    { signal },
  );
}

export function fetchConversationDetails(
  conversationId: string,
  signal?: AbortSignal,
) {
  return request<ConversationDetails>(
    conversationPath(conversationId),
    { signal },
  );
}

export function openDirectConversation(
  friendId: string,
) {
  return request<ConversationRecord>("/chat/direct", {
    method: "POST",
    body: JSON.stringify({
      friend_id: friendId,
    }),
  });
}

export function createGroupConversation(
  name: string,
  friendIds: string[],
) {
  return request<ConversationRecord>("/chat/groups", {
    method: "POST",
    body: JSON.stringify({
      name,
      friend_ids: friendIds,
    }),
  });
}

// ========================================
// Messaging
// ========================================

export async function fetchMessages(
  conversationId: string,
  signal?: AbortSignal,
) {
  const result = await request<{
    messages: MessageRecord[];
  }>(
    `${conversationPath(conversationId)}/messages`,
    { signal },
  );

  return result.messages;
}

export function sendMessage(
  conversationId: string,
  content: string,
) {
  return request<MessageRecord>(
    `${conversationPath(conversationId)}/messages`,
    {
      method: "POST",
      body: JSON.stringify({ content }),
    },
  );
}

// ========================================
// Group Administration
// ========================================

export function addGroupMember(
  conversationId: string,
  friendId: string,
) {
  return request<MutationResult>(
    `${conversationPath(conversationId)}/members`,
    {
      method: "POST",
      body: JSON.stringify({
        friend_id: friendId,
      }),
    },
  );
}

export function removeGroupMember(
  conversationId: string,
  memberId: string,
) {
  return request<MutationResult>(
    `${conversationPath(conversationId)}/members/${encodeURIComponent(memberId)}`,
    {
      method: "DELETE",
    },
  );
}

// Leave a group yourself (22.9). Any member can.
export function leaveGroup(conversationId: string) {
  return request<MutationResult>(
    `${conversationPath(conversationId)}/leave`,
    {
      method: "POST",
    },
  );
}

export function promoteGroupMember(
  conversationId: string,
  memberId: string,
) {
  return request<MutationResult>(
    `${conversationPath(conversationId)}/members/${encodeURIComponent(memberId)}/promote`,
    {
      method: "PATCH",
    },
  );
}

// ========================================
// Group Customization
// ========================================

export function updateGroupName(
  conversationId: string,
  name: string,
) {
  return request<MutationResult>(
    `${conversationPath(conversationId)}/name`,
    {
      method: "PATCH",
      body: JSON.stringify({ name }),
    },
  );
}

export function updateGroupPicture(
  conversationId: string,
  avatarUrl: string,
) {
  return request<MutationResult>(
    `${conversationPath(conversationId)}/picture`,
    {
      method: "PATCH",
      body: JSON.stringify({
        avatar_url: avatarUrl,
      }),
    },
  );
}

// ========================================
// Ephemeral Messaging
// ========================================

export function updateRetention(
  conversationId: string,
  retentionSeconds: number,
) {
  return request<MutationResult>(
    `${conversationPath(conversationId)}/retention`,
    {
      method: "PATCH",
      body: JSON.stringify({
        retention_seconds: retentionSeconds,
      }),
    },
  );
}

export function isMessageExpired(
  message: MessageRecord,
  now = Date.now(),
): boolean {
  return Date.parse(message.expires_at) <= now;
}