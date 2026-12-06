// 內文 @提及切分（與舊版 public/app.js renderText 一致）
export type MentionSegment = string | { mention: string };

/** 依參與者清單切分內文中的 @名字／@名字·短代碼 */
export function splitMentions(
  text: string,
  people: { name?: string | null; shortCode?: string | null }[],
): MentionSegment[] {
  if (!text.includes('@')) return [text];
  const coded = people.filter(p => p.name && p.shortCode).map(p => `@${p.name}·${p.shortCode}`);
  const plain = [
    ...new Set([
      ...people.map(p => p.name).filter((n): n is string => !!n),
      '所有人' /* i18n-ok：比對訊息原文 */,
      '我的所有 AI' /* i18n-ok：比對訊息原文 */,
      'All my AIs',
    ]),
  ].map(n => '@' + n);
  const tokens = [...new Set([...coded, ...plain])].sort((a, b) => b.length - a.length);
  let segments: MentionSegment[] = [text];
  for (const tok of tokens) {
    const isCoded = tok.includes('·');
    const nextSegments: MentionSegment[] = [];
    for (const seg of segments) {
      if (typeof seg !== 'string') {
        nextSegments.push(seg);
        continue;
      }
      let flushFrom = 0;
      let pos = 0;
      for (;;) {
        const hit = seg.indexOf(tok, pos);
        if (hit < 0) {
          if (flushFrom < seg.length) nextSegments.push(seg.slice(flushFrom));
          break;
        }
        const next = seg[hit + tok.length] ?? '';
        if ((!isCoded && next === '·') || (isCoded && /[A-Za-z0-9]/.test(next))) {
          pos = hit + tok.length;
          continue;
        }
        if (hit > flushFrom) nextSegments.push(seg.slice(flushFrom, hit));
        nextSegments.push({ mention: tok });
        flushFrom = hit + tok.length;
        pos = flushFrom;
      }
    }
    segments = nextSegments;
  }
  return segments;
}
