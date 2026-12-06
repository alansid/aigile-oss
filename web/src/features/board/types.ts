/** 首頁要開別區的彈窗、換頁：由 app 層接上 */
export interface BoardActions {
  goView: (view: string) => void;
  goInbox: (view: string, focusKey?: string, acceptOnly?: boolean) => void;
  goDm: (aiId: string, project?: string | null) => void;
  goMyAi: () => void;
  goAdmin: (section: string) => void;
  openCard: (cardId: string, project?: string) => void;
  newProject: (requestOnly: boolean) => void;
  joinList: () => void;
  projectRequests: (requestId?: string) => void;
  joinReview: (project: string) => void;
  skills: (project: string) => void;
  setupWizard: () => void;
}
