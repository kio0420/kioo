/** 線上引用中研院人社中心 GIS 專題中心的圖磚（CC BY-NC），不下載、不打包。 */
export interface OldMap {
  id: string;
  name: string;
  year: number;
  format: 'jpg' | 'png';
  minzoom: number;
  maxzoom: number;
  bounds: [number, number, number, number];
}

const BOUNDS: OldMap['bounds'] = [119.3, 21.8, 122.1, 25.35];
/** 依年代排列。可用範圍與挑選理由見 docs/OLD_MAPS.md。 */
export const OLD_MAPS: readonly OldMap[] = [
  { id: 'JM200K_1897', name: '假製二十萬分一圖', year: 1897, format: 'png', minzoom: 7, maxzoom: 14, bounds: BOUNDS },
  { id: 'JM20K_1904', name: '臺灣堡圖（明治版）', year: 1904, format: 'jpg', minzoom: 7, maxzoom: 15, bounds: BOUNDS },
  { id: 'JM20K_1921', name: '臺灣堡圖（大正版）', year: 1921, format: 'jpg', minzoom: 7, maxzoom: 15, bounds: BOUNDS },
  { id: 'JM200K_1932', name: '二十萬分一帝國圖', year: 1932, format: 'png', minzoom: 7, maxzoom: 15, bounds: BOUNDS },
  { id: 'TM100K_1953', name: '臺灣省交通圖', year: 1953, format: 'png', minzoom: 7, maxzoom: 14, bounds: BOUNDS },
  { id: 'TM50K_1956', name: '臺灣地形圖', year: 1956, format: 'jpg', minzoom: 7, maxzoom: 15, bounds: BOUNDS },
  { id: 'TM500K_1978', name: '主要公路編號路線圖', year: 1978, format: 'png', minzoom: 7, maxzoom: 13, bounds: BOUNDS },
  { id: 'TM100K_1984', name: '臺灣省交通圖', year: 1984, format: 'png', minzoom: 7, maxzoom: 15, bounds: BOUNDS },
  { id: 'TM25K_1989', name: '經建1版地形圖', year: 1989, format: 'jpg', minzoom: 7, maxzoom: 15, bounds: BOUNDS },
  { id: 'TM25K_2001', name: '經建3版地形圖', year: 2001, format: 'jpg', minzoom: 7, maxzoom: 15, bounds: BOUNDS },
];

export const tileUrl = (m: OldMap) =>
  `https://gis.sinica.edu.tw/tileserver/file-exists.php?img=${m.id}-${m.format}-{z}-{x}-{y}`;
