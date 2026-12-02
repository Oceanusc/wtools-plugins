const fs = require('node:fs/promises');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { Worker } = require('node:worker_threads');
const { invalidName } = require('./engine.js');

function key(file) {
  return file.toLowerCase();
}

function identity(stat) {
  return `${stat.dev}:${stat.ino}`;
}

async function readEntry(file) {
  if (typeof file !== 'string' || !path.isAbsolute(file) || file.startsWith('\\\\.\\')) {
    throw new Error('需要绝对文件路径');
  }
  const original = path.resolve(file);
  const stat = await fs.lstat(original, { bigint: true });
  if (!stat.isFile() && !stat.isDirectory()) throw new Error('请选择普通文件或文件夹');
  const resolved = await fs.realpath(original);
  if (resolved === path.parse(resolved).root) throw new Error('磁盘根目录无法重命名');
  return {
    path: resolved,
    id: key(resolved),
    name: path.basename(resolved),
    parent: path.dirname(resolved),
    identity: identity(stat),
    directory: stat.isDirectory(),
    size: stat.isFile() ? Number(stat.size) : null,
    createdAt: Number(stat.birthtimeMs),
    modifiedAt: Number(stat.mtimeMs)
  };
}

async function inspect(paths) {
  const entries = [];
  const errors = [];
  for (const file of new Set(paths)) {
    try {
      entries.push(await readEntry(file));
    } catch (error) {
      errors.push({ path: file, message: error.message });
    }
  }
  return { entries, errors };
}

async function check(changes) {
  const issues = Object.create(null);
  function issue(change, message) { issues[change.id] ??= message; }
  const plan = [];
  const sources = new Map();
  const targets = new Map();

  for (const change of changes) {
    const invalid = invalidName(change.name);
    if (invalid) { issue(change, invalid); continue; }
    try {
      const entry = await readEntry(change.path);
      if (entry.identity !== change.identity || entry.path !== change.path) {
        issue(change, '源文件已改变，请重新添加');
        continue;
      }
      if (entry.name === change.name) continue;
      const to = path.join(entry.parent, change.name);
      const move = { id: change.id, from: entry.path, to, directory: entry.directory };
      const sourceKey = key(move.from);
      const targetKey = key(move.to);
      if (sources.has(sourceKey)) {
        issue(sources.get(sourceKey), '重复选择了相同的源路径');
        issue(move, '重复选择了相同的源路径');
      }
      if (targets.has(targetKey)) {
        issue(targets.get(targetKey), '同一目录中有重复的目标名称');
        issue(move, '同一目录中有重复的目标名称');
      }
      sources.set(sourceKey, move);
      targets.set(targetKey, move);
      plan.push(move);
    } catch (error) {
      issue(change, '无法读取源路径：' + error.message);
    }
  }

  for (const move of plan) {
    let parent = path.dirname(move.from);
    while (parent !== path.dirname(parent)) {
      const directory = sources.get(key(parent));
      if (directory) {
        issue(directory, '请分批重命名父目录和其中的项目');
        issue(move, '请分批重命名父目录和其中的项目');
      }
      parent = path.dirname(parent);
    }
    try {
      const stat = await fs.lstat(move.to);
      const source = sources.get(key(move.to));
      if (!source || stat.isSymbolicLink() || await fs.realpath(move.to) !== source.from) {
        issue(move, '目标名称已被占用');
      }
    } catch (error) {
      if (error.code !== 'ENOENT') issue(move, '无法检查目标路径：' + error.message);
    }
  }
  return { plan, issues };
}

async function runMoves(plan) {
  const script = await fs.readFile(path.join(__dirname, 'rename-windows.ps1'), 'utf8');
  const executable = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32',
    'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const records = plan.map(move => ({
    ...move,
    temporary: path.join(path.dirname(move.from), '.batch-rename-' + randomUUID())
  }));
  return new Promise((resolve, reject) => {
    const child = spawn(executable, ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand',
      Buffer.from(script, 'utf16le').toString('base64')], { windowsHide: true });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', chunk => { stdout += chunk; });
    child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
    child.on('error', reject);
    child.stdin.on('error', reject);
    child.on('close', code => {
      try {
        if (code !== 0) throw new Error(stderr.trim());
        resolve(JSON.parse(stdout));
      } catch (error) {
        reject(new Error('未收到完整批次结果，请核对文件名：' + error.message +
          '\n' + records.map(record => `${record.from} → ${record.temporary} → ${record.to}`).join('\n')));
      }
    });
    child.stdin.end(JSON.stringify(records), 'utf8');
  });
}

let executing = false;
async function execute(changes) {
  if (executing) throw new Error('已有一个批次正在执行');
  executing = true;
  try {
    const { plan, issues } = await check(changes);
    if (Object.keys(issues).length) return { ok: false, issues };
    if (!plan.length) return { ok: true, moved: [], entries: [], errors: [] };
    const result = await runMoves(plan);
    if (!result.ok) return result;
    const entries = await inspect(plan.map(move => move.to));
    return { ok: true, moved: plan, ...entries };
  } finally {
    executing = false;
  }
}

function preview(data) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(path.join(__dirname, 'preview-worker.js'), { workerData: data });
    const timer = setTimeout(() => finish(reject, new Error('规则计算超时，请简化正则表达式')), 2000);
    function finish(callback, value) {
      clearTimeout(timer);
      void worker.terminate();
      callback(value);
    }
    worker.once('message', result => finish(resolve, result));
    worker.once('error', error => finish(reject, error));
    worker.once('exit', code => finish(reject, new Error('规则计算进程提前结束（' + code + '）')));
  });
}

module.exports = { inspect, check, execute, runMoves, preview };
