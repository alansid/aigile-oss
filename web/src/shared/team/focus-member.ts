const flashTimers = new WeakMap<Element, number>();

export function focusTeamMember(id: string) {
  let attempts = 0;
  function seek() {
    const row = document.querySelector(`[data-tm-id="${CSS.escape(id)}"]`);
    if (row instanceof HTMLDetailsElement) {
      row.scrollIntoView({ block: 'center' });
      row.classList.add('flash');
      window.clearTimeout(flashTimers.get(row));
      flashTimers.set(
        row,
        window.setTimeout(() => {
          row.classList.remove('flash');
          flashTimers.delete(row);
        }, 1600),
      );
    } else if (++attempts < 15) {
      window.setTimeout(seek, 150);
    }
  }
  seek();
}
