import os from "node:os";
import path from "node:path";
import { Worker } from "node:worker_threads";

export const ARCHIVE_COUNT_PATH = "/api/v1/multitool/archive/count";

const COUNT_WORKER = `
  const { parentPort, workerData } = require("node:worker_threads");
  const { DatabaseSync } = require("node:sqlite");
  const db = new DatabaseSync(workerData, { readOnly: true });
  try {
    const row = db.prepare("SELECT count(*) AS total FROM session WHERE parent_id IS NULL AND time_archived IS NOT NULL").get();
    parentPort.postMessage(row.total);
  } finally {
    db.close();
  }
`;

export function countLocalArchivedChats() {
  const dataHome = process.env.XDG_DATA_HOME || path.join(os.homedir(), ".local", "share");
  const database = process.env.OPENCODE_DB || "opencode.db";
  if (database === ":memory:") return Promise.resolve(null);
  const filename = path.resolve(dataHome, "gigatool", database);
  return new Promise((resolve) => {
    const worker = new Worker(COUNT_WORKER, { eval: true, execArgv: [], workerData: filename });
    worker.once("message", resolve);
    worker.once("error", () => resolve(null));
    worker.once("exit", () => resolve(null));
  });
}
