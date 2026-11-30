
export type ActivityStatus = "online" | "busy" | "offline";

export function createPresenceService() {
  const connections = new Map<string, Set<string>>();
  const connectionOwners = new Map<string, string>();
  const activeCalls = new Map<string, string>();

  function disconnect(connectionId: string) {
    const userId = connectionOwners.get(connectionId);

    if (!userId) return;

    connectionOwners.delete(connectionId);

    const userConnections = connections.get(userId);

    if (!userConnections) return;

    userConnections.delete(connectionId);

    if (userConnections.size === 0) {
      connections.delete(userId);
    }
  }

  function connect(userId: string, connectionId: string) {
    const previousOwner = connectionOwners.get(connectionId);

    if (previousOwner && previousOwner !== userId) {
      disconnect(connectionId);
    }

    let userConnections = connections.get(userId);

    if (!userConnections) {
      userConnections = new Set<string>();
      connections.set(userId, userConnections);
    }

    userConnections.add(connectionId);
    connectionOwners.set(connectionId, userId);
  }

  function getStatus(userId: string): ActivityStatus {
    if (!connections.get(userId)?.size) {
      return "offline";
    }

    if (activeCalls.has(userId)) {
      return "busy";
    }

    return "online";
  }

  function startCall(
    matchId: string,
    userIds: readonly string[],
  ) {
    for (const userId of userIds) {
      activeCalls.set(userId, matchId);
    }
  }

  function endCall(
    matchId: string,
    userIds: readonly string[],
  ) {
    for (const userId of userIds) {
      if (activeCalls.get(userId) === matchId) {
        activeCalls.delete(userId);
      }
    }
  }

  function close() {
    connections.clear();
    connectionOwners.clear();
    activeCalls.clear();
  }

  return {
    connect,
    disconnect,
    getStatus,
    startCall,
    endCall,
    close,
  };
}

export type PresenceService =
  ReturnType<typeof createPresenceService>;
