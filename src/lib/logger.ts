import pino, { type Logger } from "pino";
import { getEnv } from "./env";

const env = getEnv();

export const logger: Logger = pino({
  level: env.NODE_ENV === "test" ? "silent" : env.LOG_LEVEL,
  base: {
    service: "docker-compose-updates",
    env: env.NODE_ENV,
  },
  redact: {
    paths: ["req.headers.authorization", "token", "GITHUB_TOKEN", "UPSTASH_REDIS_REST_TOKEN"],
    censor: "[REDACTED]",
  },
});

export function createRequestLogger(route: string, requestId?: string): Logger {
  const reqId = requestId ?? crypto.randomUUID().slice(0, 8);
  return logger.child({ route, reqId });
}
