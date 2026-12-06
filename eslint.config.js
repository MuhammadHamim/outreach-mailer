// Catches bugs like "Cannot access 'x' before initialization" (a variable shadowing a parameter).
// Run with: npm run lint
export default [
  { linterOptions: { reportUnusedDisableDirectives: "off" } },
  { ignores: ["dist/**", "node_modules/**", "data/**", "release/**"] },
  {
    files: ["server/**/*.js", "electron/**/*.cjs", "scripts/**/*.cjs", "src/**/*.{js,jsx}"],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: "module",
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    rules: {
      "no-use-before-define": ["error", { functions: false, classes: false, variables: false }],
      "no-shadow": ["warn", { builtinGlobals: false, hoist: "all" }],
    },
  },
];
