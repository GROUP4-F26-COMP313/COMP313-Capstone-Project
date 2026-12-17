import { EventEmitter } from "node:events";
import type { GroupInviteService } from "./groupInvite.service";

// What one browser sends another to set up their direct connection. Same
// checks and limits as the one-to-one relay in call.service.ts.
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

export interface GroupSignalOut {
  group_id: string;
  from_user_id: string;
  payload: GroupSignalPayload;
}

// For group call signalling responsible for FR-019 media setup using GroupInviteService membership via an event per target user to do the offer, answer and candidate relay.
// The server only forwards. It never reads the media. Anything from or to
// someone who is not in that ready group is refused and not forwarded.
export function createGroupSignalService(groups: Pick<GroupInviteService, "get">) {
  const events = new EventEmitter();

  function parse(payload: unknown): GroupSignalPayload {
    const data = payload as Record<string, unknown> | null | undefined;
    if (data && (data.type === "offer" || data.type === "answer") && typeof data.sdp === "string" && data.sdp.length < 65_536) {
      return { type: data.type, sdp: data.sdp };
    }
    const candidate = data?.candidate as Record<string, unknown> | undefined;
    if (
      data?.type === "candidate" && candidate && typeof candidate.candidate === "string" && candidate.candidate.length < 4096 &&
      (candidate.sdpMid == null || typeof candidate.sdpMid === "string") &&
      (candidate.sdpMLineIndex == null || (Number.isInteger(candidate.sdpMLineIndex) && Number(candidate.sdpMLineIndex) >= 0)) &&
      (candidate.usernameFragment == null || typeof candidate.usernameFragment === "string")
    ) {
      return {
        type: "candidate",
        candidate: {
          candidate: candidate.candidate,
          sdpMid: (candidate.sdpMid as string | null | undefined) ?? null,
          sdpMLineIndex: (candidate.sdpMLineIndex as number | null | undefined) ?? null,
          usernameFragment: (candidate.usernameFragment as string | null | undefined) ?? null,
        },
      };
    }
    throw new Error("Invalid connection setup message.");
  }

  return {
    events,

    // Throws when the message is refused, so the socket can answer ok: false.
    signal(fromUserId: string, data: { group_id?: unknown; to_user_id?: unknown; payload?: unknown }) {
      fromUserId = fromUserId.toLowerCase();
      const groupId = data?.group_id;
      const toUserId = typeof data?.to_user_id === "string" ? data.to_user_id.toLowerCase() : "";
      if (typeof groupId !== "string" || !toUserId || toUserId === fromUserId) {
        throw new Error("This group call belongs to another group.");
      }
      let members: string[];
      try {
        const group = groups.get(fromUserId, groupId);
        if (group.state !== "ready") throw new Error("not ready");
        members = group.participants.map((row) => row.user_id);
      } catch {
        throw new Error("This group call belongs to another group.");
      }
      if (!members.includes(toUserId)) throw new Error("This group call belongs to another group.");
      const payload = parse(data.payload);
      const out: GroupSignalOut = { group_id: groupId.toLowerCase(), from_user_id: fromUserId, payload };
      events.emit("signal", toUserId, out);
    },
  };
}

export type GroupSignalService = ReturnType<typeof createGroupSignalService>;
