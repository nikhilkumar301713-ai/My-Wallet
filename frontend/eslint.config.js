export default [{
  files: ["src/**/*.{js,jsx}", "*.js"],
  languageOptions: { ecmaVersion: "latest", sourceType: "module", parserOptions: { ecmaFeatures: { jsx: true } } },
  rules: { "no-duplicate-imports": "error", "no-unreachable": "error", "no-dupe-keys": "error" },
}];
