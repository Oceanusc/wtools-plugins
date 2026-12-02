const { webUtils } = require('electron');
const native = require('./native.js');

window.batchRename = {
  inspect: native.inspect,
  preview: native.preview,
  async check(changes) {
    return (await native.check(changes)).issues;
  },
  execute: native.execute,
  pathForFile(file) {
    return webUtils?.getPathForFile?.(file) || file.path || '';
  }
};
