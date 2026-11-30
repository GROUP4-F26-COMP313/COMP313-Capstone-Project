
"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { io } from "socket.io-client";

const PUBLIC_ROUTES = new Set([
  "/",
  "/signup",
]);

export default function PresenceProvider() {
  const pathname = usePathname();
  const enabled = Boolean(
    pathname && !PUBLIC_ROUTES.has(pathname)
  );

  useEffect(() => {
    if (!enabled) return;

    const socket = io("/presence", {
      path: "/api/socket.io",
      addTrailingSlash: false,
      withCredentials: true,
      forceNew: true,
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
    });

    return () => {
      socket.disconnect();
    };
  }, [enabled]);

  return null;
}
