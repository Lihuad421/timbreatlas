import { Engine, type Operation } from './engine';
const engine = new Engine();
self.onmessage = ({ data }: { data: { serial: number; op: Operation } }) => {
  const { serial, op } = data;
  try {
    self.postMessage({ serial, result: engine.run(op) });
  } catch (error) {
    self.postMessage({ serial, error: error instanceof Error ? error.message : '分析失败' });
  }
};
