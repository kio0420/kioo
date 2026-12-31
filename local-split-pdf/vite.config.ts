import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // 相對路徑，GitHub Pages 子資料夾可直接用
  base: './',
  worker: { format: 'es' },
  // LSP_CHECK=1 時多打包瀏覽器檢查頁（只給 CI 用，不會出現在正式建置）
  build: process.env.LSP_CHECK
    ? { rolldownOptions: { input: { main: 'index.html', check: 'browser-check/index.html' } } }
    : {},
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
