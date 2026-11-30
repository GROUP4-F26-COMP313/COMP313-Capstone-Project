"use client";

import Link from "next/link";
import { io } from "socket.io-client";
import { useEffect, useState, type FormEvent } from "react";
import WorkspaceShell from "@/components/WorkspaceShell";
import DashboardIcon from "@/components/DashboardIcon";
import {
  ChatApiError,
  fetchConversations,
  fetchConversationDetails,
  fetchMessages,
  openDirectConversation,
  sendMessage,
  isMessageExpired,
  createGroupConversation,
  addGroupMember,
  removeGroupMember,
  leaveGroup,
  promoteGroupMember,
  updateGroupName,
  updateGroupPicture,
  updateRetention,
  RETENTION_OPTIONS,
  type ConversationRecord,
  type ConversationDetails,
  type MessageRecord,
} from "@/lib/chat";
import { fetchFriends } from "@/lib/friendship";
import "../dashboard/dashboard.css";
import "./messages.css";

type Friend = { id: string; name: string };
type Thread = {
  id: string;
  details: ConversationDetails;
  messages: MessageRecord[];
};

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

function initials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => Array.from(word)[0] ?? "")
    .join("")
    .toUpperCase();
}

export default function MessagesPage() {
  return (
    <WorkspaceShell activePage="Messages">
      <MessagesContent />
    </WorkspaceShell>
  );
}

