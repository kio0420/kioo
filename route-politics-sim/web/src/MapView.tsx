// 規劃桌的地圖：鄉鎮依所屬地區的支持度上色。劇本 A 的車站畫成圓點，劇本 B 的路線畫成折線。點候選站或路線可以選取。
import type { MapData } from './game.ts';
import { phaseName } from '../../core/sim.ts';
import type { Content, State } from '../../core/types.ts';

const shade = (support: number) => {
  // 50 = 淺灰；越高越深（支持），偏低用斜線（反對）
  const t = Math.max(0, Math.min(1, (support - 50) / 15));
  return `hsl(0 0% ${92 - t * 52}%)`;
};

export function MapView({ s, c, data, selected, onSelect }: { s: State; c: Content; data: MapData; selected: string | null; onSelect: (station: string) => void }) {
  const metro = c.scenario.kind === 'metro';
  const press = (id: string) => (e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(id); } };
  return (
    <svg className="map" viewBox={data.viewBox} role="img" aria-label={metro ? '劇本地圖：行政區依支持度上色，折線是捷運路線' : '劇本地圖：鄉鎮依支持度上色，圓點是高鐵站'}>
      <defs>
        <pattern id="oppose" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="4" stroke="#afafaf" strokeWidth="1.2" />
        </pattern>
      </defs>
      {data.towns.map((t) => {
        const sup = t.zone ? s.support[t.zone] : undefined;
        const active = sup !== undefined;
        return (
          <path key={`${t.county}|${t.name}`} d={t.d} className={active ? 'town' : 'town other'} fill={active ? (sup! < 47 ? 'url(#oppose)' : shade(sup!)) : undefined}>
            <title>{`${t.county}${t.name}${active ? `｜支持度 ${sup!.toFixed(0)}` : ''}`}</title>
          </path>
        );
      })}
      {(data.lines ?? []).map((l) => {
        const st = c.scenario.stations.find((x) => x.id === l.id)!;
        const pr = s.projects.find((x) => x.station === l.id)!;
        const pts = l.points.map((p) => p.join(',')).join(' ');
        const mid = l.points[Math.floor(l.points.length / 2)];
        return (
          <g key={l.id} className={`line ${l.id} ${pr.phase}${selected === l.id ? ' selected' : ''}`} onClick={() => onSelect(l.id)} onKeyDown={press(l.id)}
            tabIndex={0} role="button" aria-label={`${st.name}（候選）`} aria-pressed={selected === l.id}>
            <polyline points={pts} className="hit" />
            <polyline points={pts} className="stroke" />
            {l.points.map((p, i) => <circle key={i} cx={p[0]} cy={p[1]} r={0.8} />)}
            <text x={mid[0] + 1.5} y={mid[1]}>{st.name}：{phaseName(pr.phase)}</text>
          </g>
        );
      })}
      {data.stations.map((p) => {
        const st = c.scenario.stations.find((x) => x.id === p.id)!;
        const pr = s.projects.find((x) => x.station === p.id);
        const phase = pr?.phase ?? 'existing';
        const sel = selected === p.id;
        const cls = `station ${st.existing ? 'existing' : phase}${sel ? ' selected' : ''}${pr && !st.existing ? ' candidate' : ''}`;
        return (
          <g key={p.id} className={cls} transform={`translate(${p.x} ${p.y})`} onClick={() => pr && onSelect(p.id)} onKeyDown={(e) => pr && press(p.id)(e)}
            tabIndex={pr ? 0 : -1} role={pr ? 'button' : undefined} aria-label={pr ? `${st.name}站（候選）` : `${st.name}站（既有）`} aria-pressed={pr ? sel : undefined}>
            {pr && <circle r={16} cy={-5} className="hit" />}
            <circle r={st.existing ? 4 : 7} />
            {phase === 'cancelled' && <path d="M-5 -5 L5 5 M5 -5 L-5 5" className="x" />}
            <text y={st.existing ? -7 : -11} textAnchor="middle">{st.name}</text>
          </g>
        );
      })}
    </svg>
  );
}
