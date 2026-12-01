import { defineConfig } from 'vitest/config';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const pages = ['index', 'axes', 'quiz', 'result', 'method', 'credits'];
const input: Record<string, string> = {};
for (const p of pages) {
  const f = resolve(import.meta.dirname, `${p}.html`);
  if (existsSync(f)) input[p] = f;
}

export default defineConfig({
  base: './',
  build: { rolldownOptions: { input } },
  test: { include: ['src/**/*.test.ts'] },
});
