/** SRAS mark: a record card, three lines, the first one highlighted. */
export function BrandMark({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden>
      <rect width="64" height="64" rx="18" fill="#13294B" />
      <rect x="17" y="19" width="30" height="6" rx="3" fill="#FFB38A" />
      <rect x="17" y="29" width="22" height="6" rx="3" fill="#fff" opacity=".9" />
      <rect x="17" y="39" width="26" height="6" rx="3" fill="#fff" opacity=".55" />
    </svg>
  );
}

export function Brand() {
  return (
    <div className="flex items-center gap-2.5">
      <BrandMark />
      <span className="text-[19px] font-semibold tracking-[0.02em]">SRAS</span>
    </div>
  );
}
