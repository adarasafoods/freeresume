import { useId } from 'react';

export function Logo({ className = 'size-8' }: { className?: string }) {
  const id = useId();
  return (
  <svg viewBox="0 0 64 64" className={className} aria-hidden>
    <defs><linearGradient id={id} x1="0" y1="0" x2="1" y2="1"><stop stopColor="#3b7bff" /><stop offset="1" stopColor="#7c4df0" /></linearGradient></defs>
    <rect width="64" height="64" rx="17" fill={`url(#${id})`} />
    <ellipse cx="32" cy="34" rx="21" ry="9.5" fill="none" stroke="#fff" strokeWidth="4" transform="rotate(-24 32 34)" />
    <path d="M32 13c6 8 9.5 12.700 9.500 18a9.500 9.500 0 0 1-19 0c0-5.300 3.500-10 9.500-18z" fill="#fff" />
    <circle cx="51" cy="24" r="4.500" fill="#fff" />
  </svg>
  );
}
