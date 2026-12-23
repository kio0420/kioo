import { describe, expect, it } from 'vitest';
import { eventSource, eventToNode, firedEvents, newEvent, parseEventSource, summarize } from '../src/games/hoi4/events';
import { exportMod } from '../src/games/hoi4/exporter';
import { importBase } from '../src/games/hoi4/importer';
import { sampleProject } from '../src/games/hoi4/sample';
import { parse, get, sub, find } from '../src/pdx/parser';
import { print, strip } from '../src/pdx/printer';
import type { GameEvent, Project } from '../src/model/types';
import { validate } from '../src/validate';
import { fixtureSource } from './helpers';

const dec = (b: Uint8Array | undefined) => new TextDecoder().decode(b!).replace(/^\uFEFF/, '');

describe('events: model ⇄ script', () => {
  it('round-trips an event through its source text', () => {
    const src = `country_event = {
    id = test.1
    title = test.1.t
    desc = test.1.d
    picture = GFX_report_event_fixture
    fire_only_once = yes
    trigger = {
        tag = ROC
        date > 1936.3.1
    }
    mean_time_to_happen = {
        days = 30
        modifier = { factor = 0.5 has_stability > 0.5 }
    }
    immediate = { set_country_flag = test_seen }
    custom_thing = yes
    option = {
        name = test.1.a
        trigger = { has_war = no }
        ai_chance = { base = 3 modifier = { factor = 0 is_ai = yes } }
        add_political_power = 50
        country_event = { id = test.2 days = 5 }
    }
    option = {
        name = test.1.b
        news_event = test.3
    }
}
`;
    const { event, errors } = parseEventSource(src);
    expect(errors).toEqual([]);
    const e = event!;
    expect(e).toMatchObject({ id: 'test.1', kind: 'country', title: 'test.1.t', picture: 'GFX_report_event_fixture', fireOnlyOnce: true, triggeredOnly: false });
    expect(e.mtth).toMatchObject({ days: 30 });
    expect(e.mtth!.modifiers).toHaveLength(1);
    expect(e.raw).toHaveLength(1);
    expect(e.options[0]!.aiChance!.base).toBe(3);
    expect(e.options[0]!.effects).toHaveLength(2);
    expect(firedEvents(e.options[0]!.effects)).toEqual([{ id: 'test.2', days: 5 }]);
    expect(firedEvents(e.options[1]!.effects)).toEqual([{ id: 'test.3', days: 0 }]);
    const again = parseEventSource(eventSource(e)).event!;
    expect(strip([eventToNode(again)])).toEqual(strip([eventToNode(e)]));
    expect(summarize(e.options[0]!.effects)).toEqual(['政治點數 +50', '→ 事件 test.2（5 天後）']);
  });

  it('reports source errors with line numbers and refuses non-events', () => {
    expect(parseEventSource('country_event = {\n id = a.1\n option = { name = a.1.a\n}').errors[0]).toMatch(/第 1 行/);
    expect(parseEventSource('state = { id = 1 }').errors[0]).toMatch(/最外層/);
    expect(parseEventSource('country_event = { title = x }').errors[0]).toMatch(/缺少 id/);
  });
});

