import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // 相對路徑，GitHub Pages 子資料夾可直接用
  base: './',
  // 核心與內容在上一層（route-politics-sim/core、content），網頁直接引用同一份
  server: { fs: { allow: ['..'] } },
  test: { environment: 'node', include: ['tests/**/*.test.{ts,tsx}'] },
});
