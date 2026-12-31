import {
  Map as GlMap,
  Marker,
  NavigationControl,
  setWorkerUrl,
  type GeoJSONSource,
  type LngLatBoundsLike,
  type RasterTileSource,
  type StyleSpecification,
} from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { AtlasSegment, Basemap } from './data';
import { h } from './dom';
import { layerOf, segmentLabel, type View } from './model';
import { OLD_MAPS, tileUrl } from './oldmaps';
import { status } from './status';

setWorkerUrl(workerUrl);

type Features = Parameters<GeoJSONSource['setData']>[0];

const HIT = ['planned', 'construction', 'gone', 'suspended', 'operating', 'operating-c', 'hsr'];

const boundsOf = (segments: readonly AtlasSegment[]): LngLatBoundsLike => {
  const xs = segments.flatMap((s) => s.coords.map((c) => c[0]));
  const ys = segments.flatMap((s) => s.coords.map((c) => c[1]));
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
};

function lines(segments: readonly AtlasSegment[], view: View): Features {
  return {
    type: 'FeatureCollection',
    features: segments.filter((s) => !view.hide.includes(layerOf(s))).map((s) => ({
      type: 'Feature',
      properties: {
        id: s.id,
        grade: s.geometry_grade,
        mode: layerOf(s),
        status: status(s, view.year).status,
        selected: view.seg ? s.id === view.seg : s.line_id === view.line,
      },
      geometry: { type: 'LineString', coordinates: s.coords },
    })),
  };
}

function style(basemap: Basemap, data: Features): StyleSpecification {
  const css = getComputedStyle(document.documentElement);
  const color = (name: string) => css.getPropertyValue(`--${name}`).trim();
  const is = (value: string) => ['==', ['get', 'status'], value] as const;
  const width = (n: number) => ['interpolate', ['linear'], ['zoom'], 6, n * 0.7, 9, n, 14, n * 2] as const;
  const line = (id: string, filter: unknown, paint: Record<string, unknown>, round = false) => ({
    id,
    type: 'line',
    source: 'lines',
    filter,
    layout: { 'line-join': 'round', 'line-cap': round ? 'round' : 'butt', 'line-sort-key': ['match', ['get', 'mode'], 'road', 0, 1] },
    paint,
  });
  // 顏色分運具；高鐵另加白心雙線、捷運、糖鐵與公路較細，不單靠顏色
  const modeColor = ['match', ['get', 'mode'], 'metro', color('metro'), 'sugar', color('sugar'), 'road', color('road'), color('rail')];
  const isHsr = ['==', ['get', 'mode'], 'hsr'];
  const lineWidth = (['interpolate', ['linear'], ['zoom'], ...[[6, 0.7], [9, 1], [14, 2]].flatMap(([z, k]) =>
    [z, ['match', ['get', 'mode'], 'metro', 2.8 * k!, 'sugar', 2.8 * k!, 'road', 2.2 * k!, 4 * k!]])]);
  const shown = ['any', is('operating'), is('suspended')];
  return {
    version: 8,
    sources: {
      land: { type: 'geojson', data: { type: 'FeatureCollection', features: basemap.features.filter((f) => f.properties.kind === 'land') } },
      lines: { type: 'geojson', data, tolerance: 0.1 },
    },
    layers: [
      { id: 'sea', type: 'background', paint: { 'background-color': color('sea') } },
      { id: 'land', type: 'fill', source: 'land', paint: { 'fill-color': color('land') } },
      { id: 'shore', type: 'line', source: 'land', paint: { 'line-color': color('shore'), 'line-width': 1 } },
      // 黃色標示對底圖太淡，外緣加深色邊
      line('selected-edge', ['get', 'selected'], { 'line-color': color('ink'), 'line-width': width(16) }, true),
      line('selected', ['get', 'selected'], { 'line-color': color('mark'), 'line-width': width(13) }, true),
      line('gone', is('gone'), { 'line-color': color('gone'), 'line-width': width(2), 'line-dasharray': [4, 2] }),
      line('planned', is('planned'), { 'line-color': color('ink'), 'line-width': width(2.5), 'line-dasharray': [0, 2.4] }, true),
      line('construction', is('under_construction'), { 'line-color': color('build'), 'line-width': width(3.5), 'line-dasharray': [0.8, 0.8] }),
      line('casing', shown, { 'line-color': color('land'), 'line-width': width(6.5) }, true),
      line('suspended', is('suspended'), { 'line-color': color('gone'), 'line-width': width(4) }, true),
      line('hsr', ['all', is('operating'), isHsr], { 'line-color': color('hsr'), 'line-width': width(5) }, true),
      line('hsr-core', ['all', is('operating'), isHsr], { 'line-color': color('land'), 'line-width': width(1.6) }, true),
      line('operating', ['all', is('operating'), ['!=', ['get', 'grade'], 'C'], ['!', isHsr]], { 'line-color': modeColor, 'line-width': lineWidth }, true),
      line('operating-c', ['all', is('operating'), ['==', ['get', 'grade'], 'C']], { 'line-color': modeColor, 'line-width': lineWidth, 'line-dasharray': [2.4, 1] }),
    ],
  } as unknown as StyleSpecification;
}

