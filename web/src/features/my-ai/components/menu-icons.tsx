// 「⋯」選單的單色線條圖示（路徑照舊版）
const PATHS = {
  gauge: ['M4 17a8 8 0 0 1 16 0', 'M12 17l4-5'],
  edit: ['M4 20h4L19 9l-4-4L4 16z', 'M13.5 6.5l4 4'],
  skills: ['M4 9h16v10a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z', 'M8 9V6a1 1 0 0 1 1-1h2v4M13 9V5h2a1 1 0 0 1 1 1v3'],
  key: ['M4 16.5a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0-7 0', 'M10 14l9-9M16 8l2 2M14 10l1.5 1.5'],
  copy: ['M8 8h12v12H8z', 'M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2'],
  plug: ['M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4'],
  stop: ['M6 6h12v12H6z'],
  pause: ['M9 5v14M15 5v14'],
  play: ['M7 4l12 8-12 8z'],
  trash: ['M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3'],
  // rx=2 的螢幕外框寫成路徑
  monitor: ['M5 4h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z', 'M8 20h8M12 16v4'],
  monitorX: [
    'M5 4h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z',
    'M8 20h8M12 16v4M10 8l4 4M14 8l-4 4',
  ],
};
export type MenuIconName = keyof typeof PATHS;
export function MenuIcon({ name }: { name: MenuIconName }) {
  return (
    <svg
      className="ma-ico"
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {PATHS[name].map(d => (
        <path key={d} d={d} vectorEffect="non-scaling-stroke" />
      ))}
    </svg>
  );
}
