import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import { ApplicationError } from "../errors";
import type { CallSessionRepository } from "../repositories/callSession.repository";
import type { MatchParticipant } from "../repositories/match.repository";
import type { AccountRecord, AccountRepository } from "../types";
import { CURRENT_GUIDELINES_VERSION } from "../utils/guidelines";
import { partnerProfile, type QueueService } from "./queue.service";

// FR-016: the receiver has 30 seconds to answer, and the sender waits
// 5 minutes before inviting the same person again.
export const INVITE_WINDOW_MS = 30_000;
export const INVITE_COOLDOWN_MS = 5 * 60_000;

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

interface Invite {
  id: string;
  senderId: string;
  receiverId: string;
  senderConnection: string;
  expiresAt: string;
  // Only a deliverable invite reaches the receiver. A blocked, offline or busy
  // receiver never sees it, and the sender still waits the full 30 seconds.
  delivered: boolean;
  declined: boolean;
  timer: NodeJS.Timeout;
}

// What the sender learns. Ignored, declined, offline, busy and blocked all
// end the same way, at the end of the window (FR-016, FR-017).
export type InviteOutcome = "accepted" | "no_response";

export function createInviteService(
  calls: Pick<CallSessionRepository, "find" | "haveSharedConnectedCall">,
  accounts: Pick<AccountRepository, "getByUserId">,
  queue: Pick<QueueService, "ownsConnection" | "isOnline" | "isBusy" | "inCall" | "startDirect">,
  isBlocked: (first: string, second: string) => boolean,
) {
  const events = new EventEmitter();
  const invites = new Map<string, Invite>();
  // `${senderId}:${receiverId}` -> when the last invite was sent.
  const lastSent = new Map<string, number>();

  function outgoing(senderId: string) {
    for (const invite of invites.values()) if (invite.senderId === senderId) return invite;
    return null;
  }

  function incoming(receiverId: string) {
    for (const invite of invites.values()) {
      if (invite.receiverId === receiverId && invite.delivered && !invite.declined) return invite;
    }
    return null;
  }

  // Ends an invite and tells both sides. The sender hears the outcome; the
  // receiver's prompt, if they saw one, is closed.
  function finish(invite: Invite, outcome: InviteOutcome) {
    if (!invites.delete(invite.id)) return;
    clearTimeout(invite.timer);
    events.emit("result", invite.senderConnection, { invite_id: invite.id, outcome });
    if (invite.delivered && !invite.declined) {
      events.emit("closed", invite.receiverId, { invite_id: invite.id });
    }
  }

  // The one other person in a connected call the sender took part in.
  async function partnerInCall(senderId: string, sessionId: string): Promise<string> {
    const session = await calls.find(sessionId);
    const inCall = session?.participants.some((row) => row.user_id.toLowerCase() === senderId);
    const others = session?.participants.filter((row) => row.user_id.toLowerCase() !== senderId) ?? [];
    if (!session || !inCall || !session.connected || others.length !== 1) {
      throw new ApplicationError("UNAVAILABLE", "You can only call someone you have talked with.");
    }
    return others[0].user_id.toLowerCase();
  }

  // Picks the language the call is about: what the sender is learning and the
  // receiver speaks, then the other way round.
  function sharedLanguage(sender: AccountRecord, receiver: AccountRecord): string {
    const forSender = sender.profile.targets.find((tag) => tag === receiver.profile.native_language);
    if (forSender) return forSender;
    const forReceiver = receiver.profile.targets.find((tag) => tag === sender.profile.native_language);
    return forReceiver ?? sender.profile.targets[0] ?? "";
  }

  function participant(account: AccountRecord, connectionId: string, language: string): MatchParticipant {
    return {
      id: randomUUID(),
      user_id: account.user.id,
      connection_id: connectionId,
      target_languages: language ? [language] : [],
      target_language: language,
      joined_at: new Date().toISOString(),
      weight: account.profile.weight,
      profile: partnerProfile(account),
    };
  }

  return {
    events,

    // Sends a re-request (FR-016). The reply is the same whether or not the
    // invite can reach the receiver.
    async send(sender: AccountRecord, body: unknown): Promise<{ invite_id: string; expires_at: string }> {
      const senderId = sender.user.id.toLowerCase();
      const { session_id: sessionId, connection_id: connectionId } =
        (body && typeof body === "object" && !Array.isArray(body) ? body : {}) as Record<string, unknown>;
      if (typeof sessionId !== "string" || !UUID.test(sessionId)) {
        throw new ApplicationError("VALIDATION_ERROR", "A valid session_id is required.");
      }
      if (!queue.ownsConnection(sender.user.id, connectionId)) {
        throw new ApplicationError("SOCKET_REQUIRED", "Open the dashboard to call someone.");
      }
      if (
        sender.profile.guidelines_version_accepted !== CURRENT_GUIDELINES_VERSION ||
        sender.profile.warning_gate_open
      ) {
        throw new ApplicationError("GUIDELINES_REQUIRED", "Accept the current community guidelines first.");
      }
      if (sender.profile.banned_until && Date.parse(sender.profile.banned_until) > Date.now()) {
        throw new ApplicationError("BANNED", "You cannot call anyone while your account is suspended.");
      }
      if (queue.isBusy(sender.user.id) || outgoing(senderId)) {
        throw new ApplicationError("BUSY", "Leave the queue or your current call first.");
      }

      const receiverId = await partnerInCall(senderId, sessionId.toLowerCase());
      if (!(await calls.haveSharedConnectedCall(senderId, receiverId))) {
        throw new ApplicationError("UNAVAILABLE", "You can only call someone you have talked with.");
      }

      // 19.4, a deviation from FR-016: a partner who is in a call right now is
      // reported at once, before the cooldown starts. Never when either side
      // has blocked the other, so a block still looks like no response.
      // See docs/proposal-deviations.md (2026-11-29).
      if (!isBlocked(senderId, receiverId) && queue.inCall(receiverId)) {
        const receiver = await accounts.getByUserId(receiverId);
        const name = receiver?.user.display_name?.trim() || receiver?.user.username || "This person";
        throw new ApplicationError("IN_CALL", `${name} is on a call right now. Try again later.`);
      }

      const pairKey = `${senderId}:${receiverId}`;
      const previous = lastSent.get(pairKey);
      if (previous !== undefined && Date.now() - previous < INVITE_COOLDOWN_MS) {
        throw new ApplicationError("COOLDOWN", "Wait a few minutes before calling this person again.");
      }
      lastSent.set(pairKey, Date.now());

      const receiver = await accounts.getByUserId(receiverId);
      const delivered = Boolean(receiver) &&
        !isBlocked(senderId, receiverId) &&
        queue.isOnline(receiverId) &&
        !queue.isBusy(receiverId) &&
        !incoming(receiverId) &&
        !outgoing(receiverId);

      const id = randomUUID();
      const expiresAt = new Date(Date.now() + INVITE_WINDOW_MS).toISOString();
      const invite: Invite = {
        id,
        senderId,
        receiverId,
        senderConnection: connectionId as string,
        expiresAt,
        delivered,
        declined: false,
        timer: setTimeout(() => finish(invite, "no_response"), INVITE_WINDOW_MS),
      };
      invite.timer.unref?.();
      invites.set(id, invite);

      if (delivered) {
        events.emit("received", receiverId, {
          invite_id: id,
          expires_at: expiresAt,
          from: {
            display_name: sender.user.display_name || sender.user.username || "Language partner",
            username: sender.user.username,
          },
        });
      }
      return { invite_id: id, expires_at: expiresAt };
    },

    // The receiver accepts within the window, and the call starts without the
    // queue. Anything that changed since (a block, someone left or got busy)
    // ends the invite as no response.
    async accept(receiver: AccountRecord, inviteId: string, body: unknown): Promise<{ match_id: string }> {
      const receiverId = receiver.user.id.toLowerCase();
      const invite = invites.get(String(inviteId).toLowerCase());
      if (!invite || invite.receiverId !== receiverId || !invite.delivered || invite.declined) {
        throw new ApplicationError("NOT_FOUND", "This call is no longer available.");
      }
      const connectionId = (body && typeof body === "object" ? (body as Record<string, unknown>).connection_id : undefined);
      if (!queue.ownsConnection(receiver.user.id, connectionId)) {
        throw new ApplicationError("SOCKET_REQUIRED", "Open the dashboard to answer this call.");
      }

      const sender = await accounts.getByUserId(invite.senderId);
      const stillPossible = sender &&
        !isBlocked(invite.senderId, receiverId) &&
        queue.ownsConnection(sender.user.id, invite.senderConnection);
      const language = sender ? sharedLanguage(sender, receiver) : "";
      const match = stillPossible
        ? queue.startDirect(
            participant(sender, invite.senderConnection, language),
            participant(receiver, connectionId as string, language),
            "rerequest",
          )
        : null;
      if (!match) {
        finish(invite, "no_response");
        throw new ApplicationError("NOT_FOUND", "This call is no longer available.");
      }
      finish(invite, "accepted");
      return { match_id: match.id };
    },

    // The receiver says no. Their prompt closes now; the sender still sees
    // "no response" only when the window ends, so a decline looks like silence.
    decline(receiverId: string, inviteId: string): void {
      const invite = invites.get(String(inviteId).toLowerCase());
      if (!invite || invite.receiverId !== receiverId.toLowerCase() || !invite.delivered || invite.declined) {
        throw new ApplicationError("NOT_FOUND", "This call is no longer available.");
      }
      invite.declined = true;
      events.emit("closed", invite.receiverId, { invite_id: invite.id });
    },

    close() {
      for (const invite of invites.values()) clearTimeout(invite.timer);
      invites.clear();
      lastSent.clear();
    },
  };
}

export type InviteService = ReturnType<typeof createInviteService>;
