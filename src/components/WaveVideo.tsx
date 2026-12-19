const SOURCE =
  "https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20260818_072341_50851634-bbc3-4c33-9acc-7647d4db44aa.mp4";

/** Decorative background loop; stays on its first frame when motion is reduced. */
export function WaveVideo({ className }: { className: string }) {
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  return <video className={className} src={SOURCE} autoPlay={!still} muted loop playsInline preload="auto" aria-hidden="true" tabIndex={-1} />;
}
