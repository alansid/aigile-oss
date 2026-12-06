export function Logo({ size }: { size: number }) {
  return (
    <svg className="logo" width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <rect width="64" height="64" rx="16" fill="#1d4ed8" />
      <path
        d="M12 16h22a6 6 0 0 1 6 6v9a6 6 0 0 1-6 6H22l-7 6v-6h-3a6 6 0 0 1-6-6v-9a6 6 0 0 1 6-6z"
        fill="#fff"
      />
      <path
        d="M28 27h24a6 6 0 0 1 6 6v10a6 6 0 0 1-6 6h-2v7l-8-7H28a6 6 0 0 1-6-6V33a6 6 0 0 1 6-6z"
        fill="#3b82f6"
      />
      <path
        d="M31 38l5 5 10-10"
        stroke="#fff"
        strokeWidth="5"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
