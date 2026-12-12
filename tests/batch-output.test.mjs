import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

for (const plugin of ['image-batch', 'video-batch']) {
  const source = await readFile(new URL('../plugins/wtools-' + plugin + '/output.js', import.meta.url));
  const { saveToDirectory, zipName } = await import('data:text/javascript;base64,' + source.toString('base64'));
  test(plugin + ' preserves ZIP entries including numbered names and case variants', () => {
    const used = new Set();
    assert.deepEqual(['a.png', 'a_1.png', 'A.png', 'a.png'].map(n => zipName(n, used)),
      ['a.png', 'a_1.png', 'A_2.png', 'a_3.png']);
  });
  test(plugin + ' never requests host overwrite', async () => {
    const files = new Map([['D:\\out\\a.png', 1]]);
    const fs = {
      stat: async path => files.has(path) ? {} : null,
      writeFile: async (path, data, options) => {
        assert.equal(options.overwrite, false);
        assert.equal(files.has(path), false);
        files.set(path, data);
        return true;
      }
    };
    const write = n => saveToDirectory({ path: 'D:\\out' }, n, 'a.png', fs);
    assert.deepEqual(await Promise.all([write(2), write(3)]), ['a_1.png', 'a_2.png']);
    assert.deepEqual([...files.values()], [1, 2, 3]);
  });
  test(plugin + ' browser export handles conflicts and recovers after denied access', async () => {
    const files = new Map([['demo', 1]]);
    const directory = {
      queryPermission: async () => 'denied', requestPermission: async () => 'denied',
      getFileHandle: async (name, opts) => {
        if (!opts?.create && !files.has(name)) throw new DOMException('', 'NotFoundError');
        return { createWritable: async () => ({ write: async data => files.set(name, data), close: async () => {} }) };
      }
    };
    const write = n => saveToDirectory(directory, n, 'demo');
    await assert.rejects(write(2), /权限/);
    directory.queryPermission = async () => 'granted';
    assert.deepEqual(await Promise.all([write(2), write(3)]), ['demo_1', 'demo_2']);
    assert.deepEqual([...files.values()], [1, 2, 3]);
  });
}
