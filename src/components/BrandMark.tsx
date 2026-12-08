export function BrandMark({ className = 'w-6 h-6' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 28 28"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect width="28" height="28" rx="8" fill="#0F766E" />
      <path
        d="M14 6.25L20.25 8.75V13.75C20.25 17.65 17.55 20.9 14 21.95C10.45 20.9 7.75 17.65 7.75 13.75V8.75L14 6.25Z"
        stroke="#FFFFFF"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
      <path
        d="M14 11V16.5M11.25 13.75H16.75"
        stroke="#CCFBF1"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
    </svg>
  );
}
