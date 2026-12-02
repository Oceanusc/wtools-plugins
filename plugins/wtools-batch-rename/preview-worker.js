const { parentPort, workerData } = require('node:worker_threads');
const { generate } = require('./engine.js');

try {
  const { mode, rows, options } = workerData;
  parentPort.postMessage({ names: generate(mode, rows, options) });
} catch (error) {
  parentPort.postMessage({ error: error.message });
}
