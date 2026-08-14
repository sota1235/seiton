import coreWebVitals from "eslint-config-next/core-web-vitals";
import typescript from "eslint-config-next/typescript";
import playwright from "eslint-plugin-playwright";
import storybook from "eslint-plugin-storybook";

/** @type {import('eslint').Linter.Config[]} */
export default [
  ...coreWebVitals,
  ...typescript,
  ...storybook.configs["flat/recommended"],
  {
    files: ["**/*.test.ts", "**/*.test.tsx"],
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
    },
  },
  {
    files: ["**/*.stories.ts", "**/*.stories.tsx"],
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
    },
  },
  // E2E テストは Playwright 公式のベストプラクティスを lint で強制する
  // （web-first assertion の徹底、固定待機・ElementHandle の禁止、.only の混入防止等）
  {
    ...playwright.configs["flat/recommended"],
    files: ["e2e/**/*.ts"],
    rules: {
      ...playwright.configs["flat/recommended"].rules,
      "playwright/no-skipped-test": "error",
    },
  },
];
