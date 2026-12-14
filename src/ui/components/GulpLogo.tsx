interface GulpLogoProps {
  decorative?: boolean;
}

export function GulpLogo({ decorative = false }: GulpLogoProps) {
  return (
    <span className="font-display inline-flex items-center gap-2 text-[24px] leading-none font-extrabold tracking-[-0.04em] text-[var(--ink)]">
      <svg
        viewBox="0 0 64 64"
        className="h-8 w-8 shrink-0"
        role={decorative ? undefined : "img"}
        aria-label={decorative ? undefined : "Gulp logo: a frog peeking out of a bowl"}
        aria-hidden={decorative || undefined}
        fill="none"
        stroke="#10291C"
        strokeWidth="3"
        strokeLinejoin="round"
      >
        <g className={decorative ? undefined : "gulp-eye"}>
          <circle cx="23" cy="20" r="8" fill="#8CE99A" />
          <circle cx="24" cy="20" r="3" fill="#10291C" stroke="none" />
        </g>
        <g className={decorative ? undefined : "gulp-eye"}>
          <circle cx="41" cy="20" r="8" fill="#8CE99A" />
          <circle cx="40" cy="20" r="3" fill="#10291C" stroke="none" />
        </g>
        <path d="M12 38c0-10 9-17 20-17s20 7 20 17z" fill="#8CE99A" />
        <path d="M6 36h52c0 14-11.6 24-26 24S6 50 6 36z" fill="#10291C" />
      </svg>
      <span>gulp</span>
    </span>
  );
}
