
"use client";

import { useActivityStatus } from "@/lib/useActivityStatus";

const appearance = {
  online: {
    label: "Online",
    color: "#16a34a",
  },
  busy: {
    label: "Busy",
    color: "#d97706",
  },
  offline: {
    label: "Offline",
    color: "#9ca3af",
  },
} as const;

type ActivityStatusProps =
  | { userId: string; sessionId?: never }
  | { sessionId: string; userId?: never };

export default function ActivityStatus(
  props: ActivityStatusProps,
) {
  const target =
    props.sessionId !== undefined ? "session" : "user";

  const id = props.sessionId ?? props.userId ?? "";

  const status = useActivityStatus(id, target);

  if (!status) return null;

  const { label, color } = appearance[status];

  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: "6px",
        fontSize: "12px",
        fontWeight: 500,
      }}
    >
      <span
        aria-hidden="true"
        style={{
          width: "8px",
          height: "8px",
          borderRadius: "50%",
          backgroundColor: color,
          flexShrink: 0,
        }}
      />
      {label}
    </span>
  );
}
