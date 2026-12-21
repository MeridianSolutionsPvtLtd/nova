import React from 'react';

export default function Card({ children, className = '', hover = true, ...props }) {
  return (
    <div
      className={`
        gcard p-5
        transition-all duration-200
        ${hover ? 'gcard-hover' : ''}
        ${className}
      `}
      {...props}
    >
      {children}
    </div>
  );
}
