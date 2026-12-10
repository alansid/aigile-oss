import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { docFolderPath, fmtBytes, folderChildCount, mergeDocPages, validateDocFile } from './logic.ts';

describe('docs logic', () => {
  it('formats byte sizes', () => {
    assert.equal(fmtBytes(0), '0 B');
    assert.equal(fmtBytes(512), '512 B');
    assert.equal(fmtBytes(2048), '2.0 KB');
    assert.equal(fmtBytes(2 * 1048576), '2.0 MB');
    assert.equal(fmtBytes(9 * 1073741824), '9.0 GB');
  });

  it('validates allowed file extensions and sizes', () => {
    assert.equal(validateDocFile({ name: 'a.pdf', size: 100 }, 1000), null);
    assert.equal(validateDocFile({ name: 'a.exe', size: 100 }, 1000), 'ext');
    assert.equal(validateDocFile({ name: 'a.md', size: 0 }, 1000), 'empty');
    assert.equal(validateDocFile({ name: 'a.md', size: 2000 }, 1000), 'size');
  });

  it('resolves nested folder breadcrumb trail and child counts', () => {
    const folders = [
      { folderId: 'f1', name: 'Root', parentId: null },
      { folderId: 'f2', name: 'Sub', parentId: 'f1' },
    ];
    assert.deepEqual(
      docFolderPath(folders, 'f2').map(f => f.name),
      ['Root', 'Sub'],
    );
    assert.equal(folderChildCount({ folders, folderCounts: { f1: 1 } }, 'f1'), 2);
    assert.equal(folderChildCount({ folders, folderCounts: {} }, 'f2'), 0);
  });

  it('merges pages, fills uploader names and drops duplicates', () => {
    const doc = (docId: string, uploaderId: string) => ({
      docId,
      uploaderId,
      name: docId,
      ext: 'md',
      size: 1,
      updatedAt: '',
    });
    const meta = {
      enabled: true,
      canWrite: true,
      usedBytes: 0,
      limitBytes: 1,
      projectBytes: 0,
      maxFileBytes: 1,
      maxFolderDepth: 2,
      folders: [],
      folderCounts: {},
      total: 3,
    };
    const merged = mergeDocPages([
      { ...meta, offset: 0, items: [doc('d1', 'p1'), doc('d2', 'p1')], uploaders: { p1: { name: 'A' } } },
      { ...meta, offset: 2, items: [doc('d2', 'p1'), doc('d3', 'p2')], uploaders: { p1: { name: 'A' } } },
    ]);
    assert.deepEqual(
      merged.items.map(d => [d.docId, d.uploader?.name]),
      [
        ['d1', 'A'],
        ['d2', 'A'],
        ['d3', undefined],
      ],
    );
  });
});
