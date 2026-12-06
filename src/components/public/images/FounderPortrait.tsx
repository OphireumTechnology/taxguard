import React from 'react';
import { BRAND_ASSETS } from '../../../utils/assets';

interface FounderPortraitProps {
  size?: 'sm' | 'md' | 'lg' | 'full';
  priority?: boolean;
  showBadge?: boolean;
  caption?: string;
  className?: string;
}

export const FounderPortrait: React.FC<FounderPortraitProps> = ({
  size = 'md',
  priority = false,
  showBadge = false,
  caption,
  className = '',
}) => {
  const sizeClass =
    size === 'sm'
      ? 'w-28 h-28'
      : size === 'lg'
        ? 'w-72 h-80'
        : size === 'full'
          ? 'w-full aspect-[4/5]'
          : 'w-56 h-64';

  return (
    <figure className={`relative overflow-hidden rounded-2xl border border-[#D4A843]/40 bg-[#071A2E] shadow-2xl ${className}`}>
      <img
        src={BRAND_ASSETS.destriaFounderPortrait}
        alt="Desmond Hinds, Founder and Chief Executive Officer of Destria Tax Services, LLC"
        loading={priority ? 'eager' : 'lazy'}
        decoding="async"
        className={`${sizeClass} object-cover object-top block`}
      />
      {showBadge && (
        <div className="px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#D4A843] bg-[#06182B]/90 border-t border-slate-700/70">
          Founder &amp; Managing Principal
        </div>
      )}
      {caption && (
        <figcaption className="px-4 py-3 text-xs font-medium text-[#E5B552] bg-[#06182B]/90 border-t border-slate-700/70">
          {caption}
        </figcaption>
      )}
    </figure>
  );
};
