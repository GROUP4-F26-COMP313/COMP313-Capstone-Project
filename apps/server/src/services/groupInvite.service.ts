import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import { ApplicationError } from "../errors";
import type { AccountRecord } from "../types";
import { CURRENT_GUIDELINES_VERSION } from "../utils/guidelines";
import { INVITE_WINDOW_MS } from "./invite.service";

// FR-019 (issue #207, story #257): invite 1 to 4 accepted friends, at most
// 5 people with the inviter, 30 seconds to accept. Same window as FR-016.
export const GROUP_INVITE_WINDOW_MS = INVITE_WINDOW_MS;
export const MAX_GROUP_PARTICIPANTS = 5;
export const MIN_GROUP_INVITEES = 1;
export const MAX_GROUP_INVITEES = MAX_GROUP_PARTICIPANTS - 1;
// Story #258: the call continues until fewer than this many people remain.
export const MIN_GROUP_PARTICIPANTS_TO_CONTINUE = 2;

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// "inviting": only the inviter is in. "ready": the inviter and at least one
// friend accepted, so the call can start. "ended": fewer than two remain, or
// nobody accepted.
export type GroupCallState = "inviting" | "ready" | "ended";
export type GroupEndReason = "too_few_participants" | "no_response";
// What the sender learns about one invitee. Ignored, late, declined and
// blocked all end as "no_response" (FR-016, FR-017).
export type GroupInviteOutcome = "accepted" | "no_response";

// Story #260: each person has their own state.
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

export interface GroupInviteReceived {
  group_id: string;
  invite_id: string;
  expires_at: string;
  from: { display_name: string; username: string | null };
}

export interface GroupInviteSent {
  group_id: string;
  expires_at: string;
  invites: { invite_id: string; user_id: string }[];
}

export interface GroupInviteResult {
  group_id: string;
  invite_id: string;
  user_id: string;
  outcome: GroupInviteOutcome;
}

// Every event is sent to one user id, so the socket layer can use user rooms.
//   received (receiverId, GroupInviteReceived)   prompt for an invitee
//   closed   (receiverId, { invite_id })         prompt closed
//   result   (senderId, GroupInviteResult)       one per invitee
//   ready    (userId, GroupSnapshot)             to each person, first time only
//   joined   (userId, { group_id, user_id })     a late acceptance
//   left     (userId, { group_id, user_id })     someone left
//   media    (userId, { group_id, user_id } & GroupMediaState)
//   ended    (userId, { group_id, reason })
export interface GroupInviteEvents {
  received: [string, GroupInviteReceived];
  closed: [string, { invite_id: string }];
  result: [string, GroupInviteResult];
  ready: [string, GroupSnapshot];
  joined: [string, { group_id: string; user_id: string }];
  left: [string, { group_id: string; user_id: string }];
  media: [string, { group_id: string; user_id: string } & GroupMediaState];
  ended: [string, { group_id: string; reason: GroupEndReason }];
}

interface Invite {
  id: string;
  groupId: string;
  receiverId: string;
  expiresAt: number;
  // A blocked or busy invitee never sees the prompt, and the sender still
  // waits the full 30 seconds.
  delivered: boolean;
  declined: boolean;
  timer: NodeJS.Timeout;
}

interface Group {
  id: string;
  inviterId: string;
  state: GroupCallState;
  participants: Map<string, GroupMediaState>;
  invites: Map<string, Invite>;
}

export interface GroupInviteDependencies {
  // The real one is friendshipService.areFriends. It also answers false for a
  // blocked pair, so isBlocked is checked first (see send).
  areFriends: (userId: string, otherUserId: string) => Promise<boolean>;
  isBlocked: (first: string, second: string) => boolean;
  // Tests mock Date, and the timers, with t.mock.timers.
  now?: () => number;
}

