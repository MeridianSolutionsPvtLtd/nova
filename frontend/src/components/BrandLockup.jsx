import React from 'react';
import { Link } from 'react-router-dom';

/**
 * BrandLockup Component
 * 
 * Renders the unified Meridian – Nova product identity:
 * [Meridian Logo] + [Nova Wordmark]
 * 
 * - Uses the authentic /meridian-logo.png company mark on the left
 * - Positions the confident "Nova" product wordmark on the right
 * - Provides balanced vertical alignment, proportional scaling, and responsive sizing
 */
export default function BrandLockup({
  size = 'md',
  variant = 'light',
  collapsed = false,
  showWordmark = true,
  to,
  className = '',
}) {
  // Size-specific dimensions for logo, divider, and typography
  const sizeStyles = {
    sm: {
      logo: 'h-5 sm:h-6',
      icon: 'h-6 w-auto',
      divider: 'h-3.5',
      text: 'text-sm font-extrabold tracking-tight',
      gap: 'gap-2',
    },
    md: {
      logo: 'h-6 sm:h-7',
      icon: 'h-7 w-auto',
      divider: 'h-4',
      text: 'text-base sm:text-lg font-extrabold tracking-tight',
      gap: 'gap-2.5',
    },
    sidebar: {
      logo: 'h-8',
      icon: 'h-8 w-auto',
      divider: 'h-6',
      text: 'text-2xl font-extrabold tracking-tight',
      gap: 'gap-3',
    },
    lg: {
      logo: 'h-8 sm:h-9',
      icon: 'h-8 w-auto',
      divider: 'h-5',
      text: 'text-xl sm:text-2xl font-extrabold tracking-tight',
      gap: 'gap-3',
    },
    xl: {
      logo: 'h-10 sm:h-11',
      icon: 'h-10 w-auto',
      divider: 'h-6',
      text: 'text-2xl sm:text-3xl font-extrabold tracking-tight',
      gap: 'gap-3.5',
    },
  };

  const currentSize = sizeStyles[size] || sizeStyles.md;

  // Render collapsed icon-only mode (used in collapsed 70px sidebar)
  if (collapsed) {
    const iconContent = (
      <div className={`inline-flex items-center justify-center ${className}`} title="Meridian – Nova">
        {/* Crop the mark out of the transparent wordmark; the icon file has an opaque white background */}
        <span className={`block overflow-hidden transition-transform duration-200 hover:scale-105 ${size === 'lg' ? 'w-[33px] h-10' : 'w-[26px] h-8'}`}>
          <img src="/meridian-logo.png" alt="Meridian" className={`brand-logo w-auto max-w-none ${size === 'lg' ? 'h-10' : 'h-8'}`} />
        </span>
      </div>
    );

    return to ? (
      <Link to={to} className="focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/20 rounded-lg">
        {iconContent}
      </Link>
    ) : (
      iconContent
    );
  }

  // Dark variant (for dark footer / surfaces)
  const isDark = variant === 'dark';

  const lockupContent = (
    <div className={`inline-flex items-center ${currentSize.gap} select-none ${className}`}>
      {/* Company Logo Artwork */}
      <img
        src="/meridian-logo.png"
        alt="Meridian"
        className={`brand-logo ${currentSize.logo} w-auto object-contain shrink-0`}
      />

      {/* Subtle Visual Divider & Nova Wordmark */}
      {showWordmark && (
        <>
          <span
            className={`w-px ${currentSize.divider} ${
              isDark ? 'bg-white/20' : 'bg-slate-300'
            } shrink-0`}
            aria-hidden="true"
          />

          <span
            className={`
              ${currentSize.text}
              ${isDark ? 'text-white' : 'text-gradient'}
              font-display leading-none
            `}
          >
            Nova
          </span>
        </>
      )}
    </div>
  );

  if (to) {
    return (
      <Link
        to={to}
        className="focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/20 rounded-lg group inline-flex items-center transition-transform duration-200 hover:opacity-95"
        title="Meridian – Nova"
      >
        {lockupContent}
      </Link>
    );
  }

  return lockupContent;
}
