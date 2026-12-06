// 代理同意的資料型別與範圍文字
import { L } from '../../../../shared/i18n';

export interface Delegation {
  id: string;
  toId: string;
  toName: string;
  ownerName?: string;
  active?: boolean;
  status?: string;
  from?: string;
  until?: string;
  project?: string | null;
  scope?: 'all' | 'standard';
  approvalCount?: number;
}
export interface DelegationData {
  delegations?: Delegation[];
  delegation?: Delegation | null;
  incoming?: Delegation[];
  humans?: Array<{ participantId: string; name: string; role?: string; projects: string[] }>;
  projects?: string[];
}
export const scopeLabels = () => ({
  all: L(
    '全部，包含提交、推、遷移、部署',
    'All approvals, including commit, push, migration, and deployment',
  ),
  standard: L('平台保護以外的同意', 'Approvals outside platform protection'),
});
