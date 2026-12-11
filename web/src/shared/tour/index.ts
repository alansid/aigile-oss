// 聚光燈導覽（對接 /tour.js 的 window.AigileTour）
import { api } from '../api/api';
import { toast } from '../ui/toast';

export interface TourStep {
  title: string;
  text: string;
  tip?: string;
  go?: () => void | Promise<void>;
  at?: () => boolean;
  prep?: () => void | Promise<void>;
  find?: () => Element | Element[] | null | undefined;
  ready?: () => boolean;
  skip?: () => boolean;
  altIf?: () => boolean;
  alt?: {
    find?: () => Element | Element[] | null | undefined;
    title?: string;
    text: string;
    tip?: string;
  };
  pause?: () => boolean;
  pauseTip?: string;
  block?: () => string;
  lock?: () => boolean;
  skipLink?: string;
  sides?: ('top' | 'bottom' | 'left' | 'right')[];
  clip?: () => Element | null | undefined;
  popW?: number;
  sub?: {
    label: string;
    open: () => boolean;
    enter?: () => void;
    after?: () => number | undefined;
    note?: () => { title?: string; text: string; find?: () => Element | null | undefined } | null;
    steps: TourStep[];
  };
}

interface AigileTourApi {
  MIN_W: number;
  start: (opts: { label: string; steps: TourStep[]; onEnd?: (why: string) => void }) => void;
  stop: (why?: string) => void;
  active: () => boolean;
  notice: (opts: { text: string }) => void;
}

declare global {
  interface Window {
    AigileTour?: AigileTourApi;
    __tourCreatedAiId?: string;
  }
}

export interface TourContext {
  myProjects: string[];
  isAdmin: boolean;
  leadersOf: (pj: string) => string[];
  meId: string;
  currentRoute: () => { view: string; page: string; section?: string };
  goTo: (next: { view: string; page: string; section?: string }) => void;
  goTop: (page: string) => void;
}

const HELP_TOURS: Record<number, string> = {
  1: '讓你的 AI 加入',
  2: '跟著走一遍',
  6: '知識庫',
};

const shownEl = (selOrEl: string | Element | null | undefined): HTMLElement | null => {
  const e =
    typeof selOrEl === 'string'
      ? [...document.querySelectorAll<HTMLElement>(selOrEl)].find(el => el.getClientRects().length > 0)
      : (selOrEl as HTMLElement | null);
  return e && e.getClientRects().length > 0 ? e : null;
};

export function canKbTour(ctx: Pick<TourContext, 'myProjects' | 'isAdmin' | 'leadersOf' | 'meId'>): string {
  const ok = (pj: string) =>
    ctx.myProjects.includes(pj) && (ctx.isAdmin || ctx.leadersOf(pj).includes(ctx.meId));
  return ctx.myProjects.find(ok) ?? '';
}