// For group invites responsible for FR-019 using in-memory state via the same
// pattern as createInviteService to do invite, accept, leave and media rules.
export function createGroupInviteService({ areFriends, isBlocked, now = Date.now }: GroupInviteDependencies) {
  const events = new EventEmitter();
  const groups = new Map<string, Group>();

  function emit<K extends keyof GroupInviteEvents>(name: K, ...args: GroupInviteEvents[K]) {
    events.emit(name, ...args);
  }

  function groupOf(userId: string): Group | null {
    for (const group of groups.values()) if (group.participants.has(userId)) return group;
    return null;
  }

  function hasPrompt(userId: string): boolean {
    for (const group of groups.values()) {
      for (const invite of group.invites.values()) {
        if (invite.receiverId === userId && invite.delivered && !invite.declined) return true;
      }
    }
    return false;
  }

  function snapshot(group: Group, reason: GroupEndReason | null = null): GroupSnapshot {
    return {
      group_id: group.id,
      state: group.state,
      inviter_id: group.inviterId,
      participants: [...group.participants].map(([user_id, media]) => ({ user_id, ...media })),
      max_participants: MAX_GROUP_PARTICIPANTS,
      ended_reason: group.state === "ended" ? reason : null,
    };
  }

  function others(group: Group, userId: string): string[] {
    return [...group.participants.keys()].filter((id) => id !== userId);
  }

  function endGroup(group: Group, reason: GroupEndReason): GroupSnapshot {
    group.state = "ended";
    // Anyone still being asked is told the prompt is gone.
    for (const invite of group.invites.values()) {
      clearTimeout(invite.timer);
      if (invite.delivered && !invite.declined) emit("closed", invite.receiverId, { invite_id: invite.id });
    }
    group.invites.clear();
    groups.delete(group.id);
    const ended = snapshot(group, reason);
    for (const userId of group.participants.keys()) emit("ended", userId, { group_id: group.id, reason });
    return ended;
  }

  // The 30 seconds ran out for one invitee.
  function expire(group: Group, invite: Invite) {
    if (!group.invites.delete(invite.id)) return;
    clearTimeout(invite.timer);
    emit("result", group.inviterId, {
      group_id: group.id,
      invite_id: invite.id,
      user_id: invite.receiverId,
      outcome: "no_response",
    });
    if (invite.delivered && !invite.declined) emit("closed", invite.receiverId, { invite_id: invite.id });
    // Nobody accepted and nobody is left to ask: no call.
    if (group.state === "inviting" && group.invites.size === 0) endGroup(group, "no_response");
  }

  function participantGroup(userId: string, groupId: unknown): Group {
    const group = typeof groupId === "string" ? groups.get(groupId.toLowerCase()) : undefined;
    if (!group || !group.participants.has(userId)) {
      throw new ApplicationError("NOT_FOUND", "This group call is no longer available.");
    }
    return group;
  }

  return {
    events,

    // The inviter sends one invite to each friend in body.user_ids. The reply
    // has the same shape whoever is blocked.
    async send(sender: AccountRecord, body: unknown): Promise<GroupInviteSent> {
      const senderId = sender.user.id.toLowerCase();
      const raw = (body && typeof body === "object" && !Array.isArray(body)
        ? (body as Record<string, unknown>).user_ids
        : undefined);
      if (!Array.isArray(raw) || raw.some((id) => typeof id !== "string" || !UUID.test(id))) {
        throw new ApplicationError("VALIDATION_ERROR", "A user_ids list of valid ids is required.");
      }
      const invitees = raw.map((id) => (id as string).toLowerCase());
      if (new Set(invitees).size !== invitees.length || invitees.includes(senderId)) {
        throw new ApplicationError("VALIDATION_ERROR", "Invite each friend once, and not yourself.");
      }
      if (invitees.length < MIN_GROUP_INVITEES) {
        throw new ApplicationError("VALIDATION_ERROR", "Invite at least one friend.");
      }
      if (invitees.length > MAX_GROUP_INVITEES) {
        throw new ApplicationError(
          "VALIDATION_ERROR",
          `A group call has at most ${MAX_GROUP_PARTICIPANTS} people, including you.`,
        );
      }
      if (
        sender.profile.guidelines_version_accepted !== CURRENT_GUIDELINES_VERSION ||
        sender.profile.warning_gate_open
      ) {
        throw new ApplicationError("GUIDELINES_REQUIRED", "Accept the current community guidelines first.");
      }
      if (sender.profile.banned_until && Date.parse(sender.profile.banned_until) > now()) {
        throw new ApplicationError("BANNED", "You cannot call anyone while your account is suspended.");
      }
      if (groupOf(senderId)) {
        throw new ApplicationError("BUSY", "Leave your current group call first.");
      }
      // A blocked friend is skipped here: areFriends is false for a blocked
      // pair, and refusing would tell the sender about the block.
      for (const id of invitees) {
        if (!isBlocked(senderId, id) && !(await areFriends(senderId, id))) {
          throw new ApplicationError("UNAVAILABLE", "You can only start a group call with your friends.");
        }
      }

      const group: Group = {
        id: randomUUID(),
        inviterId: senderId,
        state: "inviting",
        participants: new Map([[senderId, { muted: false, camera_off: false }]]),
        invites: new Map(),
      };
      groups.set(group.id, group);

      const expiresAt = now() + GROUP_INVITE_WINDOW_MS;
      const sent: GroupInviteSent = { group_id: group.id, expires_at: new Date(expiresAt).toISOString(), invites: [] };
      for (const receiverId of invitees) {
        const delivered = !isBlocked(senderId, receiverId) && !groupOf(receiverId) && !hasPrompt(receiverId);
        const invite: Invite = {
          id: randomUUID(),
          groupId: group.id,
          receiverId,
          expiresAt,
          delivered,
          declined: false,
          timer: setTimeout(() => expire(group, invite), GROUP_INVITE_WINDOW_MS),
        };
        invite.timer.unref?.();
        group.invites.set(invite.id, invite);
        sent.invites.push({ invite_id: invite.id, user_id: receiverId });
        if (delivered) {
          emit("received", receiverId, {
            group_id: group.id,
            invite_id: invite.id,
            expires_at: sent.expires_at,
            from: {
              display_name: sender.user.display_name || sender.user.username || "Language partner",
              username: sender.user.username,
            },
          });
        }
      }
      return sent;
    },

    // The group is ready once the inviter and one friend are in. Friends who
    // accept later, inside their own 30 seconds, still join.
    accept(receiverId: string, inviteId: string): GroupSnapshot {
      receiverId = receiverId.toLowerCase();
      const id = String(inviteId).toLowerCase();
      for (const group of groups.values()) {
        const invite = group.invites.get(id);
        if (!invite) continue;
        if (invite.receiverId !== receiverId || !invite.delivered || invite.declined) break;
        // A late answer is no response, even if the timer has not run yet.
        if (now() >= invite.expiresAt) {
          expire(group, invite);
          break;
        }
        if (isBlocked(group.inviterId, receiverId) || groupOf(receiverId)) {
          expire(group, invite);
          break;
        }
        group.invites.delete(invite.id);
        clearTimeout(invite.timer);
        group.participants.set(receiverId, { muted: false, camera_off: false });
        emit("result", group.inviterId, {
          group_id: group.id,
          invite_id: invite.id,
          user_id: receiverId,
          outcome: "accepted",
        });
        emit("closed", receiverId, { invite_id: invite.id });
        if (group.state === "inviting") {
          group.state = "ready";
          for (const userId of group.participants.keys()) emit("ready", userId, snapshot(group));
        } else {
          for (const userId of others(group, receiverId)) emit("joined", userId, { group_id: group.id, user_id: receiverId });
        }
        return snapshot(group);
      }
      throw new ApplicationError("NOT_FOUND", "This group call is no longer available.");
    },

    // Closes the prompt now. The sender still sees "no response" when the
    // window ends, so a decline looks like silence.
    decline(receiverId: string, inviteId: string): void {
      receiverId = receiverId.toLowerCase();
      const id = String(inviteId).toLowerCase();
      for (const group of groups.values()) {
        const invite = group.invites.get(id);
        if (!invite || invite.receiverId !== receiverId || !invite.delivered || invite.declined) continue;
        invite.declined = true;
        emit("closed", receiverId, { invite_id: invite.id });
        return;
      }
      throw new ApplicationError("NOT_FOUND", "This group call is no longer available.");
    },

    // Story #258. The others continue; with fewer than two left, it ends.
    leave(userId: string, groupId: string): GroupSnapshot {
      userId = userId.toLowerCase();
      const group = participantGroup(userId, groupId);
      group.participants.delete(userId);
      for (const other of group.participants.keys()) emit("left", other, { group_id: group.id, user_id: userId });
      if (group.participants.size < MIN_GROUP_PARTICIPANTS_TO_CONTINUE) {
        return endGroup(group, "too_few_participants");
      }
      return snapshot(group);
    },

    // Story #260. Only the person's own state changes, and the others hear it.
    setMedia(userId: string, groupId: string, change: Partial<GroupMediaState>): GroupSnapshot {
      userId = userId.toLowerCase();
      const group = participantGroup(userId, groupId);
      const input = (change ?? {}) as Record<string, unknown>;
      const muted = input.muted ?? group.participants.get(userId)!.muted;
      const cameraOff = input.camera_off ?? group.participants.get(userId)!.camera_off;
      if (typeof muted !== "boolean" || typeof cameraOff !== "boolean") {
        throw new ApplicationError("VALIDATION_ERROR", "muted and camera_off must be true or false.");
      }
      const media = { muted, camera_off: cameraOff };
      group.participants.set(userId, media);
      for (const other of others(group, userId)) emit("media", other, { group_id: group.id, user_id: userId, ...media });
      return snapshot(group);
    },

    // What one participant may read about their own group call.
    get(userId: string, groupId: string): GroupSnapshot {
      userId = userId.toLowerCase();
      return snapshot(participantGroup(userId, groupId));
    },

    close() {
      for (const group of groups.values()) for (const invite of group.invites.values()) clearTimeout(invite.timer);
      groups.clear();
    },
  };
}

export type GroupInviteService = ReturnType<typeof createGroupInviteService>;
