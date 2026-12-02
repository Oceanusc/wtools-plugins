const assert = require('node:assert/strict');
const { test } = require('node:test');
const rules = require('../plugins/wtools-batch-rename/engine.js');

test('chained replacement, extension protection and fixed-width numbering', () => {
  const rows = [{ name: 'screen[1].PNG' }, { name: '.gitignore' }];
  assert.deepEqual(rules.generate('replace', rows, {
    rules: [
      { find: 'screen[', replacement: '$&', regex: false },
      { find: '(\\d+)\\]', replacement: '_$1', regex: true }
    ]
  }), ['$&_1.PNG', '.gitignore']);
  assert.deepEqual(rules.generate('number', rows, {
    start: 0, step: 2, width: 3, type: 'decimal', prefix: '图_', suffix: ''
  }), ['图_000.PNG', '图_002']);
  assert.deepEqual(rules.generate('insert', [{ name: '😀a.txt' }], {
    text: '{index}', position: 'index', index: '1'
  }), ['😀1a.txt']);
  assert.ok(rules.invalidName('NUL.txt'));
  assert.ok(rules.invalidName('..\\test'));
  assert.deepEqual(rules.parseSuggestions('[{"id":2,"stem":"ignore"},{"id":1,"stem":"screenshot"}]', rows),
    ['screenshot.PNG', 'ignore']);
});
