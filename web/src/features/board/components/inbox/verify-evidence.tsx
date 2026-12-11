import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../../../../shared/api/api';
import { keys } from '../../../../shared/api/keys';
import { ImageLink } from '../../../../shared/attachments/image-link';
import type { Card } from '../../../../shared/cards';
import { L } from '../../../../shared/i18n';
import { Modal } from '../../../../shared/ui/modal';
import { useCardDetail } from '../../../card/queries';
import type { MsgItem } from '../../../messages/types';

export function VerifyEvidence({
  card,
  openCard,
}: {
  card: Pick<Card, 'cardId' | 'project' | 'report'>;
  openCard: (cardId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const details = useCardDetail(open ? card.cardId : null);
  const messageId = card.report?.messageId;
  const report = useQuery({
    queryKey: [...keys.messages(), 'one', messageId],
    queryFn: () => api<MsgItem>(`/api/messages/${encodeURIComponent(messageId!)}`),
    enabled: open && !!messageId,
  });
  const reportFiles = report.data?.files ?? (report.data?.file ? [report.data.file] : []);
  const stepDocs =
    details.data?.workflow?.steps?.flatMap(
      step =>
        step.conditions?.flatMap(condition => condition.reported?.flatMap(item => item.docs ?? []) ?? []) ??
        [],
    ) ?? [];
  const projectDocUrl = (id: string) =>
    `/api/projects/${encodeURIComponent(card.project)}/docs/${encodeURIComponent(id)}`;
  const files = [
    ...reportFiles,
    ...(report.data?.docs ?? []),
    ...(details.data?.attachments ?? []),
    ...stepDocs.map(doc => ({ ...doc, downloadUrl: projectDocUrl(doc.docId) })),
  ];
  const screenshots = [
    ...new Map(
      files.flatMap(file =>
        file.downloadUrl &&
        file.name &&
        /^(?:png|jpe?g|webp|gif)$/i.test(file.ext || '') &&
        (!('available' in file) || file.available !== false)
          ? [[file.downloadUrl, { name: file.name, url: file.downloadUrl }] as const]
          : [],
      ),
    ).values(),
  ];
  return (
    <>
      <button type="button" className="btn small" onClick={() => setOpen(true)}>
        {L('看截圖', 'View screenshots')}
      </button>
      {open && (
        <Modal
          title={L(`${card.cardId} 驗收截圖`, `Screenshots for ${card.cardId}`)}
          onClose={() => setOpen(false)}
          foot={
            <button
              className="btn"
              type="button"
              onClick={() => {
                setOpen(false);
                openCard(card.cardId);
              }}
            >
              {L('打開卡片', 'Open card')}
            </button>
          }
        >
          {screenshots.length ? (
            <div className="card-image-grid">
              {screenshots.map(file => (
                <ImageLink className="fg-cell" key={file.url} src={file.url} name={file.name}>
                  {file.name}
                </ImageLink>
              ))}
            </div>
          ) : (
            <p>
              {details.isLoading || report.isFetching
                ? L('正在讀取截圖…', 'Loading screenshots…')
                : details.isError || report.isError
                  ? L(
                      '無法讀取截圖，請開卡片查看。',
                      'Could not load the screenshots. Open the card to check.',
                    )
                  : L('這張卡目前沒有附截圖。', 'This card has no screenshots yet.')}
            </p>
          )}
        </Modal>
      )}
    </>
  );
}
