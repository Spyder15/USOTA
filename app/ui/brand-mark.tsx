export function BrandMark({ compact = false }: { compact?: boolean }) {
  return (
    <span aria-hidden="true" className={`brand-mark${compact ? " brand-mark-compact" : ""}`}>
      <svg fill="none" viewBox="0 0 32 32">
        <path
          d="M5 18.2 14.8 15 24 6.8c1-.9 2.8-.2 2.4 1.2l-3.1 10.1 2.5 4.1c.5.8-.3 1.8-1.2 1.4l-5.3-2.2-6.7 2.1-.7-5.3-5.8 1.3c-.9.2-1.3-1-.5-1.3Z"
          fill="currentColor"
        />
      </svg>
    </span>
  );
}
