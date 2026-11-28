import React from 'react';

export function LoadingStatus({ children, compact = false }) {
  return (
    <p className={compact ? 'loading-status compact' : 'loading-status'} role="status">
      <span className="loading-spinner" aria-hidden="true" />
      {children}
    </p>
  );
}
