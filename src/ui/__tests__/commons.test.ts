import { describe, expect, it } from 'vitest';
import { commonsCandidates, commonsOriginal, commonsThumb, md5 } from '../commons';
import { flagFile } from '../flags';

describe('Commons addresses', () => {
  it('computes MD5 like RFC 1321, also for non-ASCII text', () => {
    expect(md5('')).toBe('d41d8cd98f00b204e9800998ecf8427e');
    expect(md5('abc')).toBe('900150983cd24fb0d6963f7d28e17f72');
    expect(md5('The quick brown fox jumps over the lazy dog')).toBe('9e107d9d372bb6826bd81d3542a419d6');
    expect(md5('雷震.jpg')).toBe('25bcea2b2e03ac5ebf473350a664e15f');
  });
  it('builds upload.wikimedia.org paths from the hashed file name', () => {
    expect(commonsOriginal('Flag of France.svg')).toBe('https://upload.wikimedia.org/wikipedia/commons/c/c3/Flag_of_France.svg');
    expect(commonsThumb('Flag of France.svg', 120)).toBe('https://upload.wikimedia.org/wikipedia/commons/thumb/c/c3/Flag_of_France.svg/120px-Flag_of_France.svg.png');
    expect(commonsThumb('Flag of the United Kingdom (3-5).svg', 120)).toBe('https://upload.wikimedia.org/wikipedia/commons/thumb/8/83/Flag_of_the_United_Kingdom_%283-5%29.svg/120px-Flag_of_the_United_Kingdom_%283-5%29.svg.png');
    expect(commonsThumb('Paul Samuelson.gif', 250)).toBe('https://upload.wikimedia.org/wikipedia/commons/thumb/4/4c/Paul_Samuelson.gif/250px-Paul_Samuelson.gif');
  });
  it('tries smaller thumbnails, then the original for photos only', () => {
    const c = commonsCandidates('A b.jpg', 500);
    expect(c.slice(0, 4).map((u) => /\/(\d+)px-/.exec(u)?.[1])).toEqual(['500', '500', '330', '250']);
    expect(c[1]).toBe(c[0].replace('https://upload.', 'https://thumb.'));
    expect(c[4]).toBe(commonsOriginal('A b.jpg'));
    expect(commonsCandidates('Flag of Japan.svg', 120)).toHaveLength(2);
  });
  it('gives flags only to current-era countries', () => {
    expect(flagFile('se-current')).toBe('Flag of Sweden.svg');
    expect(flagFile('se-palme')).toBeUndefined();
    expect(flagFile('xx-current')).toBeUndefined();
  });
});
