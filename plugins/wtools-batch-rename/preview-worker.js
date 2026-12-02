importScripts('engine.js');

self.onmessage = ({ data: { mode, rows, options } }) => {
  try {
    self.postMessage({ names: self.renameRules.generate(mode, rows, options) });
  } catch (error) {
    self.postMessage({ error: error.message });
  }
};
