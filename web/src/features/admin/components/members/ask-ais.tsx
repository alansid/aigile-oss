// 依成員把人加進專案時，問一次名下的 AI 要不要一起加入（照舊版 permAskAis）
import { useState } from 'react';
import { L, personName } from '../../../../shared/i18n';
import { Modal } from '../../../../shared/ui/modal';
import type { AdminParticipant } from '../../types';

export function AskAisModal(props: {
  person: AdminParticipant;
  projectName: string;
  ais: AdminParticipant[];
  onDone: (ids: string[]) => void;
}) {
  const { person, projectName, ais, onDone } = props;
  const [picked, setPicked] = useState<string[]>([]);
  return (
    <Modal
      title={L('也讓這位成員的 AI 加入？', "Add this member's AI too?")}
      size="narrow"
      onClose={() => onDone([])}
      foot={
        <>
          <button className="btn" type="button" id="pm-ai-no" onClick={() => onDone([])}>
            {L('都不用', 'None')}
          </button>
          <button className="btn primary" type="button" id="pm-ai-ok" onClick={() => onDone(picked)}>
            {L('加入勾選的 AI', 'Add ticked AI')}
          </button>
        </>
      }
    >
      <p>
        {L(
          `${person.name} 加入「${projectName}」。要不要讓這位成員名下的 AI 一起加入？`,
          `${person.name} is joining "${projectName}". Add their AI as well?`,
        )}
      </p>
      <div className="stack">
        {ais.map(a => (
          <label key={a.participantId} className="chk">
            <input
              type="checkbox"
              name="pm-ai"
              value={a.participantId}
              checked={picked.includes(a.participantId)}
              onChange={e =>
                setPicked(list =>
                  e.target.checked ? [...list, a.participantId] : list.filter(x => x !== a.participantId),
                )
              }
            />{' '}
            <span data-nt="name">{personName(a.name)}</span>
            <span className="muted small" data-nt="">
              {a.role}
            </span>
          </label>
        ))}
      </div>
    </Modal>
  );
}
