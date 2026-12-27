import type { Auth } from "./auth";
import type { AppDb } from "./db";
import type { Env } from "./env";

export type AppContext = {
  Bindings: Env;
  /**
   * `db` is built once per `/api` request by the middleware in `index.ts`, so a
   * route hands the same handle to every store it calls.
   */
  Variables: { auth: Auth; db: AppDb };
};
