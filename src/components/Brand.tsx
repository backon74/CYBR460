export function BrandMark({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden>
      <rect width="64" height="64" rx="18" fill="#14212B" />
      <path d="M18 48V30a14 14 0 0 1 28 0v18" fill="none" stroke="#D5F06B" strokeWidth="5" strokeLinecap="round" />
      <path d="M26 48V32a6 6 0 0 1 12 0v16" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" opacity=".85" />
    </svg>
  );
}

export function Brand() {
  return (
    <div className="flex items-center gap-2.5">
      <BrandMark />
      <span className="text-[19px] font-semibold tracking-[-0.02em]">Atrium</span>
    </div>
  );
}
