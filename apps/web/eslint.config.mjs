import coreWebVitals from "eslint-config-next/core-web-vitals";
import typescript from "eslint-config-next/typescript";
import playwright from "eslint-plugin-playwright";
import storybook from "eslint-plugin-storybook";

// 画面の見た目を共通部品と色のトークンにそろえるためのルール（docs/guides/design-system.md）。
// 既存の違反は eslint-suppressions.json に件数で記録してあり、増えると lint が失敗する
const RAW_COLOR =
  "(^|[\\s:])!?(bg|text|border(-[trblxyse])?|ring(-offset)?|divide|outline|accent|fill|stroke|placeholder|from|via|to|shadow|decoration|caret)-(\\[(#|rgb|hsl|oklch)|white|black|(slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\\d)";
const RAW_COLOR_MESSAGE =
  "色は役割の名前のトークン（text-muted-foreground・bg-danger-subtle など）で指定してください。docs/guides/design-system.md を参照。";
const DESIGN_TOKEN_RULES = [
  { selector: `Literal[value=/${RAW_COLOR}/]`, message: RAW_COLOR_MESSAGE },
  { selector: `TemplateElement[value.raw=/${RAW_COLOR}/]`, message: RAW_COLOR_MESSAGE },
];
const SHARED_COMPONENT_RULES = [
  {
    selector: "JSXOpeningElement[name.name='button']",
    message: "<button> の代わりに components/ui/button の Button / IconButton を使ってください。",
  },
  {
    selector: "JSXOpeningElement[name.name=/^(select|textarea)$/]",
    message: "components/ui/field の Select / Textarea を使ってください。",
  },
  {
    selector:
      "JSXOpeningElement[name.name='input']:not(:has(JSXAttribute[name.name='type'] > Literal[value=/^(checkbox|radio|file|hidden)$/]))",
    message: "components/ui/field の Input を使ってください。",
  },
];
// 更新系の DB 操作はサービス層に集約する（docs/guides/testing.md）。Route で直接書くと、
// サービス層が行う組織の検証と監査ログの記録が抜ける。既存の違反は eslint-suppressions.json に記録してある
const ROUTE_DB_WRITE_RULE = {
  selector:
    "CallExpression[callee.object.name=/^(db|tx)$/][callee.property.name=/^(insert|update|delete|transaction)$/]",
  message:
    "Route Handler から DB を直接更新せず、packages/db/src/services/ の関数を通してください。docs/guides/testing.md を参照。",
};
// JSON でないボディで例外になり、400 ではなく 500 を返すのを防ぐ
const ROUTE_JSON_BODY_RULE = {
  selector: "AwaitExpression > CallExpression[callee.object.name=/^req(uest)?$/][callee.property.name='json']",
  message: "withAuth の body でスキーマを宣言するか、lib/api-route の readJsonBody で読んでください。",
};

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
  {
    files: ["src/**/*.tsx"],
    ignores: ["src/**/*.test.tsx", "src/**/*.stories.tsx", "src/components/ui/**"],
    rules: {
      "no-restricted-syntax": ["error", ...DESIGN_TOKEN_RULES, ...SHARED_COMPONENT_RULES],
    },
  },
  {
    files: ["src/**/*.ts", "src/components/ui/**/*.tsx"],
    ignores: ["src/**/*.test.ts", "src/**/*.test.tsx", "src/**/*.stories.tsx"],
    rules: {
      "no-restricted-syntax": ["error", ...DESIGN_TOKEN_RULES],
    },
  },
  {
    files: ["src/app/api/**/route.ts"],
    rules: {
      "no-restricted-syntax": ["error", ...DESIGN_TOKEN_RULES, ROUTE_DB_WRITE_RULE, ROUTE_JSON_BODY_RULE],
    },
  },
  // E2E テストは Playwright 公式のベストプラクティスを lint で強制する
  // （web-first assertion の徹底、固定待機・ElementHandle の禁止、.only の混入防止等）
  {
    ...playwright.configs["flat/recommended"],
    files: ["e2e/**/*.ts", "e2e-demo/**/*.ts"],
    rules: {
      ...playwright.configs["flat/recommended"].rules,
      "playwright/no-skipped-test": "error",
    },
  },
];
