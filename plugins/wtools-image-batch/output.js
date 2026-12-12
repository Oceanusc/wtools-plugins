function numbered(name, n) {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) + '_' + n + name.slice(dot) : name + '_' + n;
}

export function zipName(name, used) {
  let candidate = name;
  for (let n = 1; used.has(candidate.toLowerCase()); n++) candidate = numbered(name, n);
  used.add(candidate.toLowerCase());
  return candidate;
}

// Prevent simultaneous exports from claiming the same browser file handle.
let pending = Promise.resolve();
export function saveToDirectory(directory, blob, name, fs) {
  const task = pending.then(async () => {
    if (!directory.path) {
      const options = { mode: 'readwrite' };
      if (await directory.queryPermission(options) !== 'granted' &&
          await directory.requestPermission(options) !== 'granted') throw new Error('未获得该目录的写入权限');
    }
    for (let n = 0; n < 4096; n++) {
      const candidate = n ? numbered(name, n) : name;
      if (directory.path) {
        const path = directory.path.replace(/[\\/]+$/, '') + '\\' + candidate;
        if (await fs.stat(path)) continue;
        if (!await fs.writeFile(path, blob, { overwrite: false })) throw new Error('文件未写入');
      } else {
        try {
          await directory.getFileHandle(candidate);
          continue;
        } catch (error) {
          if (error.name === 'TypeMismatchError') continue;
          if (error.name !== 'NotFoundError') throw error;
        }
        const file = await directory.getFileHandle(candidate, { create: true });
        const writer = await file.createWritable();
        try {
          await writer.write(blob);
          await writer.close();
        } catch (error) {
          await writer.abort().catch(() => {});
          throw error;
        }
      }
      return candidate;
    }
    throw new Error('同名文件过多，请更换目录');
  });
  pending = task.catch(() => {});
  return task;
}
