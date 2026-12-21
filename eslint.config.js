import tseslint from 'typescript-eslint'
export default tseslint.config(
  { ignores: ['output/**', '**/dist/**', '**/dist-api/**', '.npm-cache/**', 'test-results/**', 'playwright-report/**', '**/.private/**'] },
  ...tseslint.configs.recommended,
)
