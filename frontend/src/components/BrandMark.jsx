import React from 'react';

/** A joint with its measured angle. */
export default function BrandMark() {
  return (
    <svg viewBox="0 0 28 28" className="brand-mark" aria-hidden="true">
      <path className="limb" d="M6 5 L9 22 L24 19" />
      <path className="angle" d="M7.7 14.5 A8 8 0 0 1 16.8 20.4" />
      <circle cx="9" cy="22" r="3" />
    </svg>
  );
}
