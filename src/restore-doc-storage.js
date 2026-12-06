export const RESTORED_DOC_PREFIX = 'restore_doc_object:';

export function resolveDocStorage(db, storage) {
  if (!storage) return null;
  async function resolve(key) {
    if (!key.startsWith('docs/')) return key;
    const record = await db.get('SELECT value FROM app_settings WHERE key = ?', RESTORED_DOC_PREFIX + key.slice(5));
    return record?.value || key;
  }
  return {
    ...storage,
    async get(key) { return storage.get(await resolve(key)); },
    async delete(key) { return storage.delete(await resolve(key)); },
  };
}
