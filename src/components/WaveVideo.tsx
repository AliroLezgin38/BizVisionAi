import wave from "./wave/wave.mp4";
import waveSmall from "./wave/wave-small.mp4";

/** Decorative background loop; stays on its first frame when motion is reduced. */
export function WaveVideo({ className }: { className: string }) {
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const small = window.matchMedia("(max-width: 900px)").matches;
  return <video className={className} src={small ? waveSmall : wave} autoPlay={!still} muted loop playsInline preload="auto" aria-hidden="true" tabIndex={-1} />;
}
