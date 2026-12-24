import { cn } from "cn";

export function AuraLogo({
  size = "md",
  className,
}: {
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  const sizeClass =
    size === "lg"
      ? "size-12 rounded-2xl"
      : size === "sm"
        ? "size-7 rounded-lg"
        : "size-8 rounded-xl";

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={cn("shrink-0 shadow-sm", sizeClass, className)}
    >
      <defs>
        <linearGradient
          id="auraLogoBg"
          x1="6"
          y1="4"
          x2="58"
          y2="60"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#00C4BC" />
          <stop offset="55%" stopColor="#008E88" />
          <stop offset="100%" stopColor="#005652" />
        </linearGradient>
        <linearGradient
          id="auraLogoGold"
          x1="38"
          y1="12"
          x2="54"
          y2="28"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#FDB94E" />
          <stop offset="100%" stopColor="#F7941D" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill="url(#auraLogoBg)" />
      <circle
        cx="32"
        cy="32"
        r="22"
        stroke="white"
        strokeOpacity="0.24"
        strokeWidth="1.5"
        strokeDasharray="4 4"
      />
      <path
        d="M19.5 47L29.6 18.2C30.4 16 33.6 16 34.4 18.2L44.5 47"
        stroke="white"
        strokeWidth="5.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M24 37.5H40"
        stroke="white"
        strokeWidth="4.4"
        strokeLinecap="round"
      />
      <circle cx="47.5" cy="17" r="4.8" fill="url(#auraLogoGold)" />
    </svg>
  );
}
