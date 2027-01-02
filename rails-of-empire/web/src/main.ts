// 網頁入口：讀進劇本、電腦對手設定、百科、報紙範本與來源，再交給 App。
import { loadScenario } from '../../core/schema.ts';
import type { Goals } from '../../ai/utility.ts';
import { App, type Content, type Encyclopedia, type Tutorial } from './app.ts';
import type { NewsFile } from './news.ts';

async function json<T>(path: string): Promise<T> {
  const r = await fetch(path);
  if (!r.ok) throw new Error(`讀不到 ${path}`);
  return await r.json() as T;
}

interface SourceFile { sources: { source_id: string; title: string; url: string; notes?: string }[] }

async function boot(): Promise<void> {
  const [man, tut, manAi, tutAi, news, wiki, tutorial, s1, s2, s3] = await Promise.all([
    json('./content/manchuria/scenario.json'), json('./content/tutorial/scenario.json'),
    json<{ goals: Goals }>('./content/manchuria/ai.json'), json<{ goals: Goals }>('./content/tutorial/ai.json'),
    json<NewsFile>('./content/manchuria/news.json'), json<Encyclopedia>('./content/manchuria/encyclopedia.json'), json<Tutorial>('./content/tutorial/tutorial.json'),
    json<SourceFile>('./research/seeds.json'), json<SourceFile>('./research/map-research.json'), json<SourceFile>('./research/encyclopedia-sources.json'),
  ]);
  const sources: Content['sources'] = {};
  for (const f of [s1, s2, s3]) for (const x of f.sources) sources[x.source_id] = { title: x.title, url: x.url, notes: x.notes };
  const c: Content = {
    scenarios: { manchuria: loadScenario(man), tutorial: loadScenario(tut) },
    goals: { manchuria: manAi.goals, tutorial: tutAi.goals },
    news, encyclopedia: wiki, sources, tutorial,
  };
  new App(c).start();
}

boot().catch((e: unknown) => {
  const el = document.getElementById('app');
  if (el !== null) el.textContent = `載入失敗：${e instanceof Error ? e.message : String(e)}`;
});
