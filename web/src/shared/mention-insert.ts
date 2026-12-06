// 別的地方按「@ 提及」：畫面換到訊息頁後，把 @名字 接在輸入框草稿後面
export function insertMentionInComposer(tag: string, tries = 20) {
  const field = document.getElementById('input') as HTMLTextAreaElement | null;
  if (!field) {
    if (tries > 0) window.setTimeout(() => insertMentionInComposer(tag, tries - 1), 100);
    return;
  }
  const sep = field.value && !/\s$/.test(field.value) ? ' ' : '';
  const next = `${field.value}${sep}@${tag} `;
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field, next);
  field.focus();
  field.setSelectionRange(next.length, next.length);
  field.dispatchEvent(new Event('input', { bubbles: true }));
}
