import React, { useEffect, useState } from 'react';
import { apiRequest } from '../api';

// Shown before anything is uploaded. The text follows the server's real settings.
export default function PrivacyConsent({ kind, checked, onChange }) {
  const [info, setInfo] = useState(null);

  useEffect(() => {
    let alive = true;
    apiRequest('/api/health')
      .then((data) => alive && setInfo(data))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const aiOn = info?.ai_coach_enabled !== false;
  const days = info?.video_retention_days;
  let text;
  if (kind === 'video') {
    const keep =
      days > 0
        ? `The marked-up replay is deleted automatically after ${days} days; your scores stay.`
        : 'The marked-up replay stays in your history until you delete it.';
    const ai = aiOn
      ? 'The video is never sent to Google. If an AI key is set up, only your rep numbers and form notes go to Google Gemini to write tips.'
      : 'Nothing is sent to Google.';
    text = `I agree to have my video analyzed on this server. ${keep} ${ai}`;
  } else {
    const ai = aiOn
      ? 'If an AI key is set up, the marked-up photos are sent to Google Gemini to write tips.'
      : 'Nothing is sent to Google.';
    text = `I agree to have my photos analyzed on this server. They stay in your history until you delete them. ${ai}`;
  }

  return (
    <label className="consent-box">
      <input id={`consent-${kind}`} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{text}</span>
    </label>
  );
}
