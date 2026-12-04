// Conventional Commits: <type>(<scope>): <description> (rules.md §7.1)
const config = {
  extends: ["@commitlint/config-conventional"],
  rules: {
    "type-enum": [2, "always", ["feat", "fix", "contracts", "api", "ui", "test", "docs", "chore"]],
    "scope-empty": [2, "never"],
    "subject-case": [0],
  },
};

export default config;
