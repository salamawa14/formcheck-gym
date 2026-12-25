import React, { Suspense, lazy } from 'react';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';

// The movement model is downloaded only when a demo is first shown
const MotionStage = lazy(() => import('./stage/MotionStage'));

const POSTURE_ZONES = [
  { id: 'head', label: 'Head & Neck', y: 17, match: ['head'] },
  { id: 'shoulders', label: 'Shoulders', y: 31, match: ['uneven_shoulders'] },
  { id: 'spine', label: 'Upper Back', y: 44, match: ['rounded_shoulders', 'kyphosis', 'spine'] },
  { id: 'hips', label: 'Hips & Pelvis', y: 58, match: ['pelvic', 'hip'] },
  { id: 'knees', label: 'Knees', y: 76, match: ['knee'] },
];

// Exercise mode shows the 3D body performing the movement. Posture mode shows the alignment map.
export default function ExerciseDemoStage({
  mode = 'exercise', // 'exercise' | 'posture'
  exerciseId = 'squat',
  postureFindings = [],
  compact = false,
}) {
  if (mode === 'posture') {
    const findingIds = (postureFindings || []).map((f) => String(f.id || '').toLowerCase());
    const flaggedZoneCount = POSTURE_ZONES.filter((z) =>
      z.match.some((kw) => findingIds.some((fid) => fid.includes(kw)))
    ).length;
    return (
      <div
        className={`demo-3d-chassis posture-blueprint-chassis ${compact ? 'compact' : ''}`}
      >
        <div className="demo-3d-topbar">
          <div className="athlete-3d-badge static-badge">
            <span className="badge-dot" />
            <span>Posture alignment map</span>
          </div>
          <span className={`status-tag ${flaggedZoneCount === 0 ? 'good' : 'warn'}`}>
            {flaggedZoneCount === 0 ? 'Balanced' : `${flaggedZoneCount} Area${flaggedZoneCount > 1 ? 's' : ''} Flagged`}
          </span>
        </div>

        <div className="posture-map-grid">
          {/* Anatomical Plumb-Line Silhouette */}
          <div className="posture-silhouette-well">
            <svg viewBox="0 0 180 260" className="posture-silhouette-svg" role="img" aria-label="Posture alignment diagram">
              {/* Vertical Plumb Reference Line */}
              <line
                x1="90"
                y1="14"
                x2="90"
                y2="246"
                stroke="var(--brand-primary)"
                strokeWidth="1.6"
                strokeDasharray="4 4"
                opacity="0.7"
              />
              {/* Clean athletic body silhouette */}
              <g fill="var(--text-muted)" opacity="0.26">
                <circle cx="90" cy="34" r="17" />
                <rect x="82" y="50" width="16" height="14" rx="6" />
                <path d="M56 72 C56 64 124 64 124 72 L117 140 C116 148 64 148 63 140 Z" />
                <rect x="43" y="72" width="14" height="68" rx="7" />
                <rect x="123" y="72" width="14" height="68" rx="7" />
                <rect x="65" y="144" width="21" height="94" rx="10" />
                <rect x="94" y="144" width="21" height="94" rx="10" />
              </g>
              {/* Dynamic Alignment Nodes */}
              {POSTURE_ZONES.map((z) => {
                const flagged = z.match.some((kw) => findingIds.some((fid) => fid.includes(kw)));
                const cy = (z.y / 100) * 260;
                const color = flagged ? 'var(--bad-color)' : 'var(--good-color)';
                return (
                  <g key={z.id}>
                    <line x1="50" y1={cy} x2="130" y2={cy} stroke={color} strokeWidth="1.2" opacity="0.45" />
                    <circle cx="90" cy={cy} r={flagged ? 9 : 6} fill={color} opacity={flagged ? 0.25 : 0.2} />
                    <circle cx="90" cy={cy} r={flagged ? 5 : 3.6} fill={color} />
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Interactive Body Zone Checklist */}
          <div className="posture-zone-list">
            {POSTURE_ZONES.map((z) => {
              const matchedFinding = (postureFindings || []).find((f) =>
                z.match.some((kw) => String(f.id || '').toLowerCase().includes(kw))
              );
              return (
                <div
                  key={z.id}
                  className={`posture-zone-pill ${matchedFinding ? 'flagged' : 'ok'}`}
                >
                  {matchedFinding ? (
                    <AlertTriangle size={15} style={{ color: 'var(--bad-color)', flexShrink: 0 }} />
                  ) : (
                    <CheckCircle2 size={15} style={{ color: 'var(--good-color)', flexShrink: 0 }} />
                  )}
                  <div style={{ minWidth: 0 }}>
                    <div className="posture-zone-name">{z.label}</div>
                    <div className="posture-zone-status">
                      {matchedFinding ? matchedFinding.plain_title || matchedFinding.title : 'Aligned'}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  return (
    <Suspense
      fallback={
        <div className={`motion-demo ${compact ? 'compact' : ''}`}>
          <div className="motion-stage motion-loading" role="status">Loading movement…</div>
        </div>
      }
    >
      <MotionStage exerciseId={exerciseId} compact={compact} />
    </Suspense>
  );
}
