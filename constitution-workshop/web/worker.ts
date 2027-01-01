// 反事實要重跑好幾千局，放在 Worker 裡，畫面才不會卡住。
import { autopsy } from '../core/autopsy.ts';
import { content } from './data.ts';
import type { History, Setup } from '../core/api.ts';

onmessage = (e: MessageEvent<{ setup: Setup; history: History }>) => {
  const result = autopsy(content, e.data.setup, e.data.history, 200, (done, total) => postMessage({ done, total }));
  postMessage({ result });
};
