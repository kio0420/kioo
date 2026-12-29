import {
  Map as GlMap,
  Marker,
  NavigationControl,
  setWorkerUrl,
  type GeoJSONSource,
  type LngLatBoundsLike,
  type StyleSpecification,
} from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { AtlasSegment, Basemap } from './data';
import { h } from './dom';
import { layerOf, segmentLabel, type View } from './model';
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
  // 顏色分運具；高鐵另加白心雙線、捷運與公路較細，不單靠顏色
  const modeColor = ['match', ['get', 'mode'], 'metro', color('metro'), 'road', color('road'), color('rail')];
  const isHsr = ['==', ['get', 'mode'], 'hsr'];
  const lineWidth = (['interpolate', ['linear'], ['zoom'], ...[[6, 0.7], [9, 1], [14, 2]].flatMap(([z, k]) =>
    [z, ['match', ['get', 'mode'], 'metro', 2.8 * k!, 'road', 2.2 * k!, 4 * k!]])]);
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
): AtlasMap | null {
  if (!document.createElement('canvas').getContext('webgl2')) return null;
  let view = initial;
  let gone = false;
  const padding = (n: number) => ({ top: n, left: n, right: n, bottom: n + covered() });
  let map: GlMap;
  try {
    map = new GlMap({
      container,
      style: style(basemap, lines(segments, view)),
      bounds: boundsOf(segments),
      fitBoundsOptions: { padding: padding(28) },
      maxBounds: [117, 20.5, 125, 26.8],
      maxZoom: 14,
      dragRotate: false,
      pitchWithRotate: false,
      attributionControl: false,
    });
  } catch {
    return null;
  }
  map.touchZoomRotate.disableRotation();
  map.addControl(new NavigationControl({ showCompass: false }), 'top-left');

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
      new Marker({ element: el }).setLngLat(s.coords[Math.floor(s.coords.length / 2)]!).addTo(map);
      return { el, s };
    });

  function refresh() {
    (map.getSource('lines') as GeoJSONSource | undefined)?.setData(lines(segments, view));
    for (const { el, s } of flags) {
      const now = status(s, view.year);
      el.hidden = view.hide.includes(layerOf(s)) || !now.disputed || now.status === 'not_yet' || (now.status === 'gone' && !gone);
    }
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
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    map.setStyle(style(basemap, lines(segments, view)), { diff: false });
  });

  return {
    update(next) {
      view = next;
      refresh();
    },
    showGone(on) {
      gone = on;
      if (map.getLayer('gone')) applyGone();
      refresh();
    },
    focus(next) {
      const picked = segments.filter((s) => (next.seg ? s.id === next.seg : !next.line || s.line_id === next.line));
      map.fitBounds(boundsOf(picked), { padding: padding(next.line ? 44 : 28), maxZoom: 11.5 });
    },
  };
}
