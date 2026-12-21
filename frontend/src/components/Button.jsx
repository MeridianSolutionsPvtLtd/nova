import React from 'react';

const variants = {
  primary: 'bg-primary text-white hover:bg-primary-hover active:bg-primary-active',
  secondary: 'bg-transparent text-text-primary border border-border hover:border-primary/60 hover:bg-primary-light active:bg-primary-subtle',
  ghost: 'text-text-secondary hover:text-text-primary hover:bg-surface-subtle active:bg-surface-muted',
  danger: 'bg-danger text-white hover:bg-danger/85 active:bg-danger/70',
  success: 'bg-success text-white hover:bg-success/85 active:bg-success/70',
  outline: 'bg-transparent text-text-primary border border-border hover:bg-surface-subtle hover:border-primary/50 active:bg-surface-muted',
};

const sizes = {
  sm: 'px-3 py-1.5 text-xs',
  md: 'px-5 py-2.5 text-sm',
  lg: 'px-6 py-3 text-sm',
};

export default function Button({ children, variant = 'primary', size = 'md', className = '', ...props }) {
  return (
    <button
      className={`
        inline-flex items-center justify-center gap-2 font-semibold rounded-lg
        transition-all duration-200 cursor-pointer
        focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-canvas focus-visible:ring-primary/60
        disabled:opacity-50 disabled:cursor-not-allowed
        ${variants[variant] || variants.primary} ${sizes[size] || sizes.md} ${className}
      `}
      {...props}
    >
      {children}
    </button>
  );
}
