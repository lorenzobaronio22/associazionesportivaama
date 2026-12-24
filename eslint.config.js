import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

/**
 * Only the rules this project actually wants: dead code, stray promises,
 * React hook usage and the import zones below. Formatting is not a lint
 * concern here.
 */

/**
 * Each message is the whole fix: why the edge is banned and where the code
 * belongs instead. `no-restricted-imports` names the offending specifier and
 * its line, so this text does not repeat it.
 */
const NO_DATA_LAYER =
  "Routes, MCP tools and the Worker entry point never import drizzle-orm: the " +
  "store in worker/domain (memberStore for members and their cards) is the single " +
  "write path, and it is what records the audit row and the card numerator. Call " +
  "a store method here; when one is missing, add it to the store in worker/domain " +
  "instead of querying from the route.";

const NO_SCHEMA_IN_TRANSPORT =
  "worker/db/schema and worker/db/auth-schema hold the table definitions, and the " +
  "`schema` re-export of worker/db exposes all of them. Both are reachable only " +
  "from worker/db and the stores in worker/domain: reading a table straight from a " +
  "route or an MCP tool bypasses the domain rules and the audit trail. `createDb` " +
  "from worker/db is allowed — hand it to a store. Ask the store for the data (add " +
  "a list/get method to worker/domain) and map it here.";

const DOMAIN_STAYS_NODE_PURE =
  "worker/domain is the layer every transport calls, so it may not import " +
  "worker/routes, worker/index, worker/mcp or worker/auth: those pull in Hono, " +
  "better-auth and the Cloudflare bindings, and the pure rules in this folder " +
  "must stay unit-testable in node (worker/**/*.test.ts). Move the shared value " +
  "into worker/domain, or pass it in from the caller as a parameter.";

const SPA_SHARES_RULES_ONLY =
  "The SPA may import only the pure rule modules in worker/domain, through " +
  "their src/lib re-exports: auth-errors, catalog-fields, catalog-rules, " +
  "edition-link-rules, member-fields, member-rules, numerator-rules, " +
  "password-rules, wire. Anything else under worker/ drags D1, Drizzle or " +
  "Hono into the browser bundle and the SPA build breaks. Put the shared logic " +
  "in src/lib instead — and if a new rule module genuinely belongs to both " +
  "sides, add it to this allowlist deliberately in eslint.config.js.";

export default [
  {
    ignores: [
      "dist/**",
      "node_modules/**",
      "drizzle/**",
      ".wrangler/**",
      "worker-configuration.d.ts",
    ],
  },
  {
    files: ["worker/**/*.ts", "src/**/*.ts", "src/**/*.tsx"],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    plugins: {
      "@typescript-eslint": tseslint.plugin,
      "react-hooks": reactHooks,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      // The app loads its data in an effect on mount and follows a media query
      // there; the compiler rule refuses any setState in an effect body.
      "react-hooks/set-state-in-effect": "off",
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-floating-promises": "error",
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
    },
  },
  {
    // Transport: Hono handlers and MCP tool registrations. `createDb` from
    // worker/db is allowed — handing the handle to a store is the point — but
    // a table, the `schema` map of every table, or a query builder is not.
    files: ["worker/routes/**/*.ts", "worker/mcp/**/*.ts", "worker/index.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            // Named imports only, so `createDb` stays available.
            { name: "../db", importNames: ["schema"], message: NO_SCHEMA_IN_TRANSPORT },
            { name: "./db", importNames: ["schema"], message: NO_SCHEMA_IN_TRANSPORT },
          ],
          patterns: [
            { regex: "^drizzle-orm($|/)", message: NO_DATA_LAYER },
            { regex: "(?:^|/)db/(?:auth-schema|schema)$", message: NO_SCHEMA_IN_TRANSPORT },
          ],
        },
      ],
    },
  },
  {
    // The domain layer calls nothing above it. `../env` and `../types` stay
    // allowed: `access.ts` reads config values, and both are type-only.
    files: ["worker/domain/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            { regex: "(?:^|/)routes(?:$|/)", message: DOMAIN_STAYS_NODE_PURE },
            { regex: "(?:^|/)mcp(?:$|/)", message: DOMAIN_STAYS_NODE_PURE },
            { regex: "^(?:\\.{1,2}/)+index$", message: DOMAIN_STAYS_NODE_PURE },
            { regex: "^(?:\\.{1,2}/)+auth$", message: DOMAIN_STAYS_NODE_PURE },
          ],
        },
      ],
    },
  },
  {
    // The SPA/Worker seam. The allowed names are exactly the modules
    // tsconfig.app.json compiles and src/lib re-exports. The anchor is the
    // whole specifier, so a Vite modifier (`...member-rules?raw`) misses the
    // allowlist and is caught like any other worker import.
    files: ["src/**/*.ts", "src/**/*.tsx"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex:
                "(?:^|[/@])worker/(?!domain/(?:auth-errors|catalog-fields|catalog-rules|edition-link-rules|member-fields|member-rules|numerator-rules|password-rules|wire)$)",
              message: SPA_SHARES_RULES_ONLY,
            },
          ],
        },
      ],
    },
  },
];
