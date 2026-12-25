// ESLint 扁平設定（flat config, ESLint 9）
// 紅線 2：禁止在元件硬編碼顏色（#hex / rgb() / hsl()）
// 紅線 3：禁止 Framer Motion 使用 linear 緩動曲線
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import globals from 'globals';

/** 顏色樣式偵測：#rgb / #rgba / #rrggbb / #rrggbbaa，以及 rgb() / rgba() / hsl() / hsla() */
const COLOR_PATTERN =
  /#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})(?![0-9a-fA-F])|\b(?:rgb|rgba|hsl|hsla)\s*\(/i;

const noHardcodedColor = {
  meta: {
    type: 'problem',
    docs: { description: '紅線 2：禁止硬編碼顏色，須使用 packages/design-tokens 語意代幣' },
    schema: [],
    messages: {
      noHardcodedColor:
        "紅線 2：禁止硬編碼顏色「{{value}}」，請改用 packages/design-tokens 的語意代幣（60-30-10 色系）。",
    },
  },
  create(context) {
    function report(node, value) {
      context.report({ node, messageId: 'noHardcodedColor', data: { value: String(value).slice(0, 60) } });
    }
    return {
      Literal(node) {
        if (typeof node.value === 'string' && COLOR_PATTERN.test(node.value)) {
          report(node, node.value);
        }
      },
      TemplateElement(node) {
        if (typeof node.value.raw === 'string' && COLOR_PATTERN.test(node.value.raw)) {
          report(node, node.value.raw);
        }
      },
    };
  },
};

const noLinearEasing = {
  meta: {
    type: 'problem',
    docs: { description: '紅線 3：禁止 linear 緩動，須使用 Framer Motion SPRING_DEFAULT' },
    schema: [],
    messages: {
      noLinearEasing:
        "紅線 3：禁止 linear 緩動曲線，請改用 SPRING_DEFAULT = { type: 'spring', stiffness: 120, damping: 20 }。",
    },
  },
  create(context) {
    return {
      Property(node) {
        const key = node.key;
        const name =
          key.type === 'Identifier' ? key.name : key.type === 'Literal' ? String(key.value) : null;
        if (name !== 'ease' && name !== 'transition') return;
        const value = node.value;
        if (value.type === 'Literal' && value.value === 'linear') {
          context.report({ node: value, messageId: 'noLinearEasing' });
        }
      },
    };
  },
};

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/build/**',
      '**/coverage/**',
      '**/.turbo/**',
      '**/test-results/**',
      '**/playwright-report/**',
      '**/scripts/m7b6-verify/.cache/**',
      '**/scripts/m7b6-verify/.data/**',
      '**/scripts/m7b6-verify/.out/**',
      '**/*.tsbuildinfo',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx,mts,cts}'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'module',
      globals: { ...globals.node, ...globals.browser },
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/no-explicit-any': 'warn',
      'no-unused-vars': 'off',
    },
  },
  {
    files: ['**/*.{js,mjs,cjs}'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'module',
      globals: { ...globals.node },
    },
    rules: {
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    },
  },
  {
    files: ['tests/load/**/*.js'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'module',
      globals: { __ENV: 'readonly', __VU: 'readonly', __ITER: 'readonly' },
    },
  },
  {
    // 視覺紅線僅套用於 UI 層；packages/design-tokens 為唯一允許定義色碼的位置。
    files: ['apps/**/*.{ts,tsx}', 'packages/ui/**/*.{ts,tsx}'],
    ignores: ['packages/design-tokens/**'],
    plugins: {
      comclass: { rules: { 'no-hardcoded-color': noHardcodedColor, 'no-linear-easing': noLinearEasing } },
    },
    rules: {
      'comclass/no-hardcoded-color': 'error',
      'comclass/no-linear-easing': 'error',
    },
  },
);
