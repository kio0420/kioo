// 反事實與對照要重跑好幾百到好幾千局，放在 Worker 裡，畫面才不會卡住。
import { autopsy } from '../core/autopsy.ts';
import { compare } from '../core/compare.ts';
import { content } from './data.ts';
import type { Context, History, Setup } from '../core/api.ts';
import type { Constitution } from '../core/types.ts';

type Job = { setup: Setup; history: History } | { context: Context; pair: [Constitution, Constitution]; games: number };

onmessage = (e: MessageEvent<Job>) => {
  const job = e.data;
  const progress = (done: number, total: number) => postMessage({ done, total });
  const result = 'pair' in job
    ? compare(content, job.context, job.pair, job.games, progress)
    : autopsy(content, job.setup, job.history, 200, progress);
  postMessage({ result });
};
