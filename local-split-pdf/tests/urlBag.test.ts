import { describe, expect, it, vi } from 'vitest';
import { UrlBag } from '../src/hooks/urlBag.ts';

describe('UrlBag', () => {
  it('建立的 Blob URL 全部會被 revoke', () => {
    const revoke = vi.spyOn(URL, 'revokeObjectURL');
    const bag = new UrlBag();
    const a = bag.create(new Uint8Array([1]), 'application/pdf');
    const b = bag.create(new Uint8Array([2]), 'application/zip');
    expect(a).toMatch(/^blob:/);
    expect(bag.size).toBe(2);
    bag.revokeAll();
    expect(revoke).toHaveBeenCalledWith(a);
    expect(revoke).toHaveBeenCalledWith(b);
    expect(bag.size).toBe(0);
    bag.revokeAll();
    expect(revoke).toHaveBeenCalledTimes(2);
    revoke.mockRestore();
  });
});
