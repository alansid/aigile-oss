import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { docFolderPath, fmtBytes, folderChildCount, validateDocFile } from './logic.ts';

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
    assert.equal(
      folderChildCount(
        {
          folders,
          items: [{ docId: 'd1', name: 'a.md', ext: 'md', size: 1, folderId: 'f1', updatedAt: '' }],
        },
        'f1',
      ),
      2,
    );
  });
});
