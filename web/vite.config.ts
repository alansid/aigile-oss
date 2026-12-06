import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const dir = (path: string) => fileURLToPath(new URL(path, import.meta.url));

// public/ 原樣複製到 dist/（伺服器也 import 的純函式、接入腳本、字典照舊用固定網址）；index.html 由 web/ 覆蓋
export default defineConfig({
  root: dir('.'),
  publicDir: dir('../public'),
  plugins: [react()],
  build: { outDir: dir('../dist'), emptyOutDir: true },
});
