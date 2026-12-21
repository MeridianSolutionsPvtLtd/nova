import React from 'react';
import Skeleton from './Skeleton';

export default function SkeletonAgentCard({ variant = 'dashboard' }) {
  if (variant === 'catalog') {
    return (
      <div className="flex flex-col justify-between p-5 bg-surface border border-slate-200/90 rounded-2xl relative overflow-hidden shadow-xs h-full">
        <div>
          {/* Header: Icon + Title + Menu */}
          <div className="flex items-start justify-between gap-3 mb-2.5">
            <Skeleton variant="rounded" className="w-10 h-10 rounded-xl mt-0.5" />
            <Skeleton variant="text" className="h-5 flex-1 pr-1" />
            <Skeleton variant="rounded" className="w-8 h-8 rounded-lg" />
          </div>

          {/* Metadata Badges */}
          <div className="flex items-center gap-2 mb-3">
            <Skeleton variant="rounded" className="w-16 h-5 rounded-md" />
            <Skeleton variant="rounded" className="w-14 h-5 rounded-md" />
          </div>

          {/* Description */}
          <div className="space-y-1.5 mb-4">
            <Skeleton variant="text" className="h-3.5 w-full" />
            <Skeleton variant="text" className="h-3.5 w-4/5" />
          </div>
        </div>

        <div>
          {/* Date */}
          <div className="mb-3.5">
            <Skeleton variant="text" className="h-3 w-28" />
          </div>

          {/* Footer Actions: 2 Buttons */}
          <div className="pt-3 border-t border-border flex items-center gap-2.5">
            <Skeleton variant="rounded" className="h-9 flex-1 rounded-xl" />
            <Skeleton variant="rounded" className="h-9 flex-1 rounded-xl" />
          </div>
        </div>
      </div>
    );
  }

  // Dashboard variant
  return (
    <div className="flex flex-col justify-between p-5 bg-surface border border-border rounded-xl relative overflow-hidden shadow-xs">
      <div>
        {/* Top: Avatar + Live Badge */}
        <div className="flex items-start justify-between mb-4">
          <Skeleton variant="rounded" className="w-11 h-11 rounded-lg" />
          <Skeleton variant="rounded" className="w-14 h-5 rounded-full" />
        </div>

        {/* Middle: Title & Purpose */}
        <div className="mb-4">
          <Skeleton variant="text" className="h-5 w-3/4 mb-2" />
          <div className="space-y-1.5">
            <Skeleton variant="text" className="h-3.5 w-full" />
            <Skeleton variant="text" className="h-3.5 w-2/3" />
          </div>
        </div>
      </div>

      {/* Bottom: Date & Action icon */}
      <div className="flex items-center justify-between pt-3.5 border-t border-border">
        <Skeleton variant="text" className="h-3 w-20" />
        <Skeleton variant="rounded" className="w-4 h-4 rounded" />
      </div>
    </div>
  );
}
