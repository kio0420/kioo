import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { memorySource } from '../src/io/source';

export const FIXTURE = resolve(import.meta.dirname, 'fixtures/mini-mod');

export function fixtureFiles(root = FIXTURE): Map<string, Uint8Array> {
  const out = new Map<string, Uint8Array>();
  const walk = (d: string) => {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      else if (n !== 'README.md') out.set(relative(root, p).split('\\').join('/'), new Uint8Array(readFileSync(p)));
    }
  };
  walk(root);
  return out;
}

export const fixtureSource = () => memorySource(fixtureFiles());
