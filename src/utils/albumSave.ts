type PickerWindow = Window & {
  showDirectoryPicker?: (options: {
    mode: 'readwrite';
    startIn: 'pictures';
  }) => Promise<FileSystemDirectoryHandle>;
};

export function canPickPhotoFolder(): boolean {
  return typeof (window as PickerWindow).showDirectoryPicker === 'function';
}

export function pickPhotoFolder(): Promise<FileSystemDirectoryHandle> {
  const pickerWindow = window as PickerWindow;
  if (!pickerWindow.showDirectoryPicker) {
    return Promise.reject(new Error('当前浏览器不支持选择文件夹'));
  }
  return pickerWindow.showDirectoryPicker({ mode: 'readwrite', startIn: 'pictures' });
}

async function unusedFilename(directory: FileSystemDirectoryHandle, name: string): Promise<string> {
  const extensionAt = name.lastIndexOf('.');
  let candidate = name;
  for (let index = 2; ; index++) {
    try {
      await directory.getFileHandle(candidate);
    } catch (error) {
      if (!(error instanceof DOMException)) throw error;
      if (error.name === 'NotFoundError') return candidate;
      if (error.name !== 'TypeMismatchError') throw error;
      // A directory with the same name also occupies the entry.
    }
    candidate = `${name.slice(0, extensionAt)}_${index}${name.slice(extensionAt)}`;
  }
}

export async function writePhotosToFolder(
  directory: FileSystemDirectoryHandle,
  files: File[],
  onFileSaved: () => void,
): Promise<void> {
  for (const file of files) {
    const name = await unusedFilename(directory, file.name);
    const handle = await directory.getFileHandle(name, { create: true });
    try {
      const writable = await handle.createWritable();
      try {
        // Write the exported file as-is, including any appended motion video.
        await writable.write(file);
        await writable.close();
      } catch (error) {
        await writable.abort().catch(() => {});
        throw error;
      }
    } catch (error) {
      await directory.removeEntry(name).catch(() => {});
      throw error;
    }
    onFileSaved();
  }
}

// Chromium's Android share service accepts at most ten files and 50 MiB per share.
const SHARE_FILE_LIMIT = 10;
const SHARE_BYTE_LIMIT = 50 * 1024 * 1024;

export function getPhotoShareGroups(files: File[]): File[][] {
  if (typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function') return [];
  const groups: File[][] = [];
  let group: File[] = [];
  let groupBytes = 0;
  for (const file of files) {
    if (file.size > SHARE_BYTE_LIMIT || !canShare([file])) continue;
    if (
      group.length === SHARE_FILE_LIMIT ||
      groupBytes + file.size > SHARE_BYTE_LIMIT ||
      (group.length > 0 && !canShare([...group, file]))
    ) {
      groups.push(group);
      group = [];
      groupBytes = 0;
    }
    group.push(file);
    groupBytes += file.size;
  }
  if (group.length) groups.push(group);
  return groups;
}

function canShare(files: File[]): boolean {
  try {
    return navigator.canShare({ files });
  } catch {
    return false;
  }
}

export function wasCancelled(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}
