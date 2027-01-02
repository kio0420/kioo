import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  MAX_IMAGE_BYTES,
  addImages,
  clearAllImages,
  deleteImage,
  getStorageStats,
  listImages,
  reorderImages,
  updateImageMeta,
} from '../src/services/imageStorage';
import type { PromptSnapshot } from '../src/types/prompt';
import { png, tEXt } from './pngHelpers';

const file = (name: string, type: string, bytes: Uint8Array | number = 10) =>
  new File([typeof bytes === 'number' ? new Uint8Array(bytes) : (bytes as Uint8Array<ArrayBuffer>)], name, { type });

const snapshot: PromptSnapshot = {
  modelId: 'sdxl',
  selectedTokens: [{ uid: 'u1', itemId: 'li_rim_light', category: 'lighting', zhLabel: '輪廓光', enText: 'rim light', weight: 1.2, locked: true }],
  activeNegativePresetIds: ['base_quality'],
  customNegativeText: 'watermark',
  compiledPositive: '(rim light:1.2)',
  savedAt: 1,
};

beforeEach(async () => {
  await clearAllImages();
});

describe('imageStorage（IndexedDB）', () => {
  it('新增後讀得回 Blob、順序照加入先後，PNG 自動帶出生成參數', async () => {
    const r = await addImages([
      file('ref.png', 'image/png', png(tEXt('parameters', 'rim light, Steps: 30'))),
      file('look.jpg', 'image/jpeg', 50),
    ]);
    expect(r.rejected).toEqual([]);
    const all = await listImages();
    expect(all.map((x) => [x.name, x.order, x.mimeType, x.sizeBytes])).toEqual([
      ['ref.png', 0, 'image/png', r.added[0].sizeBytes],
      ['look.jpg', 1, 'image/jpeg', 50],
    ]);
    expect(all[0].embeddedMetadata).toBe('rim light, Steps: 30');
    expect(all[1].embeddedMetadata).toBeUndefined();
    expect(all[1].blob).toBeInstanceOf(Blob);
    expect((await all[1].blob.arrayBuffer()).byteLength).toBe(50);
  });
  it('拒收格式不對、太大或空的檔案，不影響其他檔案', async () => {
    const big = { name: 'big.png', type: 'image/png', size: MAX_IMAGE_BYTES + 1 } as File;
    const r = await addImages([file('a.svg', 'image/svg+xml'), big, file('empty.gif', 'image/gif', 0), file('ok.webp', 'image/webp')]);
    expect(r.rejected.map((x) => x.name)).toEqual(['a.svg', 'big.png', 'empty.gif']);
    expect(r.rejected[1].reason).toContain('20 MB');
    expect((await listImages()).map((x) => x.name)).toEqual(['ok.webp']);
  });
  it('新加的圖排在既有圖的後面', async () => {
    await addImages([file('1.png', 'image/png')]);
    await addImages([file('2.png', 'image/png')]);
    expect((await listImages()).map((x) => x.order)).toEqual([0, 1]);
  });
  it('更新備註與標籤、綁定與解除 Prompt 快照（重新開啟後仍在）', async () => {
    const [img] = (await addImages([file('a.png', 'image/png')])).added;
    await updateImageMeta(img.id, { note: '參考打光角度', tags: ['參考圖'], linkedPrompt: snapshot });
    let [saved] = await listImages();
    expect(saved).toMatchObject({ note: '參考打光角度', tags: ['參考圖'], linkedPrompt: snapshot });
    await updateImageMeta(img.id, { linkedPrompt: undefined });
    [saved] = await listImages();
    expect(saved.linkedPrompt).toBeUndefined();
    expect(saved.note).toBe('參考打光角度');
    expect(await updateImageMeta('nope', { note: 'x' })).toBeUndefined();
  });
  it('重新排序；沒列到的排後面', async () => {
    const { added } = await addImages(['a', 'b', 'c'].map((n) => file(`${n}.png`, 'image/png')));
    await reorderImages([added[2].id, added[0].id]);
    expect((await listImages()).map((x) => x.name)).toEqual(['c.png', 'a.png', 'b.png']);
  });
  it('刪除單張與清空全部，容量統計跟著變', async () => {
    const { added } = await addImages([file('a.png', 'image/png', 100), file('b.png', 'image/png', 30)]);
    expect(await getStorageStats()).toMatchObject({ count: 2, totalBytes: 130 });
    await deleteImage(added[0].id);
    expect(await getStorageStats()).toMatchObject({ count: 1, totalBytes: 30 });
    await clearAllImages();
    expect(await getStorageStats()).toMatchObject({ count: 0, totalBytes: 0 });
  });
});
