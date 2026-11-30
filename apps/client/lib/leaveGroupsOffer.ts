// After a block, the blocker is asked whether to leave the group chats they
// share with that person (18.10). Blocks happen in several places (partner
// card, report panel, feedback screen), and some of them close right away when
// a call ends, so the offer travels as a window event to one prompt mounted in
// the root layout.

export interface SharedGroup {
  id: string;
  name: string;
}

export const LEAVE_GROUPS_EVENT = "holathere:leave-groups";

function isSharedGroup(value: unknown): value is SharedGroup {
  return (
    !!value &&
    typeof value === "object" &&
    typeof (value as SharedGroup).id === "string" &&
    typeof (value as SharedGroup).name === "string"
  );
}

// Takes a block reply and, if it lists shared groups, opens the prompt.
export function offerLeaveGroups(blockReply: unknown) {
  const groups = (blockReply as { shared_groups?: unknown } | null)?.shared_groups;
  if (!Array.isArray(groups)) return;
  const valid = groups.filter(isSharedGroup);
  if (valid.length === 0 || typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<SharedGroup[]>(LEAVE_GROUPS_EVENT, { detail: valid }));
}