function walkTourSteps(ctx: TourContext, proj: string): TourStep[] {
  const atMsgs = () => {
    const r = ctx.currentRoute();
    return r.page === 'messages' && (r.view === proj || ctx.myProjects[0] === proj);
  };
  const goMsgs = async () => {
    ctx.goTo({ view: proj, page: 'messages' });
    await new Promise(r => setTimeout(r, 100));
  };

  return [
    {
      at: atMsgs,
      go: goMsgs,
      skip: () => document.body.classList.contains('ro-here'),
      find: () => document.querySelector('.composer'),
      title: '在這裡交辦一件事',
      text: '開頭打 @，選你要交給的 AI，再寫要做什麼。導覽不會幫你送出，想試就自己按「送出」。',
    },
    {
      at: atMsgs,
      go: goMsgs,
      find: () => {
        const g = [...document.querySelectorAll('#messages .cgrp')].pop();
        if (!g) return null;
        const els = [g.querySelector('.cg-head'), g.querySelector('.gmsg')].filter((x): x is Element => !!x);
        return els.length ? els : null;
      },
      ready: () => !!document.querySelector('#messages > *'),
      title: 'AI 接單後，事情都串在這張卡下',
      text: 'AI 接單時會把這件事掛到一張卡上（還沒有卡就先開一張），之後的進度、問題、交件都接在這一串。點卡號可以看完整紀錄。',
      alt: {
        find: () => document.querySelector('#messages'),
        text: 'AI 接單後，這裡會出現一張卡，事情都串在卡下面。你還沒交辦過，所以現在是空的。',
      },
    },
    {
      at: atMsgs,
      go: goMsgs,
      find: () => document.querySelector('.sidebar [data-nav="inbox"]'),
      altIf: () => !shownEl('.sidebar [data-nav="inbox"] .inbox-badge'),
      title: '紅色數字＝有事等你',
      text: 'AI 做完交給你、或有事要問你，這裡就會加一。點進去就是所有要你處理的事。',
      alt: { text: '現在沒有事等你。AI 交件或問你時，這裡會出現紅色數字。' },
    },
    {
      at: () => ctx.currentRoute().page === 'inbox',
      go: async () => {
        ctx.goTo({ view: proj, page: 'inbox' });
        await new Promise(r => setTimeout(r, 100));
      },
      find: () => {
        const s = document.querySelector('#page-work .attention-group-verify, #page-work .wverify');
        if (!s) return null;
        const els = [s.querySelector('.wsugg-head'), s.querySelector('.attention-item, .ver-row')].filter(
          (x): x is Element => !!x,
        );
        return els.length ? els : null;
      },
      ready: () => !!(shownEl('#page-work .work-head') || shownEl('#topbar-title')),
      title: '看過回報，再按驗收通過',
      text: '點事項展開後，按「看回報」讀 AI 寫的說明。沒問題按「驗收通過」，需要重做就按「退回」並寫原因。',
      tip: '導覽到這裡結束，按鈕要你自己按。',
      alt: {
        find: () => shownEl('#page-work .work-head') || document.querySelector('#topbar-title'),
        text: 'AI 交件後，會出現在這裡的「要驗收」，點事項就能展開回報。',
        tip: '現在沒有要驗收的，等第一件交回來再試。',
      },
    },
  ];
}

