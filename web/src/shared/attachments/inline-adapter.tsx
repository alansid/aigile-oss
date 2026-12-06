// 給行內回答元件（shared/inline-answer）插附件格
import type { InlineAttachmentAdapter } from '../inline-answer/types';
import { AttachmentButton, AttachmentGrid } from './grid';
import { attachmentsOf, clearAttachments } from './store';

export const inlineAttachments: InlineAttachmentAdapter = {
  hasFiles: key => attachmentsOf(String(key)).items.length > 0,
  renderGrid: key => <AttachmentGrid itemKey={String(key)} />,
  renderPickButton: key => <AttachmentButton itemKey={String(key)} />,
  clear: key => clearAttachments(String(key)),
};
