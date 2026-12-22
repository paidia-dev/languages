/** Joins zip files into one that has the entries of all, in parts for a `Blob`, without unpacking. */
export function joinZips(zips: readonly Uint8Array<ArrayBuffer>[]): Uint8Array<ArrayBuffer>[] {
  const directories: Uint8Array<ArrayBuffer>[] = [];
  const files: Uint8Array<ArrayBuffer>[] = [];
  let entries = 0;
  let start = 0;
  for (const zip of zips) {
    const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
    // The end of the central directory is the last record; its comment may follow.
    let end = zip.length - 22;
    while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
    if (end < 0) throw new Error("not a zip file");
    const count = view.getUint16(end + 10, true);
    const size = view.getUint32(end + 12, true);
    const at = view.getUint32(end + 16, true);
    const directory = zip.slice(at, at + size);
    const records = new DataView(directory.buffer);
    for (let i = 0, record = 0; i < count; i++) {
      // Each entry says where its file is.
      records.setUint32(record + 42, records.getUint32(record + 42, true) + start, true);
      record +=
        46 +
        records.getUint16(record + 28, true) +
        records.getUint16(record + 30, true) +
        records.getUint16(record + 32, true);
    }
    files.push(zip.subarray(0, at));
    directories.push(directory);
    entries += count;
    start += at;
  }
  if (entries > 0xffff) throw new Error(`a zip file of ${entries} entries`);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, entries, true);
  end.setUint16(10, entries, true);
  end.setUint32(
    12,
    directories.reduce((sum, d) => sum + d.length, 0),
    true,
  );
  end.setUint32(16, start, true);
  return [...files, ...directories, new Uint8Array(end.buffer)];
}