function aiTourSteps(ctx: TourContext): TourStep[] {
  const menuOpen = () => !!document.querySelector('#av-menu');
  const openMenu = (want: boolean) => {
    window.dispatchEvent(new CustomEvent('aigile:av-menu', { detail: want }));
  };
  const atMyAi = () => ctx.currentRoute().page === 'myai';
  const goMyAi = async () => {
    openMenu(false);
    ctx.goTop('myai');
    await new Promise(r => setTimeout(r, 100));
  };
  const newForm = () => document.querySelector('#ai-form[data-new]');
  const createdDlg = () => document.querySelector('.modal[data-tour-created]');
  const anyModal = () => !!shownEl('.modal-back .modal, [role="dialog"]:not(.tour-pop)');
  const toField = (el: Element | null | undefined, frac = 1 / 3) => {
    const sc = el?.closest('.modal-body');
    if (!el || !sc) return;
    const r = el.getBoundingClientRect();
    const c = sc.getBoundingClientRect();
    sc.scrollTop += r.top - c.top - c.height * frac;
  };
  const inForm = (sel: string) => newForm()?.querySelector(sel);
  const SUB = {
    clip: () =>
      document.querySelector('#ai-form[data-new]')?.closest('.modal-body') ??
      document.querySelector('.modal-body'),
    sides: ['left', 'right', 'bottom', 'top'] as ('top' | 'bottom' | 'left' | 'right')[],
    popW: 288,
  };
  const formSteps: TourStep[] = [
    {
      ...SUB,
      find: () => inForm('[data-field="roleKey"]') ?? inForm('select[name="roleKey"]')?.closest('label'),
      prep: () => toField(inForm('[data-field="roleKey"]') ?? inForm('select[name="roleKey"]')),
      title: '先選角色範本',
      text: '選最接近的角色。下面的名稱和六題會照範本自動填好，之後都能改。',
      tip: '「角色顯示名稱」和「頭像」可以先不改。',
    },
    {
      ...SUB,
      find: () => inForm('.new-ai-proj')?.closest('.field'),
      prep: () => toField(inForm('.new-ai-proj')),
      title: '勾它要加入的專案',
      text: '至少勾一個。AI 只會在勾了的專案裡收訊息、做事。',
    },
    {
      ...SUB,
      find: () => {
        const f = newForm();
        if (!f) return null;
        const els = [
          f.querySelector('.group-title')?.parentElement,
          f.querySelector('input[name="name"]')?.closest('label'),
          f.querySelector('textarea')?.closest('label'),
        ].filter((x): x is HTMLElement => !!x);
        return els.length ? els : null;
      },
      prep: () => toField(inForm('.group-title'), 0.02),
      title: '六題是 AI 的工作守則',
      text: '範本已經幫你填好，第一次照預填的就可以。名稱、職責、要先問你的事，想改再改。',
      tip: '下面還有第 3～6 題，可以自己往下捲看看。',
    },
    {
      sides: SUB.sides,
      popW: SUB.popW,
      find: () => {
        const ft = newForm()?.closest('.modal')?.querySelector('.modal-foot');
        if (!ft || !newForm()) return null;
        const els = [ft.querySelector('[data-close]'), ft.querySelector('button[type="submit"]')].filter(
          (x): x is Element => !!x,
        );
        return els.length ? els : null;
      },
      title: '確認後按「建立 AI」',
      text: '導覽不會替你按。按下去建好後，會自動帶你到下一步，看怎麼把 AI 接上來。',
      tip: '按「取消」或 × 會回到第 2 步，什麼都不會建立。',
    },
  ];

  const rows = () => [...document.querySelectorAll<HTMLElement>('#ai-list .ma-item')];
  const listReady = () => {
    const l = document.querySelector('#ai-list');
    return !!l && !(l.children.length === 1 && l.firstElementChild?.matches('p.muted.small'));
  };
  let aiId = '';
  let pinned = false;
  const item = () => (aiId ? document.querySelector(`#ai-list [data-ma="${CSS.escape(aiId)}"]`) : null);
  const openConn = async () => {
    for (let k = 0; k < 30 && (!document.querySelector('#ai-list') || (pinned && !item())); k++) {
      await new Promise(r => setTimeout(r, 100));
    }
    if (!pinned) aiId = rows()[0]?.dataset.ma ?? '';
    const it = item();
    if (!it) return;
    if (!it.classList.contains('open')) it.querySelector<HTMLElement>('.ma-row')?.click();
    const tab = it.querySelector<HTMLElement>('.ma-tabs [data-tab="conn"]');
    if (tab && tab.getAttribute('aria-selected') !== 'true') tab.click();
    const fold = it.querySelector<HTMLDetailsElement>('.ma-fold[data-ma-adv^="line:"]');
    if (fold) fold.open = true;
  };
  const expired = () => !!item()?.querySelector('.ma-row .ma-st.bad');

  return [
    {
      at: menuOpen,
      go: async () => {
        openMenu(true);
        for (let k = 0; k < 20 && !menuOpen(); k++) await new Promise(r => setTimeout(r, 40));
      },
      find: () => document.querySelector('#av-menu [data-av="myai"]'),
      title: '你的 AI 都在「我的 AI」',
      text: '右上角頭像的選單裡有「我的 AI」，你名下的 AI 都在這裡。按「下一步」帶你過去。',
    },
    {
      at: atMyAi,
      go: goMyAi,
      prep: async () => {
        openMenu(false);
        for (let k = 0; k < 30 && !listReady(); k++) await new Promise(r => setTimeout(r, 100));
      },
      find: () => shownEl('[data-testid="ai-new"], #ai-new'),
      pause: () => anyModal() && !newForm() && !createdDlg(),
      sub: {
        label: '表單',
        open: () => !!newForm() || !!createdDlg(),
        enter: () => {
          window.__tourCreatedAiId = '';
        },
        note: () =>
          createdDlg()
            ? {
                text: 'AI 建好了。先關掉這個視窗，導覽接著帶你看怎麼接上它。',
                find: createdDlg,
              }
            : null,
        after: () => {
          if (window.__tourCreatedAiId) {
            aiId = window.__tourCreatedAiId;
            pinned = true;
            return 2;
          }
          return undefined;
        },
        steps: formSteps,
      },
      block: () => (listReady() && !rows().length ? '建好 AI 後就能繼續' : ''),
      lock: () => true,
      skipLink: '已經有 AI 了，跳過這步',
      title: '按「＋ 新增 AI」建一隻',
      text: '選一個角色範本、勾要加入的專案，按「建立 AI」。建好後導覽會接著帶你到下一步。',
      tip: '按「＋ 新增 AI」開始；已經有 AI 的話按下面的連結跳過。',
      pauseTip: '表單關掉後就能繼續。',
    },
    {
      at: atMyAi,
      go: goMyAi,
      prep: openConn,
      find: () => item()?.querySelector('.ma-tool')?.closest('.ma-f') ?? item()?.querySelector('.ma-tool'),
      title: '先選你的 AI 用哪個工具',
      text: '選了會記住，下次不用再選。opencode 等其他工具選「其他」。',
    },
    {
      at: atMyAi,
      go: goMyAi,
      prep: openConn,
      find: () =>
        item()?.querySelector('.ma-btns')?.closest('.ma-f') ??
        item()?.querySelector('.ma-tool')?.closest('.ma-f'),
      altIf: expired,
      title: '選一種接法接上',
      text: '建議按「在電腦上跑…」，之後在網頁按一下就能開；不想裝啟動器就用「自己貼一行」。接好後，這一列會顯示「在線」。',
      tip: '複製要你自己按；導覽不會碰你的 Token。',
      alt: {
        find: () => item()?.querySelector('.ma-row [data-act="reissue"]'),
        title: '先重發 Token',
        text: '這隻 AI 的 Token 過期了，先按「重發 Token」，再複製接入文字貼給它。',
        tip: '重發要你自己按；導覽不會碰你的 Token。',
      },
    },
  ];
}

