interface BrandMarkProps {
  className?: string;
}

export function BrandMark({ className = "h-7 w-7" }: BrandMarkProps) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <rect width="32" height="32" rx="7" className="fill-accent" />
      <rect x="7" y="8" width="7" height="6" rx="1.5" fill="#F8FAFC" />
      <rect x="16" y="8" width="9" height="6" rx="1.5" fill="#F8FAFC" fillOpacity="0.72" />
      <rect x="7" y="16" width="10" height="8" rx="1.5" fill="#F8FAFC" fillOpacity="0.88" />
      <circle cx="22.5" cy="21" r="2.5" stroke="#F8FAFC" strokeWidth="1.8" />
      <path d="M22.5 14v4.5" stroke="#F8FAFC" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}
