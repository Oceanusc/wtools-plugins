let connection;
function open() {
  if (!connection) connection = new Promise((resolve, reject) => {
    const request = indexedDB.open('wtools-screenshot-library', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('images', { keyPath: 'id' });
    request.onsuccess = () => { request.result.onversionchange = () => { request.result.close(); connection = null; }; resolve(request.result); };
    request.onerror = () => { connection = null; reject(new Error('无法打开本地图片盒子')); };
    request.onblocked = () => { connection = null; reject(new Error('图片盒子正在被另一个窗口使用，请关闭后重试')); };
  });
  return connection;
}
async function transaction(mode, action) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('images', mode);
    let result;
    const request = action(tx.objectStore('images'));
    request.onsuccess = () => { result = request.result; };
    tx.oncomplete = () => resolve(result);
    tx.onerror = tx.onabort = () => reject(new Error('图片盒子写入或读取失败，可能是本机存储空间不足'));
  });
}
export async function listImages() {
  const records = await transaction('readonly', store => store.getAll());
  return records.sort((a, b) => b.created - a.created);
}
export async function keepImage(blob, width, height) {
  const db = await open();
  const record = { id: crypto.randomUUID(), blob, width, height, created: Date.now() };
  // Serialize the capacity check and insertion across all open windows.
  await new Promise((resolve, reject) => {
    const tx = db.transaction('images', 'readwrite');
    const store = tx.objectStore('images');
    const request = store.getAll();
    request.onsuccess = () => {
      const records = request.result;
      if (records.length >= 60 || records.reduce((sum, item) => sum + item.blob.size, blob.size) > 128 * 1024 * 1024) {
        reject(new Error('图片盒子最多保存 60 张或 128 MiB，请先导出并移除不需要的图片'));
        return;
      }
      store.add(record);
    };
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(new Error('图片盒子写入失败，可能是本机存储空间不足'));
  });
  return record;
}
export function removeImage(id) { return transaction('readwrite', store => store.delete(id)); }
