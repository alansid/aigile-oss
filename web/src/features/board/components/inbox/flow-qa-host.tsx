// 訊息頁等處用：點了訊息裡的「打開」就在這裡開流程問答視窗（收件匣自己有一份，不用這個）
import { openFlowQa, useOpenFlowQa } from '../../../../shared/flow-qa-open';
import { FlowQaModal } from './flow-qa-modal';

export function FlowQaHost() {
  const id = useOpenFlowQa();
  return id ? <FlowQaModal id={id} onClose={() => openFlowQa('')} /> : null;
}
