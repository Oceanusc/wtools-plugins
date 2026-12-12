const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const url = slug => pathToFileURL(path.resolve(__dirname, '../plugins/wtools-' + slug + '/index.html')).href;

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    args: ['--allow-file-access-from-files']
  });
  try {
    const page = await browser.newPage();
    await page.goto(url('screenshot'));
    const counts = await page.evaluate(async () => {
      const { keepImage, listImages } = await import('./library.js');
      const blob = new Blob(['test']);
      const results = await Promise.allSettled(Array.from({ length: 61 }, () => keepImage(blob, 1, 1)));
      return [(await listImages()).length, results.filter(r => r.status === 'rejected').length];
    });
    assert.deepEqual(counts, [60, 1]);

    for (const failRead of [true, false]) {
      const pad = await browser.newPage();
      await pad.addInitScript(fail => {
        window.saved = [];
        window.wtools = {
          onPluginOut: fn => { window.exitPad = fn; },
          dbStorage: {
            getItem() { if (fail) throw Error('read failed'); return null; },
            setItem(key, data) { window.saved.push(JSON.stringify(data)); }
          }
        };
      }, failRead);
      await pad.goto(url('calc-pad'));
      const saves = await pad.evaluate(() => {
        const field = document.querySelector('#rows-list textarea');
        field.value = '123+456';
        field.dispatchEvent(new Event('input', { bubbles: true }));
        window.exitPad();
        return window.saved;
      });
      if (failRead) assert.deepEqual(saves, []);
      else assert.ok(saves.at(-1)?.includes('123+456'));
      await pad.close();
    }
    console.log('PASS: concurrent screenshot limit, calc-pad read failure and exit flush');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
