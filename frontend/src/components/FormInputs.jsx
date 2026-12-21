import React, { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';

export function Input({ label, id, type, className = '', inputClassName = '', ...props }) {
  const isPassword = type === 'password';
  const [revealed, setRevealed] = useState(false);
  const Icon = revealed ? EyeOff : Eye;

  return (
    <div className={className}>
      {label && <label htmlFor={id} className="label-text">{label}</label>}
      <div className="relative">
        <input
          id={id}
          type={isPassword && revealed ? 'text' : type}
          className={`input-field ${isPassword ? 'pr-11' : ''} ${inputClassName}`}
          {...props}
        />
        {isPassword && (
          <button
            type="button"
            onClick={() => setRevealed((value) => !value)}
            className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-md text-text-muted hover:text-text-primary cursor-pointer"
            aria-label={revealed ? 'Hide password' : 'Show password'}
            aria-pressed={revealed}
          >
            <Icon size={16} />
          </button>
        )}
      </div>
    </div>
  );
}

export function Textarea({ label, id, rows = 4, className = '', inputClassName = '', ...props }) {
  return (
    <div className={className}>
      {label && <label htmlFor={id} className="label-text">{label}</label>}
      <textarea
        id={id}
        rows={rows}
        className={`input-field resize-none ${inputClassName}`}
        {...props}
      />
    </div>
  );
}

export function Select({ label, id, options = [], className = '', ...props }) {
  return (
    <div className={className}>
      {label && <label htmlFor={id} className="label-text">{label}</label>}
      <select id={id} className="input-field" {...props}>
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>{opt.label}</option>
        ))}
      </select>
    </div>
  );
}

export function Checkbox({ label, id, checked, onChange, className = '' }) {
  return (
    <label htmlFor={id} className={`flex items-center gap-2.5 cursor-pointer ${className}`}>
      <input
        type="checkbox"
        id={id}
        checked={checked}
        onChange={onChange}
        className="w-4 h-4 text-primary border-border rounded focus:ring-2 focus:ring-primary/20 cursor-pointer accent-primary"
      />
      <span className="text-sm text-text-primary select-none">{label}</span>
    </label>
  );
}
