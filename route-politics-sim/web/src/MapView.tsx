// 規劃桌的地圖：鄉鎮依所屬地區的支持度上色，車站依進度畫不同記號。點車站可以選取。
import { map } from './game.ts';
import type { Content, State } from '../../core/types.ts';

const shade = (support: number) => {
  // 50 = 淺灰；越高越深（支持），越低越淡並加斜線（反對）
  const t = Math.max(-1, Math.min(1, (support - 50) / 15));
  const light = t >= 0 ? 92 - t * 52 : 92;
  return `hsl(0 0% ${light}%)`;
};

export function MapView({ s, c, selected, onSelect }: { s: State; c: Content; selected: string | null; onSelect: (station: string) => void }) {
  return (
    <svg className="map" viewBox={map.viewBox} role="img" aria-label="劇本地圖：鄉鎮依支持度上色，圓點是高鐵站">
      <defs>
        <pattern id="oppose" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="4" stroke="#afafaf" strokeWidth="1.2" />
        </pattern>
      </defs>
      {map.towns.map((t) => {
        const sup = t.zone ? s.support[t.zone] : undefined;
        const active = sup !== undefined;
        return (
          <path
            key={`${t.county}|${t.name}`}
            d={t.d}
            className={active ? 'town' : 'town other'}
            fill={active ? (sup! < 47 ? 'url(#oppose)' : shade(sup!)) : undefined}
          >
            <title>{`${t.county}${t.name}${active ? `｜支持度 ${sup!.toFixed(0)}` : ''}`}</title>
          </path>
        );
      })}
      {map.stations.map((p) => {
        const st = c.scenario.stations.find((x) => x.id === p.id)!;
        const pr = s.projects.find((x) => x.station === p.id);
        const phase = pr?.phase ?? 'existing';
        const sel = selected === p.id;
        const cls = `station ${st.existing ? 'existing' : phase}${sel ? ' selected' : ''}${pr && !st.existing ? ' candidate' : ''}`;
        return (
          <g
            key={p.id}
            className={cls}
            transform={`translate(${p.x} ${p.y})`}
            onClick={() => pr && onSelect(p.id)}
            onKeyDown={(e) => { if (pr && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onSelect(p.id); } }}
            tabIndex={pr ? 0 : -1}
            role={pr ? 'button' : undefined}
            aria-label={pr ? `${st.name}站（候選）` : `${st.name}站（既有）`}
            aria-pressed={pr ? sel : undefined}
          >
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
