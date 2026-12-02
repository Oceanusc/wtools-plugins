const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const native = require('../plugins/wtools-batch-rename/native.js');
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

test('pathological regex is stopped outside the renderer', async () => {
  await assert.rejects(native.preview({
    mode: 'replace', rows: [{ name: 'a'.repeat(200) + '!' }],
    options: { rules: [{ find: '(a+)+$', replacement: 'x', regex: true }] }
  }), /超时/);
});

test('Windows rename swaps, undo, occupied names and rollback', { skip: process.platform !== 'win32' }, async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'batch-rename-test-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const a = path.join(root, '截图_A.txt');
  const b = path.join(root, '截图_B.txt');
  const occupied = path.join(root, '占用.txt');
  const folder = path.join(root, '文件夹');
  await Promise.all([fs.writeFile(a, 'A'), fs.writeFile(b, 'B'), fs.writeFile(occupied, 'keep'), fs.mkdir(folder)]);
  await fs.writeFile(path.join(folder, '内部.txt'), 'child');
  const { entries, errors } = await native.inspect([a, b, folder]);
  assert.deepEqual(errors, []);
  const changes = entries.map((entry, index) => ({
    ...entry, name: [path.basename(b), path.basename(a), '新文件夹'][index]
  }));
  const before = await native.check([{ ...changes[0], name: path.basename(occupied) }]);
  assert.match(before.issues[entries[0].id], /占用/);
  const duplicate = await native.execute(changes.slice(0, 2).map(change => ({ ...change, name: 'same.txt' })));
  assert.equal(Object.keys(duplicate.issues).length, 2);

  const applied = await native.execute(changes);
  assert.equal(applied.ok, true, JSON.stringify(applied));
  assert.deepEqual(applied.errors, []);
  assert.equal(await fs.readFile(a, 'utf8'), 'B');
  assert.equal(await fs.readFile(b, 'utf8'), 'A');
  assert.equal(await fs.readFile(path.join(root, '新文件夹', '内部.txt'), 'utf8'), 'child');
  const undo = await native.execute(applied.entries.map((entry, index) => ({ ...entry, name: entries[index].name })));
  assert.equal(undo.ok, true, JSON.stringify(undo));
  assert.equal(await fs.readFile(a, 'utf8'), 'A');
  assert.equal(await fs.readFile(b, 'utf8'), 'B');

  const caseChange = await native.execute([{ ...entries[0], name: '截图_a.txt' }]);
  assert.equal(caseChange.ok, true, JSON.stringify(caseChange));
  assert.deepEqual(caseChange.entries.map(entry => entry.name), ['截图_a.txt']);
  const actualA = caseChange.entries[0].path;

  // Bypass preflight to simulate a target appearing while the operation executes.
  const missing = path.join(root, '空闲.txt');
  const rollback = await native.runMoves([
    { from: actualA, to: missing, directory: false },
    { from: b, to: occupied, directory: false }
  ]);
  assert.equal(rollback.ok, false);
  assert.deepEqual(rollback.remaining, []);
  assert.equal(await fs.readFile(actualA, 'utf8'), 'A');
  assert.equal(await fs.readFile(b, 'utf8'), 'B');
  assert.equal(await fs.readFile(occupied, 'utf8'), 'keep');
  await assert.rejects(fs.access(missing), { code: 'ENOENT' });
  assert.ok(!(await fs.readdir(root)).some(name => name.startsWith('.batch-rename-')));

  const deep = path.join(root, 'x'.repeat(105), 'y'.repeat(105));
  await fs.mkdir(deep, { recursive: true });
  const longPath = path.join(deep, 'original.txt');
  await fs.writeFile(longPath, 'long path');
  const longEntry = (await native.inspect([longPath])).entries[0];
  const longRename = await native.execute([{ ...longEntry, name: 'renamed.txt' }]);
  assert.equal(longRename.ok, true, JSON.stringify(longRename));
  assert.equal(await fs.readFile(path.join(deep, 'renamed.txt'), 'utf8'), 'long path');
});
