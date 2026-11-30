"use client";

import { useEffect, useState } from "react";

export type ActivityStatus = "online" | "busy" | "offline";
export type ActivityTarget = "user" | "session";

const REFRESH_INTERVAL = 15_000;

export function useActivityStatus(
  id: string,
  target: ActivityTarget = "user",
) {
  const key = `${target}:${id}`;

  const [result, setResult] = useState<{
    key: string;
    status: ActivityStatus | null;
  } | null>(null);

  useEffect(() => {
    if (!id) return;

    let active = true;
    let controller: AbortController | null = null;

    const normalizedId = id.toLowerCase();

    const endpoint =
      target === "session"
        ? `/api/presence/session/${encodeURIComponent(normalizedId)}`
        : `/api/presence/${encodeURIComponent(normalizedId)}`;

    async function refresh() {
      if (!active || document.hidden) return;

      controller?.abort();

      const request = new AbortController();
      controller = request;

      try {
        const response = await fetch(endpoint, {
          credentials: "include",
          cache: "no-store",
          signal: request.signal,
        });

        if (!response.ok) {
          throw new Error("Activity status unavailable.");
        }

        const body = await response.json();

        const responseId =
          target === "session"
            ? body.session_id
            : body.user_id;

        const status = body.status;

        if (
          responseId !== normalizedId ||
          (status !== "online" &&
            status !== "busy" &&
            status !== "offline")
        ) {
          throw new Error("Invalid activity status.");
        }

        if (active && !request.signal.aborted) {
          setResult({ key, status });
        }
      } catch {
        if (active && !request.signal.aborted) {
          setResult({ key, status: null });
        }
      }
    }

    function onVisibilityChange() {
      if (document.hidden) {
        controller?.abort();
        setResult(null);
      } else {
        void refresh();
      }
    }

    void refresh();

    const timer = window.setInterval(
      refresh,
      REFRESH_INTERVAL,
    );

    document.addEventListener(
      "visibilitychange",
      onVisibilityChange,
    );

    return () => {
      active = false;
      controller?.abort();
      window.clearInterval(timer);

      document.removeEventListener(
        "visibilitychange",
        onVisibilityChange,
      );
    };
  }, [id, target, key]);

  return result?.key === key
    ? result.status
    : null;
}
