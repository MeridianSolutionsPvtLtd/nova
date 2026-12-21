import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

function Arrow({ side, onClick }) {
  const isLeft = side === 'left';
  const Icon = isLeft ? ChevronLeft : ChevronRight;
  return (
    <div
      className={`pointer-events-none absolute inset-y-0 z-10 flex items-center ${
        isLeft ? 'left-0 pr-1' : 'right-0 pl-1'
      } bg-surface`}
    >
      <button
        type="button"
        onClick={onClick}
        aria-label={isLeft ? 'Scroll left' : 'Scroll right'}
        className="pointer-events-auto flex h-7 w-7 items-center justify-center rounded-full border border-border bg-surface text-text-secondary shadow-md transition-colors hover:border-primary/60 hover:text-primary cursor-pointer"
      >
        <Icon size={15} />
      </button>
    </div>
  );
}

/**
 * Horizontal row without a scrollbar: an arrow appears on whichever side has
 * more content. Swipe, trackpad and keyboard scrolling keep working.
 */
export default function ScrollRow({ as: Row = 'div', className = '', wrapperClassName = '', children, ...props }) {
  const ref = useRef(null);
  const [more, setMore] = useState({ left: false, right: false });

  const measure = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const left = el.scrollLeft > 1;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
    setMore((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
  }, []);

  // Content can change width on any render (new tabs, longer values)
  useEffect(measure);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [measure]);

  const move = (direction) => {
    const el = ref.current;
    el?.scrollBy({ left: direction * Math.max(160, el.clientWidth * 0.7), behavior: 'smooth' });
  };

  return (
    <div className={`relative min-w-0 ${wrapperClassName}`}>
      {more.left && <Arrow side="left" onClick={() => move(-1)} />}
      <Row ref={ref} onScroll={measure} className={`no-scrollbar overflow-x-auto ${className}`} {...props}>
        {children}
      </Row>
      {more.right && <Arrow side="right" onClick={() => move(1)} />}
    </div>
  );
}
