import React from 'react';
import { Ban } from 'lucide-react';

/** Movements that were not the chosen exercise: no rep, no score, and the reason why. */
export default function NotCounted({ items }) {
  if (!items?.length) return null;
  return (
    <div className="not-counted" role="status">
      {items.map((item) => (
        <div key={`${item.at_sec}-${item.reason}`} className="rep-item">
          <div className="not-counted-text">
            <Ban size={18} aria-hidden="true" />
            <span>{item.reason}</span>
          </div>
          <span className="status-tag bad">Not counted</span>
        </div>
      ))}
    </div>
  );
}
