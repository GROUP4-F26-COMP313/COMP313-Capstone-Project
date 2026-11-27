"use client";

import { useState } from "react";
import DashboardIcon from "./DashboardIcon";

import {
  sendFriendRequest,
  FriendshipApiError,
} from "@/lib/friendship";

export default function AddFriendButton({
  userId,
  connected,
}: {
  userId: string;
  connected: boolean;
}) {
  const [status, setStatus] = useState<
    "idle" | "sending" | "sent"
  >("idle");

  const [notice, setNotice] = useState("");

  async function addFriend() {
    if (!connected || status !== "idle") return;

    setStatus("sending");
    setNotice("");

    try {
      await sendFriendRequest(userId);

      setStatus("sent");
      setNotice("Friend request sent.");
    } catch (error) {
      setStatus("idle");

      if (
        error instanceof FriendshipApiError &&
        error.status === 409
      ) {
        setNotice(
          "A friend request or friendship already exists.",
        );
        return;
      }

      setNotice(
        "Unable to send a friend request right now.",
      );
    }
  }

  return (
    <div className="call-friend-action">
      <button
        type="button"
        className={`call-add-friend ${
          status === "sent" ? "is-sent" : ""
        }`}
        disabled={!connected || status !== "idle"}
        onClick={addFriend}
      >
        <DashboardIcon
          name={status === "sent" ? "check" : "users"}
          size={17}
        />

        <span>
          {status === "sending"
            ? "Sending..."
            : status === "sent"
              ? "Request sent"
              : "Add friend"}
        </span>
      </button>

      {notice && (
        <span
          className="call-friend-notice"
          role="status"
        >
          {notice}
        </span>
      )}
    </div>
  );
}
