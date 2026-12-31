import { logger } from "./logger";

type CleanupHook = () => Promise<void> | void;

const globalState = globalThis as typeof globalThis & {
  __composeShutdownRegistered?: boolean;
  __composeCleanupHooks?: Set<CleanupHook>;
  __composeShuttingDown?: boolean;
};

if (!globalState.__composeCleanupHooks) {
  globalState.__composeCleanupHooks = new Set<CleanupHook>();
}

export function registerCleanupHook(hook: CleanupHook): () => void {
  globalState.__composeCleanupHooks?.add(hook);
  return () => {
    globalState.__composeCleanupHooks?.delete(hook);
  };
}

export function isShuttingDown(): boolean {
  return Boolean(globalState.__composeShuttingDown);
}

export function ensureGracefulShutdown(): void {
  if (globalState.__composeShutdownRegistered || typeof process === "undefined" || !process.on) {
    return;
  }

  globalState.__composeShutdownRegistered = true;

  const handleSignal = async (signal: NodeJS.Signals) => {
    if (globalState.__composeShuttingDown) {
      return;
    }
    globalState.__composeShuttingDown = true;
    logger.info({ signal }, "received shutdown signal, draining cleanup hooks");

    const hooks = Array.from(globalState.__composeCleanupHooks ?? []);
    await Promise.allSettled(
      hooks.map(async (hook) => {
        await hook();
      })
    );

    logger.info({ signal }, "shutdown hooks completed");
  };

  process.on("SIGTERM", () => {
    void handleSignal("SIGTERM");
  });
  process.on("SIGINT", () => {
    void handleSignal("SIGINT");
  });
}
