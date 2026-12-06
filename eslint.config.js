// 只檢查 React 前端（web/）；舊程式與後端不掃
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import hooks from 'eslint-plugin-react-hooks';

export default tseslint.config(
  { ignores: ['**/*', '!web/', '!web/**'] },
  {
    files: ['web/**/*.{ts,tsx}'],
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    // 不再有單一大檔：超過 1000 行（不含空行與註解）就擋，不開例外
    rules: { 'max-lines': ['error', { max: 1000, skipBlankLines: true, skipComments: true }] },
  },
  // hooks 規則只看畫面程式（e2e 的 Playwright fixture 有同名的 use）
  { files: ['web/src/**/*.{ts,tsx}'], plugins: { 'react-hooks': hooks }, rules: hooks.configs.recommended.rules },
);
