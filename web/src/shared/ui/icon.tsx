// 舊版畫面用的線條圖示（路徑照搬）
const ICONS = {
  overview: <path d="M3 16h14M5 13V9m5 4V4m5 9V7" />,
  messages: <path d="M3 5a2 2 0 012-2h10a2 2 0 012 2v7a2 2 0 01-2 2H9l-4 3v-3a2 2 0 01-2-2V5z" />,
  timeline: <path d="M4 4v16m3-13h8M7 12h12M7 17h6" />,
  work: (
    <>
      <rect x="3" y="3" width="6" height="14" rx="1.5" />
      <rect x="11" y="3" width="6" height="9" rx="1.5" />
    </>
  ),
  inbox: <path d="M3 11l2-6h10l2 6v5H3v-5zm0 0h4l1 2h4l1-2h4" />,
  team: (
    <>
      <circle cx="7" cy="7" r="3" />
      <circle cx="14" cy="8" r="2" />
      <path d="M2 16c0-3 2-5 5-5s5 2 5 5m0-4c2-2 5-1 6 2" />
    </>
  ),
  files: <path d="M5 2h7l4 4v12H5V2zm7 0v4h4" />,
  settings: (
    <>
      <circle cx="10" cy="10" r="2.5" />
      <path d="M10 2.5v2.2M10 15.3v2.2M2.5 10h2.2M15.3 10h2.2M4.7 4.7l1.6 1.6M13.7 13.7l1.6 1.6M4.7 15.3l1.6-1.6M13.7 6.3l1.6-1.6" />
      <circle cx="10" cy="10" r="5.3" />
    </>
  ),
};
export function NavIcon({ name }: { name: keyof typeof ICONS }) {
  return (
    <svg
      className="ni-ico"
      width="20"
      height="20"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {ICONS[name]}
    </svg>
  );
}

const UI_ICONS = {
  home: <path d="M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z" />,
  todo: <path d="M4 13l2.5-8h11L20 13v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1zM4 13h4l1.5 2.5h5L16 13h4" />,
};
export function UiIcon({ name }: { name: keyof typeof UI_ICONS }) {
  return (
    <svg
      className="ui-ico"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {UI_ICONS[name]}
    </svg>
  );
}
