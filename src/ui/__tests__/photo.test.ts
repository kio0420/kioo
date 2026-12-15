import { describe, expect, it } from 'vitest';
import figuresJson from '../../../data/figures.json';
import { photoPage, photoUrl } from '../photo';

describe('figure photos', () => {
  it('builds Commons addresses with spaces as underscores and the rest encoded', () => {
    expect(photoUrl('Nelson Mandela 1994.jpg')).toBe('https://commons.wikimedia.org/wiki/Special:FilePath/Nelson_Mandela_1994.jpg?width=96');
    expect(photoUrl('A (b).jpg', 200)).toBe('https://commons.wikimedia.org/wiki/Special:FilePath/A_(b).jpg?width=200');
    expect(photoPage('孙中山肖像.jpg')).toBe('https://commons.wikimedia.org/wiki/File:' + encodeURIComponent('孙中山肖像.jpg'));
  });

  it('gives every figure a photo', () => {
    const missing = figuresJson.figures.filter((f: { photo?: string }) => !f.photo).map((f: { id: string }) => f.id);
    expect(missing).toEqual([]);
  });
});
