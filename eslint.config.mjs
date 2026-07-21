import eslint from "@eslint/js";
import globals from "globals";
import obsidianmd from "eslint-plugin-obsidianmd";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["main.js", "coverage/**", "node_modules/**", "*.mjs"] },
  eslint.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  ...tseslint.configs.stylisticTypeChecked,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
      globals: { ...globals.browser, ...globals.node }
    },
    rules: {
      "@typescript-eslint/consistent-type-definitions": ["error", "interface"],
      "@typescript-eslint/no-floating-promises": "error",
      "@typescript-eslint/no-misused-promises": "error",
      "@typescript-eslint/restrict-template-expressions": ["error", { "allowNumber": true }],
      "@typescript-eslint/no-confusing-void-expression": "off"
    }
  },
  {
    files: ["src/**/*.ts"],
    plugins: { obsidianmd },
    rules: { ...obsidianmd.configs.recommended }
  },
  {
    files: ["src/settings-tab.ts", "src/main.ts", "src/translation-view.ts"],
    rules: {
      "@typescript-eslint/no-deprecated": "off"
    }
  }
);
