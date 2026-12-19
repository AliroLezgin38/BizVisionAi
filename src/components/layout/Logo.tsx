export function Logo({ size = 24 }: { size?: number }) {
  return (
    <span className="inline-flex items-center gap-2.5 text-[17px] font-semibold tracking-[-0.03em] text-ink">
      <svg viewBox="0 0 24 24" width={size} height={size} fill="currentColor" aria-hidden="true">
        <rect x="3.4" y="10" width="4" height="11" rx="2" />
        <rect x="10" y="3" width="4" height="18" rx="2" />
        <rect x="16.6" y="7" width="4" height="14" rx="2" />
      </svg>
      <span>BizVision<span className="font-normal"> AI</span></span>
    </span>
  );
}