describe('events: sample chain, export and validation', async () => {
  const base = await importBase(fixtureSource());

  it('reads base event ids and sprites', () => {
    expect(base.eventIds).toEqual(['fixture.1']);
    expect(base.sprites).toEqual(['GFX_report_event_fixture']);
  });

  const { project } = sampleProject(base);
  project.flags.ROC!.png = 'x';

  it('the sample chain has five events with a branch and no errors', () => {
    const evs = project.events[0]!.events;
    expect(evs.map((e) => e.id)).toEqual(['roc1949.1', 'roc1949.2', 'roc1949.3', 'roc1949.4', 'roc1949.5']);
    expect(evs[0]!.options).toHaveLength(2);
    const issues = validate(project, base);
    expect(issues.filter((i) => i.level === 'error')).toEqual([]);
    expect(issues.filter((i) => i.code.startsWith('EVT'))).toEqual([]);
  });

  it('exports the event file with add_namespace first and on_startup for event 1', () => {
    const out = exportMod(project, base, {});
    const F = 'roc_1949_example';
    const t = dec(out.files.get(`${F}/events/${F}_roc1949.txt`));
    const tree = parse(t);
    expect(tree.errors).toEqual([]);
    const first = tree.body.find((n) => n.k !== 'comment')!;
    expect(first).toMatchObject({ k: 'assign', key: 'add_namespace' });
    const evs = tree.body.filter((n) => n.k === 'assign' && n.key === 'country_event');
    expect(evs).toHaveLength(5);
    const e1 = (evs[0] as unknown as { value: { body: never } }).value.body;
    expect(get(e1, 'is_triggered_only')).toBe('yes');
    expect(get(e1, 'title')).toBe('roc1949.1.t');
    const opt = sub(e1, 'option')!;
    expect(get(sub(opt, 'country_event')!, 'id')).toBe('roc1949.2');
    const on = dec(out.files.get(`${F}/common/on_actions/${F}_on_actions.txt`));
    const os = sub(sub(sub(sub(parse(on).body, 'on_actions')!, 'on_startup')!, 'effect')!, 'ROC')!;
    expect(get(sub(os, 'country_event')!, 'id')).toBe('roc1949.1');
    expect(get(sub(os, 'country_event')!, 'days')).toBe('1');
    const loc = dec(out.files.get(`${F}/localisation/english/${F}_l_english.yml`));
    expect(loc).toContain(' roc1949.1.t:0 "The Government Moves to Taipei"');
    expect(loc).toContain(' roc1949.2.a:0 "Keep going"');
    expect(find(parse(on).body, 'on_actions')).toBeDefined();
  });

  // the spec's M4 bar: eight deliberate mistakes are all caught
  const broken = (fn: (p: Project, e: GameEvent[]) => void) => {
    const p = structuredClone(project);
    fn(p, p.events[0]!.events);
    return new Set(validate(p, base).map((i) => i.code));
  };
  const cases: [string, (p: Project, e: GameEvent[]) => void][] = [
    ['EVT-001', (p) => { p.events[0]!.namespace = '9bad'; }],
    ['EVT-002', (_p, e) => { e[4]!.id = 'roc1949.x'; }],
    ['EVT-003', (_p, e) => { e[4]!.id = 'roc1949.4'; }],
    ['EVT-004', (_p, e) => { e[1]!.mtth = { days: 10, modifiers: [] }; }],
    ['EVT-005', (p) => { delete p.strings['roc1949.3.d']; }],
    ['EVT-006', (_p, e) => { e[4]!.options = []; }],
    ['EVT-007', (_p, e) => { e[3]!.options[0]!.effects = parse('country_event = { id = roc1949.99 }').body; }],
    ['EVT-008', (_p, e) => { e[2]!.triggeredOnly = false; e[2]!.mtth = { days: 30, modifiers: [] }; }],
    ['EVT-009', (_p, e) => { e[2]!.triggeredOnly = false; e[2]!.trigger = parse('tag = ROC').body; e[2]!.mtth = { days: 1, modifiers: [] }; }],
    ['EVT-010', (_p, e) => { e[4]!.kind = 'news'; }],
    ['EVT-012', (_p, e) => { e[2]!.triggeredOnly = false; e[2]!.trigger = parse('tag = ROC date > 1936.3.1 date < 1936.3.5').body; }],
    ['EVT-014', (_p, e) => { e[0]!.options[0]!.effects = []; e[0]!.options[1]!.effects = []; }],
    ['EVT-016', (_p, e) => { e[0]!.picture = 'GFX_not_there'; }],
    ['EVT-017', (_p, e) => { e[0]!.options[0]!.effects = parse('add_politcal_power = 50 country_event = { id = roc1949.2 }').body; }],
    ['EVT-018', (_p, e) => { e[0]!.options[0]!.effects.push(...parse('transfer_state = 999 declare_war_on = { target = ZZZ type = annex_everything } ZZZ = { add_stability = x }').body); }],
    ['EVT-019', (_p, e) => { e[0]!.draft = 'country_event = { id = roc1949.1 }}'; }],
  ];
  for (const [code, fn] of cases) it(`catches ${code}`, () => expect(broken(fn)).toContain(code));

  it('EVT-015 notes a loop, EVT-013 all-zero AI weights', () => {
    expect(broken((_p, e) => { e[4]!.options[0]!.effects.push(...parse('country_event = { id = roc1949.1 }').body); })).toContain('EVT-015');
    expect(broken((_p, e) => { for (const o of e[0]!.options) o.aiChance = { base: 0, modifiers: [] }; })).toContain('EVT-013');
  });

  it('new events get keys from their id', () => {
    const e = newEvent('abc', 3);
    expect(e).toMatchObject({ id: 'abc.3', title: 'abc.3.t', desc: 'abc.3.d', options: [{ name: 'abc.3.a' }] });
    expect(print([eventToNode(e)])).toContain('is_triggered_only = yes');
  });
});
