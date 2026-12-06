// 待審建案申請（首頁「要你處理」與收件匣）
import { L } from '../../../shared/i18n';
import type { Todo } from '../../../shared/todo';

export function PendingRequests({ requests, onReview }: Props) {
  if (!requests.total) return null;
  return (
    <section className="wpanel" data-request-inbox="">
      <h3>
        {L('待審建案申請', 'Pending project requests')}{' '}
        <span className="wcount" data-request-total="">
          {requests.total}
        </span>
      </h3>
      {requests.items.map(q => (
        <button
          key={q.id}
          type="button"
          className="ht-row"
          data-review-request={q.id}
          onClick={() => onReview(q.id)}
        >
          <b>{q.name}</b> <span>{q.reason || ''}</span>
        </button>
      ))}
      {requests.hasMore && (
        <button
          type="button"
          className="btn small"
          data-request-more=""
          disabled={requests.loadingMore}
          onClick={requests.loadMore}
        >
          {L('載入更多', 'Load more')}
        </button>
      )}
    </section>
  );
}
interface Props {
  requests: Todo['requests'];
  onReview: (requestId: string) => void;
}
