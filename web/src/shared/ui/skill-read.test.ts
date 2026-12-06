// 原 scripts/skills-ui-test.js 的純函式部分：zip 解析、外層資料夾、二進位檔、逐行差異
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deflateRawSync } from 'node:zlib';
import { diffLines } from './skill-files.ts';
import { previewSkill, readZip, stripTop } from './skill-read.ts';

function zip(entries: [name: string, body: string | Buffer, deflate?: boolean][]) {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let off = 0;
  for (const [name, body, deflate] of entries) {
    const raw = Buffer.from(body);
    const data = deflate ? deflateRawSync(raw) : raw;
    const nm = Buffer.from(name);
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0);
    h.writeUInt16LE(deflate ? 8 : 0, 8);
    h.writeUInt32LE(data.length, 18);
    h.writeUInt32LE(raw.length, 22);
    h.writeUInt16LE(nm.length, 26);
    parts.push(h, nm, data);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE(deflate ? 8 : 0, 10);
    c.writeUInt32LE(data.length, 20);
    c.writeUInt32LE(raw.length, 24);
    c.writeUInt16LE(nm.length, 28);
    c.writeUInt32LE(off, 42);
    central.push(c, nm);
    off += 30 + nm.length + data.length;
  }
  const cd = Buffer.concat(central);
  const e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0);
  e.writeUInt16LE(entries.length, 8);
  e.writeUInt16LE(entries.length, 10);
  e.writeUInt32LE(cd.length, 12);
  e.writeUInt32LE(off, 16);
  return new Blob([Buffer.concat([...parts, cd, e])]);
}

test('readZip 略過 Mac 附檔、解 deflate；stripTop 去掉外層資料夾', async () => {
  const script = 'echo 中文\n'.repeat(50);
  const files = await readZip(
    zip([
      ['my-skill/SKILL.md', '---\nname: my-skill\ndescription: 測試\n---\n內容'],
      ['my-skill/scripts/run.sh', script, true],
      ['__MACOSX/._x', 'junk'],
      ['my-skill/.DS_Store', 'junk'],
    ]),
  );
  assert.deepEqual(files.map(f => f.path).sort(), ['my-skill/SKILL.md', 'my-skill/scripts/run.sh']);
  assert.equal(files.find(f => f.path.endsWith('run.sh'))!.text, script);
  assert.deepEqual(
    stripTop(files)
      .map(f => f.path)
      .sort(),
    ['SKILL.md', 'scripts/run.sh'],
  );
  const flat = [
    { path: 'SKILL.md', text: '' },
    { path: 'a/b.md', text: '' },
  ];
  assert.deepEqual(
    stripTop(flat).map(f => f.path),
    ['SKILL.md', 'a/b.md'],
  );
});

test('二進位檔標出來、單一技能要擋；不是 zip 會丟錯', async () => {
  const files = await readZip(
    zip([
      ['SKILL.md', 'x'],
      ['logo.png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0xff, 0xfe, 0x00, 0xc3])],
    ]),
  );
  assert.deepEqual(
    files.map(f => [f.path, typeof f.text === 'string']),
    [
      ['SKILL.md', true],
      ['logo.png', false],
    ],
  );
  assert.deepEqual(previewSkill(files).binary, ['logo.png']);
  await assert.rejects(readZip(new Blob([Buffer.from([0xff, 0xfe, 0x00])])), /notZip/);
});

test('diffLines 逐行差異', () => {
  assert.deepEqual(diffLines('a\nb\nc', 'a\nB\nc\nd'), [
    [' ', 'a'],
    ['-', 'b'],
    ['+', 'B'],
    [' ', 'c'],
    ['+', 'd'],
  ]);
});
