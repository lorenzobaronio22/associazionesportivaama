import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

/**
 * Only the rules this project actually wants: dead code, stray promises and
 * React hook usage. Formatting is not a lint concern here.
 */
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
];