function kbTourSteps(ctx: TourContext, proj: string): TourStep[] {
  const enc = encodeURIComponent(proj);
  let set: { aiId?: string; candidates?: Array<{ participantId: string; name: string }> } | null | undefined;
  let skill: { skillId: string; install?: { installed: number; target: number } } | null | undefined;

  const atKb = () => {
    const r = ctx.currentRoute();
    return r.page === 'files' && r.view === proj && !document.querySelector('#modal-root > *');
  };
  const filesTab = (tab: 'kb' | 'docs') =>
    shownEl(`[data-tb-files-tab="${tab}"]`) || shownEl(`[data-files-tab="${tab}"]`);
  const goKb = async () => {
    ctx.goTo({ view: proj, page: 'files' });
    await new Promise(r => setTimeout(r, 100));
  };
  const aiName = () => set?.candidates?.find(c => c.participantId === set?.aiId)?.name ?? '';

  return [
    {
      at: atKb,
      go: goKb,
      find: () => filesTab('kb'),
      title: '知識庫在「文件」的第一個分頁',
      text: '只有放進這裡的文件會被 AI 整理、被搜尋，回答會附出處。一般專案文件只存檔。',
    },
    {
      at: atKb,
      go: goKb,
      prep: async () => {
        try {
          set = await api(`/api/projects/${enc}/kb/settings`);
        } catch {
          set = null;
        }
      },
      find: () => (set !== undefined ? shownEl(`[data-nav-pset][data-pset="${CSS.escape(proj)}"]`) : null),
      ready: () => set !== undefined && !!filesTab('kb'),
      pause: () => ctx.currentRoute().page === 'settings',
      pauseTip: '回到知識庫後就能繼續。',
      get title() {
        return set?.aiId ? '整理 AI：' + aiName() : '先指定整理 AI';
      },
      get text() {
        return set?.aiId
          ? '這個專案已經指定好了。要換人，再從左側選單「設定」›「知識庫整理 AI」改。'
          : '按左側選單的「設定」，選「知識庫整理 AI」，挑一隻 AI 負責把文件寫成知識頁，建議用 PO 或 BA。導覽不會替你選。';
      },
      alt: {
        find: () => filesTab('kb'),
        text: '到專案設定「知識庫」分頁指定整理 AI（建議用 PO 或 BA），負責把文件寫成知識頁。',
      },
    },
    {
      at: atKb,
      go: goKb,
      prep: async () => {
        try {
          const data = await api<{
            items: Array<{
              skillId: string;
              project?: string;
              status?: string;
              template?: { name?: string };
              install?: { installed: number; target: number };
            }>;
          }>('/api/skills');
          skill =
            data.items.find(
              s => s.project === proj && s.template?.name === 'kb-curation' && s.status === 'published',
            ) ?? null;
        } catch {
          skill = null;
        }
      },
      find: () =>
        document.querySelector('.sk-drawer-wrap [data-sk-installs]') ??
        document.querySelector('#modal-root .sk-bar [data-sknew]'),
      ready: () => skill === null || skill !== undefined,
      title: '確認它裝了「知識庫整理」技能',
      text: '沒裝也會整理，但頁數少很多、也不會照規則問你。看到「已裝」才算好。',
      get tip() {
        return skill?.install && skill.install.installed < skill.install.target
          ? '還沒裝：請 AI 的主人到「我的 AI › 技能」按「同步」。'
          : '';
      },
      alt: {
        find: () => filesTab('kb'),
        title: '這個專案還沒有「知識庫整理」技能',
        text: '到「技能」新增並套用範本「知識庫整理」。沒裝也會整理，但頁數少很多、也不會照規則問你。',
        tip: '導覽不會替你按。',
      },
    },
    {
      at: atKb,
      go: goKb,
      find: () =>
        document.querySelector('#kb-form [data-kb-up]') ??
        document.querySelector('#kb-results .kb-empty-btns'),
      ready: () => !!document.querySelector('#kb-results > *'),
      sides: ['right', 'bottom', 'top', 'left'],
      title: '把文件放進知識庫',
      text: '新文件按「上傳到知識庫」；已經在專案文件的，到「專案文件」勾選後按「加入知識庫」。放進來的會自動排進整理卡。',
      alt: {
        find: () => filesTab('docs'),
        text: '已經在專案文件的，到「專案文件」勾選後按「加入知識庫」。放進來的會自動排進整理卡。',
      },
    },
    {
      at: () => ctx.currentRoute().page === 'inbox',
      go: async () => {
        ctx.goTo({ view: proj, page: 'inbox' });
        await new Promise(r => setTimeout(r, 100));
      },
      find: () => document.querySelector('.sidebar [data-nav="inbox"]'),
      title: '整理 AI 會來問你',
      text: '兩份文件規定不一樣時，整理 AI 會發 [需確認] 問你以哪份為準，出現在「要你處理」。選一個，它就照你的答案寫。',
      tip: '導覽到這裡結束。整理好的頁到 知識庫看，不對就按「退回」。',
    },
  ];
}

