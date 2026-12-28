// Keep ESLint's exact import semantics, including the SPA allowlist lookahead.
// Native Oxlint uses Rust regexes, which cannot express that existing rule.
import { builtinRules } from "eslint/use-at-your-own-risk";

export default {
  meta: { name: "ama-boundaries" },
  rules: { "no-restricted-imports": builtinRules.get("no-restricted-imports") },
};
