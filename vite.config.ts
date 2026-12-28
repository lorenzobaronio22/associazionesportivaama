import { defineConfig } from "vite-plus";
import reactHooks from "eslint-plugin-react-hooks";

const NO_DATA_LAYER =
  "Transport handlers call domain stores; do not bypass rules and audit writes with direct Drizzle queries.";
const NO_SCHEMA = "Table definitions are for database and domain stores, not REST/MCP handlers.";
const DOMAIN_BOUNDARY =
  "Domain code must not import REST handlers, MCP transports or auth initialization.";
const SPA_SHARES_RULES_ONLY =
  "The SPA may import only pure domain rule modules through src/lib re-exports. Never import D1, Drizzle, Hono or auth handlers into the browser; extend the allowlist deliberately in the root vite.config.ts.";
const sourceFiles = [
  "api/worker/**/*.ts",
  "api/src/**/*.ts",
  "api/forms/src/**/*.ts",
  "gest/src/**/*.ts",
  "gest/src/**/*.tsx",
];
const hookRules = Object.fromEntries(
  Object.entries(reactHooks.configs.recommended.rules).map(([name, rule]) => [
    name.replace("react-hooks/", "react-hooks-js/"),
    rule,
  ]),
);

export default defineConfig({
  // Verification inspects Git, generated types and D1; deployments have side
  // effects. Start uncached everywhere rather than infer unsafe inputs.
  run: { cache: false },
  lint: {
    plugins: ["typescript"],
    jsPlugins: [
      "./tooling/import-boundaries.mjs",
      { name: "react-hooks-js", specifier: "eslint-plugin-react-hooks" },
    ],
    // Match the previous explicit rule set, not Oxlint's extra defaults.
    categories: { correctness: "off" },
    options: { typeAware: true, typeCheck: false },
    ignorePatterns: [
      "**/node_modules/**",
      "**/dist/**",
      "**/.wrangler/**",
      ".verification/**",
      "api/drizzle/**",
      "api/worker-configuration.d.ts",
    ],
    rules: { "vite-plus/vitest-matcher-types": "off" },
    overrides: [
      {
        files: sourceFiles,
        rules: {
          "typescript/no-explicit-any": "error",
          "typescript/no-floating-promises": "error",
          "typescript/no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
        },
      },
      {
        files: ["api/worker/routes/**/*.ts", "api/worker/mcp/**/*.ts", "api/worker/index.ts"],
        rules: {
          "ama-boundaries/no-restricted-imports": [
            "error",
            {
              paths: [
                { name: "../db", importNames: ["schema"], message: NO_SCHEMA },
                { name: "./db", importNames: ["schema"], message: NO_SCHEMA },
              ],
              patterns: [
                { regex: "^drizzle-orm($|/)", message: NO_DATA_LAYER },
                { regex: "(?:^|/)db/(?:auth-schema|schema)$", message: NO_SCHEMA },
              ],
            },
          ],
        },
      },
      {
        files: ["api/worker/domain/**/*.ts"],
        rules: {
          "ama-boundaries/no-restricted-imports": [
            "error",
            {
              patterns: [
                { regex: "(?:^|/)routes(?:$|/)", message: DOMAIN_BOUNDARY },
                { regex: "(?:^|/)mcp(?:$|/)", message: DOMAIN_BOUNDARY },
                { regex: "^(?:\\.{1,2}/)+index$", message: DOMAIN_BOUNDARY },
                { regex: "^(?:\\.{1,2}/)+auth$", message: DOMAIN_BOUNDARY },
              ],
            },
          ],
        },
      },
      {
        files: ["gest/src/**/*.ts", "gest/src/**/*.tsx"],
        rules: {
          ...hookRules,
          "react-hooks-js/set-state-in-effect": "off",
          "ama-boundaries/no-restricted-imports": [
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
    ],
  },
  fmt: {
    semi: true,
    singleQuote: false,
    ignorePatterns: [
      "**/node_modules/**",
      "**/dist/**",
      "**/.wrangler/**",
      ".verification/**",
      "**/.env*",
      "**/.dev.vars*",
      "**/backups/**",
      "**/public/**",
      "**/package-lock.json",
      "api/drizzle/**",
      "api/forms/migrations/**",
      "api/worker-configuration.d.ts",
      "gest/.agents/**",
      "gest/.claude/**",
      "gest/.cursor/**",
      "api/docs/**",
      "gest/docs/**",
    ],
  },
});
