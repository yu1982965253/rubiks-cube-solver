/**
 * solverWorker.js — 在 Web Worker 中生成求解表并执行求解，避免阻塞主线程。
 */
import { initTables, solve } from './solverCore.js';

let id = 0;

self.onmessage = (e) => {
  const msg = e.data;
  if (msg.type === 'init') {
    initTables((stage, pct) => {
      self.postMessage({ type: 'progress', stage, pct });
    });
    self.postMessage({ type: 'ready' });
  } else if (msg.type === 'solve') {
    const res = solve(msg.facelets, {
      maxDepth: msg.maxDepth ?? 24,
      timeoutMs: msg.timeoutMs ?? 15000,
    });
    self.postMessage({ type: 'solved', id: msg.id, moves: res.moves, error: res.error });
  }
};

self.postMessage({ type: 'boot', workerId: ++id });
