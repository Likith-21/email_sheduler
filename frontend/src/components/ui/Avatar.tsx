import { useState } from 'react';

export function Avatar({ name, src, className = 'h-9 w-9' }: { name: string; src: string | null; className?: string }) {
  const [failed, setFailed] = useState(false);
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('');

  if (src && !failed) {
    return <img src={src} alt={name} referrerPolicy="no-referrer" onError={() => setFailed(true)} className={`${className} rounded-full object-cover`} />;
  }
  return (
    <span className={`${className} inline-flex items-center justify-center rounded-full bg-brand-100 text-xs font-bold text-brand-700`}>
      {initials || '?'}
    </span>
  );
}
