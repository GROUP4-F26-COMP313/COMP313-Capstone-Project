export const CHAT_CLEANUP_INTERVAL_MS = 60_000;

// ========================================
// Automatic Message Scrubbing
// ========================================

export function startChatCleanup(
  cleanupExpiredMessages: () => Promise<number>,
  intervalMs = CHAT_CLEANUP_INTERVAL_MS,
): () => void {
  let running = false;
  let stopped = false;

  async function cleanup(): Promise<void> {
    // Prevent overlapping cleanup operations.
    if (running || stopped) {
      return;
    }

    running = true;

    try {
      const deleted = await cleanupExpiredMessages();

      if (deleted > 0) {
        console.info(
          `[chat] Scrubbed ${deleted} expired message(s).`,
        );
      }
    } catch {
      // A temporary database failure must not crash
      // the server or prevent future cleanup attempts.
      console.warn(
        "[chat] Message cleanup failed. Will retry.",
      );
    } finally {
      running = false;
    }
  }

  // Schedule recurring cleanup.
  const timer = setInterval(() => {
    void cleanup();
  }, intervalMs);

  // Do not keep the Node.js process alive solely
  // because of this background timer.
  timer.unref();

  // Remove messages that expired while the server
  // was offline.
  void cleanup();

  // Return a function for graceful shutdown.
  return () => {
    stopped = true;
    clearInterval(timer);
  };
}