import React from 'react';
import { AlertTriangle, CheckCircle2, CircleDashed } from 'lucide-react';

const VIEW_NAMES = {
  front: 'filmed from the front',
  side: 'filmed from the side',
  diagonal: 'filmed at an angle',
};

/** Lists which form checks this camera angle could make, so nobody reads silence as approval. */
export default function CameraChecks({ data }) {
  if (!data?.checks?.length) return null;
  return (
    <div className="camera-checks">
      <div className="kpi-label">What the camera checked, {data.camera_views?.length > 1 ? 'filmed from more than one angle' : VIEW_NAMES[data.camera_view]}</div>
      {data.view_warning && (
        <p className="camera-warning" role="alert">
          <AlertTriangle size={16} aria-hidden="true" />
          <span>{data.view_warning}</span>
        </p>
      )}
      <ul>
        {data.checks.map((check) => (
          <li key={check.name} className={check.checked ? 'seen' : 'unseen'}>
            {check.checked ? (
              <CheckCircle2 size={16} aria-hidden="true" />
            ) : (
              <CircleDashed size={16} aria-hidden="true" />
            )}
            <span>
              {check.name}
              {check.checked ? check.note && ` (${check.note})` : `: not checked, ${check.tip}`}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
