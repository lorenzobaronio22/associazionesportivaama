import { randomUUID } from "node:crypto";
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { resolve } from "node:path";
import { STATE } from "./config.mjs";

/** Serialize remote mutations. A crashed operation is inspected, not retried. */
export function acquireLock(operation, directory = STATE) {
  mkdirSync(directory, { recursive: true });
  const path = resolve(directory, "operation.json");
  const session = randomUUID();
  let fd;
  try {
    fd = openSync(path, "wx", 0o600);
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    throw new Error(
      `Deployment/infrastructure lock exists at ${path}. Inspect its PID and remote state before removing an interrupted lock.`,
    );
  }
  try {
    writeFileSync(
      fd,
      `${JSON.stringify({ operation, pid: process.pid, session, startedAt: new Date().toISOString() }, null, 2)}\n`,
    );
  } finally {
    closeSync(fd);
  }
  return () => {
    if (existsSync(path) && JSON.parse(readFileSync(path, "utf8")).session === session)
      unlinkSync(path);
  };
}
