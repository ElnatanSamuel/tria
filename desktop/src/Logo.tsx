export function Logo({
  width,
  height,
  alt = "Tria",
  className,
}: {
  width?: number;
  height?: number;
  alt?: string;
  className?: string;
}) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="26 53 376 197"
      width={width}
      height={height}
      role={alt ? "img" : undefined}
      aria-label={alt || undefined}
      aria-hidden={alt ? undefined : true}
      className={className}
      style={{ flexShrink: 0, display: "block" }}
    >
      <g fill="var(--accent, #85e6a6)">
        <path d="M26 249C75 189 127 126 192 60C198 54 204 52 213 55C237 74 219 102 188 129C154 159 84 194 71 249Z" />
        <path d="M213 55Q217 56 220 60C237 89 261 117 266 143C272 173 204 197 185 249H103C110 200 185 169 218 126C237 102 238 80 213 55Z" />
        <path d="M248 106C272 147 285 157 311 145Q335 135 348 156C369 186 388 222 402 249H211C226 211 278 188 276 159Q276 144 248 106Z" />
      </g>
    </svg>
  );
}
