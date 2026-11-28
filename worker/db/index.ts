import { drizzle } from "drizzle-orm/d1";
import type { Env } from "../env";
import * as authSchema from "./auth-schema";
import * as domainSchema from "./schema";

export const schema = { ...domainSchema, ...authSchema };

export function createDb(env: Env) {
  return drizzle(env.DB, { schema });
}

export type AppDb = ReturnType<typeof createDb>;
