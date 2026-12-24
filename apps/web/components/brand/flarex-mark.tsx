import { useId } from "react";

export function FlareXMark({ className = "h-6 w-6" }: { className?: string }) {
  const uid = useId();
  const duskId = `${uid}-dusk`;
  const topId = `${uid}-top`;
  const wingId = `${uid}-wing`;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 32 32"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={duskId} x1="0" y1="0" x2="32" y2="32" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#172B4D" />
          <stop offset="100%" stopColor="#0B1628" />
        </linearGradient>
        <linearGradient id={topId} x1="8" y1="8" x2="24" y2="14" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FEF08A" />
          <stop offset="65%" stopColor="#FDBA74" />
          <stop offset="100%" stopColor="#FB923C" />
        </linearGradient>
        <linearGradient id={wingId} x1="6" y1="6" x2="26" y2="26" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FDE047" />
          <stop offset="48%" stopColor="#FB923C" />
          <stop offset="100%" stopColor="#E11D48" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="7.5" fill={`url(#${duskId})`} />
      <path d="M9 8.5H23.5L21 13H13.5V15.2H19.8L17.6 19.2H13.5V24H9V8.5Z" fill="#FFFFFF" />
      <path d="M20.2 8.5H23.5L21 13H17.8L20.2 8.5Z" fill={`url(#${topId})`} opacity="0.95" />
      <path d="M21 19.2L24 24H19.4L17.6 21L21 19.2Z" fill={`url(#${wingId})`} />
    </svg>
  );
}
