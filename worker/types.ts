import type { Auth } from "./auth";
import type { Env } from "./env";

export type AppContext = {
  Bindings: Env;
  Variables: { auth: Auth };
};