async function focusEntry(sel: string) {
  let placed = false;
  for (let k = 0; k < 40; k++) {
    const a = document.activeElement;
    const b = document.querySelector<HTMLElement>(sel);
    if (placed && a && a !== document.body && a.isConnected && !a.matches(sel)) return;
    if (b && shownEl(b) && a !== b) {
      b.focus();
      placed = true;
    }
    await new Promise(r => setTimeout(r, 50));
  }
}

export function startHelpTour(n: number, ctx: TourContext, from?: HTMLElement | null) {
  const T = window.AigileTour;
  if (!T || !HELP_TOURS[n] || window.innerWidth < T.MIN_W) return;
  if (n === 2 && !ctx.myProjects.length) {
    T.notice({ text: '你還沒加入專案。先到左側「申請加入專案」，加入後再回來。' });
    return;
  }
  const kbProj = n === 6 ? canKbTour(ctx) : '';
  if (n === 6 && !kbProj) return;

  const back = ctx.currentRoute();
  const proj = back.view && ctx.myProjects.includes(back.view) ? back.view : ctx.myProjects[0];
  const steps =
    n === 2
      ? walkTourSteps(ctx, proj)
      : n === 1
        ? aiTourSteps(ctx)
        : n === 6
          ? kbTourSteps(ctx, kbProj)
          : null;
  if (!steps) return;

  const entrySel = from?.classList.contains('ob-tour')
    ? `.ob .ob-tour[data-tour-start="${n}"]`
    : `.help-head [data-tour-start="${n}"]`;

  T.start({
    label: `第 ${n} 章\u3000${HELP_TOURS[n]}`,
    steps,
    onEnd: why => {
      if (why === 'restart') return;
      if (why === 'done' || why === 'close') {
        ctx.goTo({ view: back.view, page: back.page, section: back.section });
        void focusEntry(entrySel);
      }
      toast(`導覽結束。想再看一次，回說明第 ${n} 章按「帶我在畫面上走一次」`, 6000);
    },
  });
}