function MessagesContent() {
  const [conversations, setConversations] = useState<ConversationRecord[]>([]);
  const [friends, setFriends] = useState<Friend[]>([]);
  const [directPartners, setDirectPartners] = useState<Record<string, string>>(
    {},
  );
  const [currentUserId, setCurrentUserId] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [thread, setThread] = useState<Thread | null>(null);
  const [friendId, setFriendId] = useState("");
  const [draft, setDraft] = useState("");
  const [revision, setRevision] = useState(0);
  const [now, setNow] = useState(Date.now);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [friendError, setFriendError] = useState("");
  const [threadError, setThreadError] = useState<{
    id: string;
    message: string;
  } | null>(null);
  const [actionError, setActionError] = useState("");
  const [groupName, setGroupName] = useState("");
  const [groupFriends, setGroupFriends] = useState<string[]>([]);
  const [showGroupForm, setShowGroupForm] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [revealedPicture, setRevealedPicture] = useState("");

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);

    const conversationId = params.get("conversation");

    if (conversationId) {
      setSelectedId(conversationId);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;

    async function load() {
      try {
        const result = await fetchConversations(signal);
        if (signal.aborted) return;
        setConversations(result.conversations);
        setCurrentUserId(result.current_user_id);
        setSelectedId((id) =>
          id && result.conversations.some((c) => c.id === id) ? id : null,
        );
        setLoadError("");

        // Direct conversation records have no name. Resolve their partner IDs
        // using the authorized details API, then display accepted-friend names.
        const entries = await Promise.all(
          result.conversations
            .filter((c) => c.type === "direct")
            .map(async (c) => {
              try {
                const detail = await fetchConversationDetails(c.id, signal);
                const partner = detail.members.find(
                  (m) => m.user_id !== result.current_user_id,
                );
                return partner ? ([c.id, partner.user_id] as const) : null;
              } catch {
                return null;
              }
            }),
        );
        if (!signal.aborted) {
          setDirectPartners(
            Object.fromEntries(
              entries.filter(
                (entry): entry is readonly [string, string] => entry !== null,
              ),
            ),
          );
        }
      } catch (error) {
        if (signal.aborted) return;
        setConversations([]);
        setSelectedId(null);
        setThread(null);
        setDirectPartners({});
        setLoadError(
          error instanceof ChatApiError && error.status === 404
            ? "Messaging is not enabled on this server yet. Please try again later."
            : errorMessage(error, "Unable to load conversations."),
        );
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    }

    void load();
    void fetchFriends(signal)
      .then((result) => {
        if (signal.aborted) return;
        setFriends(
          result.friends
            .filter((f) => f.status === "accepted")
            .map((f) => ({
              id:
                f.partner?.id ??
                (f.requester_id === result.current_user_id
                  ? f.addressee_id
                  : f.requester_id),
              name: f.partner?.display_name || f.partner?.username || "Friend",
            })),
        );
        setFriendError("");
      })
      .catch((error) => {
        if (signal.aborted) return;
        setFriends([]);
        setFriendError(errorMessage(error, "Unable to load friends."));
      });

    return () => controller.abort();
  }, [revision]);

  useEffect(() => {
    if (!selectedId) return;
    const id = selectedId;
    const controller = new AbortController();
    const { signal } = controller;
    // Preserve the current thread during background refreshes.
    // Clear it when switching conversations or if access is denied.
    setThread((previous) => (previous?.id === id ? previous : null));

    setThreadError(null);
    void Promise.all([
      fetchConversationDetails(id, signal),
      fetchMessages(id, signal),
    ])
      .then(([details, messages]) => {
        if (!signal.aborted) setThread({ id, details, messages });
      })
      .catch((error) => {
        if (signal.aborted) return;
        setThread(null);
        setThreadError({
          id,
          message: errorMessage(error, "Unable to open this conversation."),
        });
      });
    return () => controller.abort();
  }, [selectedId, revision]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  // Real-time chat notifications and reconciliation.
  useEffect(() => {
    const socket = io({
      path: "/api/socket.io",
      addTrailingSlash: false,
      withCredentials: true,
    });

    let pendingRefresh: number | undefined;

    function requestRefresh() {
      if (pendingRefresh !== undefined) return;

      pendingRefresh = window.setTimeout(() => {
        pendingRefresh = undefined;
        setRevision((value) => value + 1);
      }, 150);
    }

    // Refresh after connecting or reconnecting.
    socket.on("connect", requestRefresh);

    // Retrieve changes through our authorized REST API.
    socket.on("chat.changed", requestRefresh);

    // Recover from missed notifications.
    const timer = window.setInterval(requestRefresh, 15000);

    window.addEventListener("focus", requestRefresh);

    return () => {
      socket.off("connect", requestRefresh);
      socket.off("chat.changed", requestRefresh);
      socket.disconnect();

      window.clearInterval(timer);

      if (pendingRefresh !== undefined) {
        window.clearTimeout(pendingRefresh);
      }

      window.removeEventListener("focus", requestRefresh);
    };
  }, []);

  const active = thread?.id === selectedId ? thread : null;
  const currentError =
    threadError?.id === selectedId ? threadError.message : "";
  const nameFor = (id: string) =>
    id === currentUserId
      ? "You"
      : friends.find((f) => f.id === id)?.name || `Member ${id.slice(0, 8)}`;
  const titleFor = (chat: ConversationRecord) =>
    chat.type === "group"
      ? chat.name || "Group chat"
      : friends.find((f) => f.id === directPartners[chat.id])?.name ||
        "Direct conversation";
  const visibleMessages =
    active?.messages.filter((message) => !isMessageExpired(message, now)) ?? [];

  function refresh() {
    setRevision((value) => value + 1);
  }
  function selectConversation(id: string) {
    setActionError("");
    setDraft("");
    setSelectedId(id);
    setShowSettings(false);
    setRevealedPicture("");
  }

  async function startChat(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!friendId || busy) return;
    setBusy(true);
    setActionError("");
    try {
      const chat = await openDirectConversation(friendId);
      setConversations((previous) => [
        chat,
        ...previous.filter((c) => c.id !== chat.id),
      ]);
      setDirectPartners((previous) => ({ ...previous, [chat.id]: friendId }));
      selectConversation(chat.id);
      setFriendId("");
      refresh();
    } catch (error) {
      setActionError(errorMessage(error, "Unable to start a conversation."));
    } finally {
      setBusy(false);
    }
  }

  async function createGroup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || loadError || !groupName.trim() || !groupFriends.length) return;
    setBusy(true);
    setActionError("");
    try {
      const group = await createGroupConversation(
        groupName.trim(),
        groupFriends,
      );
      setConversations((previous) => [
        group,
        ...previous.filter((c) => c.id !== group.id),
      ]);
      selectConversation(group.id);
      setGroupName("");
      setGroupFriends([]);
      setShowGroupForm(false);
      refresh();
    } catch (error) {
      setActionError(errorMessage(error, "Unable to create your group."));
    } finally {
      setBusy(false);
    }
  }

  async function changeSettings(action: () => Promise<{ success: boolean }>) {
    if (busy || !active) return;
    setBusy(true);
    setActionError("");
    try {
      const result = await action();
      if (!result.success)
        throw new Error("The conversation could not be updated.");
    } catch (error) {
      setActionError(
        errorMessage(error, "Unable to update this conversation."),
      );
    } finally {
      refresh();
      setBusy(false);
    }
  }

  async function submitMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!active || !draft.trim() || busy) return;
    setBusy(true);
    setActionError("");
    try {
      await sendMessage(active.id, draft.trim());
      setDraft("");
      refresh();
    } catch (error) {
      setActionError(errorMessage(error, "Unable to send your message."));
      refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="messages-workspace">
      <div className="page-intro">
        <div>
          <span className="eyebrow">KEEP THE CONVERSATION GOING</span>
          <h1>
            Messages. <span>Beyond hello.</span>
          </h1>
          <p>
            Stay connected with friends and language partners, one conversation
            at a time.
          </p>
        </div>
        <button
          type="button"
          className="messages-secondary"
          disabled={busy}
          onClick={refresh}
        >
          Refresh
        </button>
      </div>
      {loadError && (
        <p className="messages-error" role="alert">
          {loadError}
        </p>
      )}
      {actionError && (
        <p className="messages-error" role="alert">
          {actionError}
        </p>
      )}
      <div className="card messages-layout">
        <aside className="messages-list-pane" aria-label="Your conversations">
          <div className="messages-pane-heading">
            <h2>Inbox</h2>
            <span>{conversations.length} chats</span>
          </div>
          <form className="messages-start" onSubmit={startChat}>
            <label htmlFor="message-friend">Start a chat</label>
            <select
              id="message-friend"
              value={friendId}
              onChange={(e) => setFriendId(e.target.value)}
              disabled={busy || loading || !!loadError}
            >
              <option value="">Choose a friend</option>
              {friends.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
            <button
              className="messages-primary"
              disabled={!friendId || busy || !!loadError}
            >
              Message <DashboardIcon name="arrow" size={16} />
            </button>
            {friendError && (
              <p className="messages-muted" role="status">
                {friendError}
              </p>
            )}
          </form>
          <button
            type="button"
            className="messages-secondary messages-new-group"
            aria-expanded={showGroupForm}
            disabled={
              busy ||
              loading ||
              !!loadError ||
              !!friendError ||
              friends.length === 0
            }
            onClick={() => setShowGroupForm((value) => !value)}
          >
            <DashboardIcon name="users" size={16} />{" "}
            {showGroupForm ? "Cancel new group" : "Create group"}
          </button>
          {showGroupForm && (
            <form
              className="messages-start messages-group-form"
              onSubmit={createGroup}
            >
              <label htmlFor="new-group-name">Group name</label>
              <input
                id="new-group-name"
                value={groupName}
                maxLength={100}
                required
                disabled={busy}
                onChange={(e) => setGroupName(e.target.value)}
                placeholder="Language club"
              />
              <fieldset disabled={busy || !!loadError}>
                <legend>Invite friends</legend>
                <div className="messages-friend-options">
                  {friends.map((friend) => (
                    <label key={friend.id} className="messages-check-row">
                      <input
                        type="checkbox"
                        checked={groupFriends.includes(friend.id)}
                        onChange={(e) =>
                          setGroupFriends((previous) =>
                            e.target.checked
                              ? [...previous, friend.id]
                              : previous.filter((id) => id !== friend.id),
                          )
                        }
                      />
                      {friend.name}
                    </label>
                  ))}
                </div>
              </fieldset>
              <button
                className="messages-primary"
                disabled={
                  busy ||
                  !!loadError ||
                  !groupName.trim() ||
                  groupFriends.length === 0
                }
              >
                Create group
              </button>
            </form>
          )}
          <div className="messages-list-heading">YOUR CONVERSATIONS</div>
          {loading ? (
            <p className="messages-muted">Loading conversations…</p>
          ) : conversations.length === 0 ? (
            <div className="messages-list-empty">
              <p>No conversations yet.</p>
              <Link href="/friends">Find your friends</Link>
            </div>
          ) : (
            <ul className="messages-list">
              {conversations.map((chat) => (
                <li key={chat.id}>
                  <button
                    type="button"
                    className={`messages-chat-row ${selectedId === chat.id ? "is-selected" : ""}`}
                    aria-pressed={selectedId === chat.id}
                    disabled={busy}
                    onClick={() => selectConversation(chat.id)}
                  >
                    <span
                      className={`messages-avatar ${chat.type === "group" ? "is-group" : ""}`}
                    >
                      {chat.type === "group" ? (
                        <DashboardIcon name="users" size={20} />
                      ) : (
                        initials(titleFor(chat))
                      )}
                    </span>
                    <span className="messages-chat-label">
                      <strong>{titleFor(chat)}</strong>
                      <small>
                        {chat.type === "group"
                          ? "Group conversation"
                          : "Direct conversation"}
                      </small>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>
        <section className="messages-thread" aria-label="Selected conversation">
          {!selectedId ? (
            <div className="messages-empty">
              <span className="messages-empty-icon">
                <DashboardIcon name="message" size={30} />
              </span>
              <h2>A little conversation goes a long way.</h2>
              <p>Choose a chat or start one with a friend.</p>
            </div>
          ) : currentError ? (
            <div className="messages-empty">
              <h2>Conversation unavailable</h2>
              <p role="alert">{currentError}</p>
              <button className="messages-secondary" onClick={refresh}>
                Try again
              </button>
            </div>
          ) : !active ? (
            <div className="messages-empty">
              <p role="status">Loading conversation…</p>
            </div>
          ) : (
            <>
              <header className="messages-thread-heading">
                <span className="messages-avatar">
                  {active.details.conversation.type === "group" ? (
                    <DashboardIcon name="users" size={20} />
                  ) : (
                    initials(titleFor(active.details.conversation))
                  )}
                </span>
                <div className="messages-thread-title">
                  <h2>{titleFor(active.details.conversation)}</h2>
                  <p>
                    {active.details.members.length} participants · Ephemeral
                    chat
                  </p>
                </div>
                <button
                  type="button"
                  className="messages-secondary"
                  disabled={busy}
                  aria-expanded={showSettings}
                  onClick={() => setShowSettings((value) => !value)}
                >
                  {showSettings ? "Close settings" : "Chat settings"}
                </button>
              </header>
              <div className="messages-notice">
                <DashboardIcon name="clock" size={15} /> Messages disappear
                after their selected retention period.
              </div>
              {showSettings && (
                <ConversationSettings
                  key={active.id}
                  details={active.details}
                  friends={friends}
                  nameFor={nameFor}
                  busy={busy}
                  changeSettings={changeSettings}
                  revealedPicture={revealedPicture}
                  onRevealPicture={setRevealedPicture}
                />
              )}
              <div className="messages-history" aria-label="Message history">
                {visibleMessages.length === 0 ? (
                  <div className="messages-empty">
                    <p>No active messages. Say hello!</p>
                  </div>
                ) : (
                  visibleMessages.map((message) => (
                    <div
                      className={`messages-bubble-row ${message.sender_id === currentUserId ? "is-mine" : ""}`}
                      key={message.id}
                    >
                      <div className="messages-bubble">
                        <span className="messages-sender">
                          {nameFor(message.sender_id)}
                        </span>
                        <p>{message.content}</p>
                        <time dateTime={message.created_at}>
                          {new Date(message.created_at).toLocaleTimeString([], {
                            hour: "numeric",
                            minute: "2-digit",
                          })}
                        </time>
                      </div>
                    </div>
                  ))
                )}
              </div>
              <form className="messages-composer" onSubmit={submitMessage}>
                <label className="messages-sr-only" htmlFor="message-draft">
                  Your message
                </label>
                <textarea
                  id="message-draft"
                  rows={2}
                  maxLength={4000}
                  placeholder="Write a message…"
                  value={draft}
                  disabled={busy}
                  onChange={(e) => setDraft(e.target.value)}
                />
                <button
                  className="messages-primary"
                  disabled={busy || !draft.trim()}
                >
                  Send <DashboardIcon name="arrow" size={16} />
                </button>
              </form>
            </>
          )}
        </section>
      </div>
    </div>
  );
}

function ConversationSettings({
  details,
  friends,
  nameFor,
  busy,
  changeSettings,
  revealedPicture,
  onRevealPicture,
}: {
  details: ConversationDetails;
  friends: Friend[];
  nameFor: (id: string) => string;
  busy: boolean;
  changeSettings: (
    action: () => Promise<{ success: boolean }>,
  ) => Promise<void>;
  revealedPicture: string;
  onRevealPicture: (value: string) => void;
}) {
  const chat = details.conversation;
  const isGroup = chat.type === "group";
  const isAdmin = isGroup && details.current_member.role === "admin";
  const retention = isGroup
    ? chat.retention_seconds
    : details.current_member.retention_seconds;
  const invitees = friends.filter(
    (friend) => !details.members.some((member) => member.user_id === friend.id),
  );
  // What leaving does here, shown before the member confirms (22.9).
  const otherAdmins = details.members.some(
    (member) =>
      member.role === "admin" &&
      member.user_id !== details.current_member.user_id,
  );
  const leaveNote =
    details.members.length <= 1
      ? "You're the last member, so the group and its messages will be deleted."
      : isAdmin && !otherAdmins
        ? "You're the only administrator, so the longest-standing member will become one."
        : "You'll stop seeing this group's messages. An administrator can add you back.";
  const [inviteId, setInviteId] = useState("");
  const [name, setName] = useState(chat.name ?? "");
  const [picture, setPicture] = useState(chat.avatar_url ?? "");
  const [duration, setDuration] = useState(retention);
  const [pictureFailed, setPictureFailed] = useState(false);
  const safePicture = (() => {
    try {
      const url = new URL(chat.avatar_url ?? "");
      return url.protocol === "https:" && !url.username && !url.password
        ? url.href
        : "";
    } catch {
      return "";
    }
  })();

  return (
    <section className="messages-settings" aria-label="Conversation settings">
      <h3>Conversation settings</h3>
      {isGroup && (
        <>
          <div className="messages-settings-section">
            <h4>Group picture</h4>
            {safePicture ? (
              <div className="messages-settings-picture">
                {revealedPicture === `${chat.id}:${safePicture}` &&
                !pictureFailed ? (
                  // External pictures are loaded only after the user opts in.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={safePicture}
                    alt="Group picture"
                    referrerPolicy="no-referrer"
                    onError={() => setPictureFailed(true)}
                  />
                ) : (
                  <span className="messages-avatar is-group">
                    <DashboardIcon name="users" size={20} />
                  </span>
                )}
                <button
                  type="button"
                  className="messages-secondary"
                  onClick={() => {
                    if (
                      revealedPicture === `${chat.id}:${safePicture}` &&
                      !pictureFailed
                    )
                      onRevealPicture("");
                    else {
                      setPictureFailed(false);
                      onRevealPicture(`${chat.id}:${safePicture}`);
                    }
                  }}
                >
                  {revealedPicture === `${chat.id}:${safePicture}` &&
                  !pictureFailed
                    ? "Hide picture"
                    : "Load external picture"}
                </button>
                {pictureFailed && (
                  <small role="status">Picture could not be loaded.</small>
                )}
              </div>
            ) : (
              <p className="messages-muted">No group picture set.</p>
            )}
            {isAdmin && (
              <form
                className="messages-settings-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  void changeSettings(() =>
                    updateGroupPicture(chat.id, picture.trim()),
                  );
                }}
              >
                <label htmlFor="group-picture-url">HTTPS image URL</label>
                <input
                  id="group-picture-url"
                  type="url"
                  value={picture}
                  onChange={(event) => setPicture(event.target.value)}
                  maxLength={2048}
                  required
                  disabled={busy}
                  placeholder="https://…"
                />
                <button
                  className="messages-secondary"
                  disabled={
                    busy ||
                    !picture.trim() ||
                    picture.trim() === chat.avatar_url
                  }
                >
                  Save picture
                </button>
                <small>
                  External images are loaded only on request. Use a trusted
                  image host.
                </small>
              </form>
            )}
          </div>
          {isAdmin && (
            <form
              className="messages-settings-form messages-settings-section"
              onSubmit={(event) => {
                event.preventDefault();
                void changeSettings(() =>
                  updateGroupName(chat.id, name.trim()),
                );
              }}
            >
              <label htmlFor="edit-group-name">Group name</label>
              <input
                id="edit-group-name"
                maxLength={100}
                required
                disabled={busy}
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
              <button
                className="messages-secondary"
                disabled={busy || !name.trim() || name.trim() === chat.name}
              >
                Save name
              </button>
            </form>
          )}
        </>
      )}
      <div className="messages-settings-section">
        <h4>Participants ({details.members.length})</h4>
        <ul className="messages-members">
          {details.members.map((member) => (
            <li key={member.user_id}>
              <span>
                <strong>{nameFor(member.user_id)}</strong>
                <small>
                  {member.role === "admin" ? "Administrator" : "Member"}
                </small>
              </span>
              {isAdmin && member.user_id !== details.current_member.user_id && (
                <div className="messages-member-actions">
                  {member.role !== "admin" && (
                    <button
                      type="button"
                      className="messages-secondary"
                      disabled={busy}
                      onClick={() => {
                        if (
                          window.confirm(
                            `Make ${nameFor(member.user_id)} an administrator?`,
                          )
                        )
                          void changeSettings(() =>
                            promoteGroupMember(chat.id, member.user_id),
                          );
                      }}
                    >
                      Make admin
                    </button>
                  )}
                  <button
                    type="button"
                    className="messages-secondary messages-remove"
                    disabled={busy}
                    onClick={() => {
                      if (
                        window.confirm(
                          `Remove ${nameFor(member.user_id)} from this group?`,
                        )
                      )
                        void changeSettings(() =>
                          removeGroupMember(chat.id, member.user_id),
                        );
                    }}
                  >
                    Remove
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
        {isAdmin && (
          <form
            className="messages-settings-form"
            onSubmit={(event) => {
              event.preventDefault();
              if (inviteId)
                void changeSettings(() => addGroupMember(chat.id, inviteId));
            }}
          >
            <label htmlFor="invite-group-friend">Add a friend</label>
            <select
              id="invite-group-friend"
              value={inviteId}
              disabled={busy || !invitees.length}
              onChange={(event) => setInviteId(event.target.value)}
            >
              <option value="">
                {invitees.length
                  ? "Choose a friend"
                  : "No other friends available"}
              </option>
              {invitees.map((friend) => (
                <option key={friend.id} value={friend.id}>
                  {friend.name}
                </option>
              ))}
            </select>
            <button
              className="messages-secondary"
              disabled={
                busy || !invitees.some((friend) => friend.id === inviteId)
              }
            >
              Add member
            </button>
          </form>
        )}
      </div>
      <div className="messages-settings-section">
        <h4>Message retention</h4>
        <p className="messages-muted">
          {isGroup
            ? "Group administrators set the lifetime of new messages for everyone."
            : "Choose how long your own new messages remain available to both participants."}{" "}
          Existing messages keep their original expiration time.
        </p>
        {!isGroup || isAdmin ? (
          <form
            className="messages-settings-form"
            onSubmit={(event) => {
              event.preventDefault();
              void changeSettings(() => updateRetention(chat.id, duration));
            }}
          >
            <label htmlFor="chat-retention">Delete new messages after</label>
            <select
              id="chat-retention"
              value={duration}
              disabled={busy}
              onChange={(event) => setDuration(Number(event.target.value))}
            >
              {RETENTION_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <button
              className="messages-secondary"
              disabled={busy || duration === retention}
            >
              Save retention
            </button>
          </form>
        ) : (
          <p>
            Current retention:{" "}
            {RETENTION_OPTIONS.find((option) => option.value === retention)
              ?.label ?? `${retention} seconds`}
          </p>
        )}
      </div>
      {isGroup && (
        <div className="messages-settings-section">
          <h4>Leave group</h4>
          <p className="messages-muted">{leaveNote}</p>
          <button
            type="button"
            className="messages-secondary messages-remove"
            disabled={busy}
            onClick={() => {
              if (window.confirm(`Leave ${chat.name || "this group"}? ${leaveNote}`))
                void changeSettings(() => leaveGroup(chat.id));
            }}
          >
            Leave group
          </button>
        </div>
      )}
    </section>
  );
}