export interface AtlasMap {
  update(view: View): void;
  showGone(on: boolean): void;
  focus(view: View): void;
  /** 比較模式的分隔線位置，0–1 */
  split(part: number): void;
}

const HANDLE = 44; // 與 style.css 的分隔線把手同寬，裁切線才會對齊
const OLD_WAIT_MS = 12000;
const OLD_MAX_FAILS = 4;

interface Pane {
  map: GlMap;
  view(): View;
  refresh(): void;
  old(): void;
  clipFlags(): void;
}

/** 瀏覽器不支援 WebGL2 時回傳 null，時間軸與檔案面板仍可使用。 */
export function createMap(
  container: HTMLElement,
  segments: readonly AtlasSegment[],
  basemap: Basemap,
  initial: View,
  onPick: (id: string) => void,
  /** 地圖底部被抽屜蓋住的高度 */
  covered: () => number,
  /** 老地圖讀不到，呼叫端應把它關掉 */
  onOldFail: () => void,
  /** 第二張地圖開不起來，呼叫端應關掉比較 */
  onCompareFail: () => void,
): AtlasMap | null {
  if (!document.createElement('canvas').getContext('webgl2')) return null;
  let view = initial;
  let gone = false;
  let part = 0.5;
  const padding = (n: number) => ({ top: n, left: n, right: n, bottom: n + covered() });

  // 老地圖只要開啟後成功過一張，之後的個別失敗一律忽略
  let watch: { id: string; ok: boolean; fails: number; timer: number } | null = null;
  function giveUp() {
    clearTimeout(watch!.timer);
    watch = null;
    onOldFail();
  }
  function expire() {
    if (!watch || watch.ok) return;
    // 背景分頁不會畫地圖，也就不會要圖磚
    if (document.hidden) watch.timer = window.setTimeout(expire, OLD_WAIT_MS);
    else giveUp();
  }
  function watchOld() {
    if (view.map === (watch?.id ?? null)) return;
    clearTimeout(watch?.timer);
    watch = view.map ? { id: view.map, ok: false, fails: 0, timer: window.setTimeout(expire, OLD_WAIT_MS) } : null;
  }

  function createPane(box: HTMLElement, current: () => View, side: 'left' | 'right', camera: object): Pane {
    const map = new GlMap({
      container: box,
      style: style(basemap, lines(segments, current())),
      ...camera,
      maxBounds: [117, 20.5, 125, 26.8],
      maxZoom: 14,
      dragRotate: false,
      pitchWithRotate: false,
      attributionControl: false,
      locale: { 'Map.Title': '地圖，用方向鍵平移、加減鍵縮放', 'NavigationControl.ZoomIn': '放大', 'NavigationControl.ZoomOut': '縮小' },
    });
    map.touchZoomRotate.disableRotation();

    function old() {
      if (!map.getLayer('selected')) return; // 樣式還沒好，style.load 會再呼叫
      const now = current();
      const picked = OLD_MAPS.find((m) => m.id === now.map);
      const source = map.getSource('old') as RasterTileSource | undefined;
      if (source && (!picked || source.tiles[0] !== tileUrl(picked))) {
        map.removeLayer('old');
        map.removeSource('old');
      }
      if (!picked) return;
      if (!map.getSource('old')) {
        const { format: _, id: __, name: ___, year: ____, ...range } = picked;
        map.addSource('old', { type: 'raster', tiles: [tileUrl(picked)], tileSize: 256, ...range });
        map.addLayer({ id: 'old', type: 'raster', source: 'old' }, 'selected-edge');
      }
      map.setPaintProperty('old', 'raster-opacity', now.alpha / 100);
    }
    map.on('data', (e) => {
      const { sourceId, tile } = e as { sourceId?: string; tile?: { state: string } };
      if (sourceId === 'old' && tile?.state === 'loaded' && watch) {
        watch.ok = true;
        clearTimeout(watch.timer);
      }
    });
    map.on('error', (e) => {
      if ((e as { sourceId?: string }).sourceId !== 'old') console.error(e.error);
      else if (watch && !watch.ok && ++watch.fails >= OLD_MAX_FAILS) giveUp();
    });

    const applyGone = () => map.setLayoutProperty('gone', 'visibility', gone ? 'visible' : 'none');
    map.on('style.load', () => {
      applyGone();
      refresh();
    });

    // 地名與「年份有爭議」用 HTML 標記，不必另外載入字型檔
    const places = basemap.features
      .filter((f) => f.properties.kind === 'place')
      .map((f) => {
        const el = h('span', { class: 'place', 'aria-hidden': 'true' }, f.properties.name!);
        new Marker({ element: el, anchor: 'left', offset: [8, 0] }).setLngLat(f.geometry.coordinates as [number, number]).addTo(map);
        return { el, minzoom: f.properties.minzoom! };
      });
    const zoomPlaces = () => places.forEach((p) => (p.el.hidden = map.getZoom() < p.minzoom));
    map.on('zoom', zoomPlaces);
    zoomPlaces();

    const flags = segments
      .filter((s) => s.events.some((e) => e.claims))
      .map((s) => {
        const text = `${segmentLabel(s.id)}：這一年的狀態有爭議`;
        const el = h('button', { class: 'flag', type: 'button', title: text, 'aria-label': text }, '?');
        el.addEventListener('click', (e) => {
          e.stopPropagation();
          onPick(s.id);
        });
        const at = s.coords[Math.floor(s.coords.length / 2)]!;
        new Marker({ element: el }).setLngLat(at).addTo(map);
        return { el, s, at };
      });
    // 被另一張地圖蓋住或裁掉的按鈕，不可留在鍵盤順序裡
    function clipFlags() {
      const edge = HANDLE / 2 + (container.clientWidth - HANDLE) * part;
      for (const { el, at } of flags) {
        const hiddenSide = view.compare !== null && (map.project(at).x < edge) !== (side === 'left');
        el.style.visibility = hiddenSide ? 'hidden' : '';
      }
    }
    map.on('move', clipFlags);

    function refresh() {
      const now = current();
      (map.getSource('lines') as GeoJSONSource | undefined)?.setData(lines(segments, now));
      for (const { el, s } of flags) {
        const state = status(s, now.year);
        el.hidden = now.hide.includes(layerOf(s)) || !state.disputed || state.status === 'not_yet' || (state.status === 'gone' && !gone);
      }
      if (map.getLayer('gone')) applyGone();
      old();
      clipFlags();
    }
    refresh();

    const pick = (p: { x: number; y: number }, r: number) =>
      map.getLayer('operating') &&
      map.queryRenderedFeatures([[p.x - r, p.y - r], [p.x + r, p.y + r]], { layers: HIT }).at(0)?.properties.id;
    map.on('click', (e) => {
      const id = pick(e.point, 2) ?? pick(e.point, 14);
      if (id) onPick(id);
    });
    map.on('mousemove', (e) => {
      map.getCanvas().style.cursor = pick(e.point, 6) ? 'pointer' : '';
    });
    return { map, view: current, refresh, old, clipFlags };
  }

  // 比較時老地圖只疊在左邊
  const rightView = () => (view.compare === null ? view : { ...view, map: null });
  let main: Pane;
  try {
    main = createPane(container, rightView, 'right', { bounds: boundsOf(segments), fitBoundsOptions: { padding: padding(28) } });
  } catch {
    return null;
  }
  const map = main.map;
  map.addControl(new NavigationControl({ showCompass: false }), 'top-left');

  let left: (Pane & { box: HTMLElement }) | null = null;
  let syncing = false; // jumpTo 會同步觸發對方的 move
  const follow = (from: GlMap, to: GlMap) => {
    if (syncing) return;
    syncing = true;
    to.jumpTo({ center: from.getCenter(), zoom: from.getZoom() });
    syncing = false;
  };
  map.on('move', () => left && follow(map, left.map));

  function compare() {
    if (view.compare === null) {
      left?.map.remove();
      left?.box.remove();
      left = null;
    } else if (!left) {
      const box = h('div', { id: 'map-left', role: 'region', 'aria-label': '比較用地圖（左邊年份）' });
      container.after(box);
      try {
        const pane = createPane(box, () => ({ ...view, year: view.compare ?? view.year }), 'left',
          { center: map.getCenter(), zoom: map.getZoom() });
        pane.map.on('move', () => follow(pane.map, map));
        left = { ...pane, box };
      } catch {
        box.remove();
        queueMicrotask(onCompareFail);
      }
    }
  }
  const panes = () => (left ? [main, left] : [main]);
  watchOld();
  compare();

  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    for (const p of panes()) p.map.setStyle(style(basemap, lines(segments, p.view())), { diff: false });
  });

  return {
    update(next) {
      const onlyAlpha = (Object.keys(next) as (keyof View)[]).every((k) => k === 'alpha' || next[k] === view[k]);
      view = next;
      if (onlyAlpha) return panes().forEach((p) => p.old());
      watchOld();
      compare();
      panes().forEach((p) => p.refresh());
    },
    showGone(on) {
      gone = on;
      panes().forEach((p) => p.refresh());
    },
    focus(next) {
      const picked = segments.filter((s) => (next.seg ? s.id === next.seg : !next.line || s.line_id === next.line));
      map.fitBounds(boundsOf(picked), { padding: padding(next.line ? 44 : 28), maxZoom: 11.5 });
    },
    split(value) {
      part = value;
      panes().forEach((p) => p.clipFlags());
    },
  };
}
