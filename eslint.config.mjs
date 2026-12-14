import tseslint from 'typescript-eslint';
import obsidianmd from 'eslint-plugin-obsidianmd';
import globals from 'globals';

export default tseslint.config(
  { ignores: ['main.js', 'node_modules/**', 'docs/**'] },
  ...obsidianmd.configs.recommended,
  {
    // eslint-plugin-obsidianmd's recommended config pulls in typed typescript-eslint
    // rules but doesn't wire up type information itself — do that here.
    files: ['**/*.ts'],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
  },
  { files: ['src/**/*.ts'], languageOptions: { globals: { ...globals.browser } } },
  {
    // Off in obsidianmd's recommended config since 0.5.0; Obsidian's plugin guidelines require sentence case in UI text.
    files: ['src/**/*.ts'],
    rules: { 'obsidianmd/ui/sentence-case': 'error' },
  },
  {
    // The main document is attached explicitly; pop-out windows are attached separately.
    files: ['src/main.ts'],
    rules: { 'obsidianmd/prefer-active-doc': 'off' },
  },
  {
    // Config files and tests run under Node, never inside Obsidian on mobile.
    files: ['test/**/*.ts', '*.config.*', '*.mjs'],
    languageOptions: { globals: { ...globals.node } },
    rules: { 'obsidianmd/no-nodejs-modules': 'off' },
  },
  {
    // The tab is dynamic (custom-kind list, detection-driven placeholders), which the
    // declarative settings renderer cannot express, so it overrides the deprecated display().
    files: ['src/settings/tab.ts'],
    rules: { '@typescript-eslint/no-deprecated': 'off', 'obsidianmd/settings-tab/prefer-setting-definitions': 'off' },
  },
  {
    // Tests polyfill Obsidian's DOM helpers on top of jsdom, so they must use the raw DOM API.
    files: ['test/**/*.ts'],
    rules: { 'obsidianmd/prefer-create-el': 'off' },
  },
  {
    // The mock stands in for `obsidian` under vitest, so it is the one place that may import
    // `moment` directly. It gets the copy that the `obsidian` package depends on, which
    // package.json does not list because Obsidian's directory review may reject it there.
    files: ['test/mocks/obsidian.ts'],
    rules: { '@typescript-eslint/no-restricted-imports': 'off', 'import/no-extraneous-dependencies': 'off' },
  },
);
