// 專案首頁的接線：開卡先換到看板，團隊與訊息換頁
import { useNavigate } from 'react-router-dom';
import { OverviewPage } from '../features/board/pages/overview-page';
import { useProjects } from '../shared/api/queries';
import type { Me } from '../shared/api/types';
import { useMyProjects } from '../shared/permissions/projects';
import { routePath } from './shell/logic';
import type { ShellRoute } from './shell/use-route';

interface Props {
  me: Me;
  route: ShellRoute;
  openCard: (cardId: string) => void;
}

export function OverviewScreen({ me, route, openCard }: Props) {
  const navigate = useNavigate();
  const projects = useProjects().data?.items ?? [];
  const names = useMyProjects(me);
  const project = route.view;
  return (
    <OverviewPage
      key={project}
      project={project}
      projectName={names.name(project)}
      actions={{
        openCard: cardId => {
          // 先換到看板再開抽屜（網址的 #card/ 由 openCard 補上）
          void navigate(routePath({ view: project, page: 'work' }, projects));
          openCard(cardId);
        },
        goTeam: () => route.goTo({ view: project, page: 'team' }),
        goMessages: () => route.goTo({ view: project, page: 'messages' }),
      }}
    />
  );
}
