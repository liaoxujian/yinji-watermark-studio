import type { StoredWatermark } from '../types';
import { loadImageFromBlob, parseSvgDimensions } from './renderer';

const DB_NAME = 'yinji_watermark_studio_db';
const DB_VERSION = 1;
const STORE_NAME = 'watermarks';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('无法打开本地 IndexedDB 数据库'));
  });
}

/**
 * Lists user-uploaded watermarks from IndexedDB.
 * Strictly zero preset/default watermarks are ever seeded.
 */
export async function listWatermarks(): Promise<StoredWatermark[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.getAll();
    req.onsuccess = () => {
      const items = (req.result as StoredWatermark[]) || [];
      items.sort((a, b) => a.createdAt - b.createdAt);
      resolve(items);
    };
    req.onerror = () => reject(req.error || new Error('读取水印库失败'));
    tx.oncomplete = () => db.close();
  });
}

export async function saveWatermarkFile(file: File): Promise<StoredWatermark> {
  const lower = file.name.toLowerCase();
  const isSvg = file.type === 'image/svg+xml' || lower.endsWith('.svg');
  const isPng = file.type === 'image/png' || lower.endsWith('.png');

  if (!isSvg && !isPng) {
    throw new Error(`不支持的水印格式：${file.name}（仅支持 PNG / SVG）`);
  }

  const displayName = file.name.replace(/\.(png|svg)$/i, '').trim() || '自定义水印';
  const id = `wm_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  let blob: Blob;
  let svgText: string | undefined;
  let naturalWidth = 400;
  let naturalHeight = 400;

  if (isSvg) {
    svgText = await file.text();
    const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml');
    if (doc.documentElement.localName !== 'svg' || doc.querySelector('parsererror')) {
      throw new Error('SVG 文件无效，请重新选择水印');
    }
    const dims = parseSvgDimensions(svgText);
    naturalWidth = dims.width;
    naturalHeight = dims.height;
    blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
    // Confirm browser support before persisting and switching the active mark.
    await loadImageFromBlob(blob);
  } else {
    blob = new Blob([await file.arrayBuffer()], { type: 'image/png' });
    const img = await loadImageFromBlob(blob);
    naturalWidth = img.naturalWidth || 400;
    naturalHeight = img.naturalHeight || 400;
  }

  const item: StoredWatermark = {
    id,
    name: displayName,
    mimeType: isSvg ? 'image/svg+xml' : 'image/png',
    blob,
    svgText,
    naturalWidth,
    naturalHeight,
    createdAt: Date.now(),
  };

  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(item);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('保存水印至 IndexedDB 失败'));
    };
  });

  return item;
}

export async function deleteWatermark(id: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('删除水印失败'));
    };
  });
}
