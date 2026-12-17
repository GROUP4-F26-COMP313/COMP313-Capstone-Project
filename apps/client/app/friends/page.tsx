"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import WorkspaceShell from "@/components/WorkspaceShell";
import DashboardIcon from "@/components/DashboardIcon";
import ActivityStatus from "@/components/ActivityStatus";
import GroupInvitePanel from "@/components/GroupInvitePanel";
import { openDirectConversation, ChatApiError } from "@/lib/chat";

import {
  fetchIncomingRequests,
  fetchFriends,
  acceptFriendRequest,
  declineFriendRequest,
  unfriend,
  FriendshipApiError,
  type FriendshipRecord,
} from "@/lib/friendship";
import {
  fetchBlocked,
  unblockUser,
  BlockApiError,
  type BlockedUser,
} from "@/lib/blocks";

import "../dashboard/dashboard.css";
import "./friends.css";

type Tab = "friends" | "requests" | "blocked";

function blockedDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export default function FriendsPage() {
  return (
    <WorkspaceShell activePage="Friends">
      <FriendsContent />
    </WorkspaceShell>
  );
}

function FriendsContent() {
  const router = useRouter();

  const [tab, setTab] = useState<Tab>("friends");
  const [friends, setFriends] = useState<FriendshipRecord[]>([]);
  const [requests, setRequests] = useState<FriendshipRecord[]>([]);
  const [blocked, setBlocked] = useState<BlockedUser[]>([]);
  const [blockedError, setBlockedError] = useState("");
  const [confirmingUnblock, setConfirmingUnblock] = useState("");
  const [currentUserId, setCurrentUserId] = useState("");

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();

    Promise.all([
      fetchFriends(controller.signal),
      fetchIncomingRequests(controller.signal),
      // A blocked-list failure stays inside its own tab.
      fetchBlocked(controller.signal).catch((error: unknown) => {
        if (error instanceof BlockApiError && error.status === 401) throw error;
        return null;
      }),
    ])
      .then(([friendResult, requestResult, blockedResult]) => {
        if (controller.signal.aborted) return;

        setFriends(friendResult.friends);
        setRequests(requestResult);
        setBlocked(blockedResult ?? []);
        setBlockedError(
          blockedResult ? "" : "Your blocked list is temporarily unavailable.",
        );
        setCurrentUserId(friendResult.current_user_id);
        setLoadError("");
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;

        if (
          (error instanceof FriendshipApiError ||
            error instanceof BlockApiError) &&
          error.status === 401
        ) {
          router.replace("/");
          return;
        }

        setLoadError("Your connections are temporarily unavailable.");
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });

    return () => controller.abort();
  }, [router, attempt]);

  function refresh() {
    setLoading(true);
    setLoadError("");
    setAttempt((value) => value + 1);
  }

  function partnerId(row: FriendshipRecord) {
    return row.requester_id === currentUserId
      ? row.addressee_id
      : row.requester_id;
  }

  async function messageFriend(friendId: string) {
    if (busy) return;

    setBusy(true);
    setActionError("");
    setMessage("");

    try {
      const conversation = await openDirectConversation(friendId);

      router.push(
        `/messages?conversation=${encodeURIComponent(conversation.id)}`,
      );
    } catch (error) {
      if (error instanceof ChatApiError && error.status === 401) {
        router.replace("/");
        return;
      }

      setActionError(
        error instanceof Error
          ? error.message
          : "Unable to open this conversation.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function performAction(
    action: () => Promise<unknown>,
    successMessage: string,
  ) {
    if (busy) return;

    setBusy(true);
    setActionError("");
    setMessage("");

    try {
      await action();
      setMessage(successMessage);
      refresh();
    } catch (error) {
      if (
        (error instanceof FriendshipApiError ||
          error instanceof BlockApiError) &&
        error.status === 401
      ) {
        router.replace("/");
        return;
      }

      setActionError(
        error instanceof Error ? error.message : "Something went wrong.",
      );
    } finally {
      setBusy(false);
    }
  }

  const rows = tab === "friends" ? friends : requests;
  const countsAvailable = !loading && !loadError;

  return (
    <div className="friends-workspace">
      <div className="page-intro">
        <div>
          <div className="eyebrow">GOOD COMPANY, GREAT CONVERSATIONS</div>

          <h1>
            Your connections. <span>Beyond hello.</span>
          </h1>

          <p>Keep in touch with the people you meet along the way.</p>
        </div>

        <span className="date-label">
          <DashboardIcon name="globe" size={16} />
          Your world, a little closer
        </span>
      </div>

      <div className="friends-summary">
        <section className="friends-summary-card friends-summary-mint">
          <span className="friends-summary-icon">
            <DashboardIcon name="users" size={23} />
          </span>

          <div className="friends-summary-copy">
            <span>YOUR CONNECTIONS</span>
            <strong>{countsAvailable ? friends.length : "—"}</strong>
            <p>My friends</p>
          </div>
        </section>

        <section className="friends-summary-card friends-summary-peach">
          <span className="friends-summary-icon">
            <DashboardIcon name="spark" size={23} />
          </span>

          <div className="friends-summary-copy">
            <span>NEW CONNECTIONS</span>
            <strong>{countsAvailable ? requests.length : "—"}</strong>
            <p>Pending requests</p>
          </div>
        </section>
      </div>

      {!loading && !loadError && currentUserId && friends.length > 0 && (
        <GroupInvitePanel
          currentUserId={currentUserId}
          friends={friends.map((row) => {
            const id = partnerId(row);
            return { id, name: row.partner?.display_name || row.partner?.username || "Friend" };
          })}
        />
      )}

      <section className="card friends-card" aria-busy={loading}>
        <div className="card-heading">
          <div>
            <h2>Your social circle</h2>
            <p>Every friendship starts with a conversation.</p>
          </div>
        </div>

        <div className="friends-tabs">
          <button
            type="button"
            aria-pressed={tab === "friends"}
            className={tab === "friends" ? "active" : ""}
            onClick={() => setTab("friends")}
          >
            My friends
            {countsAvailable && (
              <span className="friends-tab-count">{friends.length}</span>
            )}
          </button>

          <button
            type="button"
            aria-pressed={tab === "requests"}
            className={tab === "requests" ? "active" : ""}
            onClick={() => setTab("requests")}
          >
            Requests
            {countsAvailable && (
              <span className="friends-tab-count">{requests.length}</span>
            )}
          </button>

          <button
            type="button"
            aria-pressed={tab === "blocked"}
            className={tab === "blocked" ? "active" : ""}
            onClick={() => {
              setTab("blocked");
              setConfirmingUnblock("");
            }}
          >
            Blocked
            {countsAvailable && !blockedError && (
              <span className="friends-tab-count">{blocked.length}</span>
            )}
          </button>
        </div>

        {message && (
          <p className="friends-message" role="status">
            {message}
          </p>
        )}

        {actionError && (
          <p className="friends-error" role="alert">
            {actionError}
          </p>
        )}

        {loading && (
          <p className="friends-empty" role="status">
            Loading your connections...
          </p>
        )}

        {!loading && loadError && (
          <div className="friends-empty">
            <div className="friends-empty-icon">
              <DashboardIcon name="users" size={30} />
            </div>

            <h3>Connections unavailable</h3>

            <p role="alert">{loadError}</p>

            <button className="text-button" onClick={refresh}>
              Try again
              <DashboardIcon name="arrow" size={16} />
            </button>
          </div>
        )}

        {!loading && !loadError && tab === "blocked" && blockedError && (
          <p className="friends-error" role="alert">
            {blockedError}
          </p>
        )}

        {!loading &&
          !loadError &&
          tab === "blocked" &&
          !blockedError &&
          blocked.length === 0 && (
            <div className="friends-empty">
              <div className="friends-empty-icon">
                <DashboardIcon name="shield" size={30} />
              </div>

              <h3>You haven&apos;t blocked anyone.</h3>

              <p>People you block after a call will appear here.</p>
            </div>
          )}

        {!loading &&
          !loadError &&
          tab === "blocked" &&
          !blockedError &&
          blocked.length > 0 && (
            <ul className="friends-list">
              {blocked.map((person) => (
                <li className="friends-row" key={person.user_id}>
                  <div className="friends-avatar">
                    {person.display_name.charAt(0).toUpperCase()}
                  </div>

                  <div className="friends-person">
                    <strong>{person.display_name}</strong>

                    <small>
                      {confirmingUnblock === person.user_id
                        ? `Unblock ${person.display_name}? You may be matched again.`
                        : `Blocked ${blockedDate(person.blocked_at)}`}
                    </small>
                  </div>

                  <div className="friends-actions">
                    {confirmingUnblock === person.user_id ? (
                      <>
                        <button
                          type="button"
                          className="friends-accept"
                          disabled={busy}
                          onClick={() => {
                            setConfirmingUnblock("");
                            void performAction(
                              () => unblockUser(person.user_id),
                              `${person.display_name} is unblocked.`,
                            );
                          }}
                        >
                          Unblock
                        </button>

                        <button
                          type="button"
                          className="friends-secondary"
                          disabled={busy}
                          onClick={() => setConfirmingUnblock("")}
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="friends-secondary"
                        disabled={busy}
                        aria-label={`Unblock ${person.display_name}`}
                        onClick={() => setConfirmingUnblock(person.user_id)}
                      >
                        Unblock
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}

        {!loading && !loadError && tab !== "blocked" && rows.length === 0 && (
          <div className="friends-empty">
            <div className="friends-empty-icon">
              <DashboardIcon
                name={tab === "friends" ? "users" : "spark"}
                size={30}
              />
            </div>

            <h3>
              {tab === "friends"
                ? "Good things begin with hello."
                : "Nothing new just yet."}
            </h3>

            <p>
              {tab === "friends"
                ? "Add friends during your conversations to stay connected."
                : "New friend requests will appear here."}
            </p>

            <Link href="/dashboard" className="friends-primary">
              Find a conversation
              <DashboardIcon name="arrow" size={16} />
            </Link>
          </div>
        )}

        {!loading && !loadError && tab !== "blocked" && rows.length > 0 && (
          <ul className="friends-list">
            {rows.map((row) => {
              const otherId =
                tab === "requests" ? row.requester_id : partnerId(row);

              return (
                <li className="friends-row" key={row.id}>
                  <div className="friends-avatar">
                    {row.partner?.display_name ? (
                      row.partner.display_name.charAt(0).toUpperCase()
                    ) : (
                      <DashboardIcon name="users" size={20} />
                    )}
                  </div>

                  <div className="friends-person">
                    <strong>
                      {row.partner?.display_name ||
                        (tab === "requests"
                          ? "New connection"
                          : "Language partner")}
                    </strong>

                    <small>
                      {row.partner?.username
                        ? `@${row.partner.username}`
                        : "Language learner"}
                    </small>

                    {tab === "friends" && currentUserId && otherId && (
                      <ActivityStatus userId={otherId} />
                    )}

                  </div>

                  <div className="friends-actions">
                    {tab === "requests" ? (
                      <>
                        <button
                          className="friends-accept"
                          disabled={busy}
                          onClick={() =>
                            performAction(
                              () => acceptFriendRequest(row.id),
                              "Friend request accepted.",
                            )
                          }
                        >
                          Accept
                        </button>

                        <button
                          className="friends-secondary"
                          disabled={busy}
                          onClick={() =>
                            performAction(
                              () => declineFriendRequest(row.id),
                              "Friend request declined.",
                            )
                          }
                        >
                          Decline
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="friends-accept"
                          disabled={busy || !currentUserId}
                          onClick={() => void messageFriend(otherId)}
                        >
                          Message
                        </button>

                        <button
                          type="button"
                          className="friends-secondary"
                          disabled={busy || !currentUserId}
                          onClick={() => {
                            if (!window.confirm("Remove this friend?")) {
                              return;
                            }

                            void performAction(
                              () => unfriend(otherId),
                              "Friend removed.",
                            );
                          }}
                        >
                          Unfriend
                        </button>
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        <div className="friends-card-footer">
          <DashboardIcon name="shield" size={15} />
          Your connections are private and always yours to manage.
        </div>
      </section>
    </div>
  );
}
