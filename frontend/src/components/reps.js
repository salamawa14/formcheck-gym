/** What a counted rep says and how it is tagged, the same on the result panel and in History. */
export function repSummary(r) {
  const status = r.status || (r.correct ? 'good' : 'fix'); // sets saved before the status existed
  const score = r.rep_score; // null: this camera angle cannot score the rep
  const fallback = {
    good: 'Great rep — smooth and controlled!',
    fix: 'Focus on full range and steady posture',
    partial: 'Nothing wrong in what this angle shows',
  }[status];
  const lines = r.plain_issues?.length ? r.plain_issues : [status === 'partial' ? fallback : r.plain_feedback || fallback];
  const percent = score == null ? '' : ` · ${score}%`;
  if (status === 'partial') return { lines, tag: 'Partly checked', tone: 'partial' };
  if (status === 'good') return { lines, tag: `Good${percent}`, tone: 'good' };
  return { lines, tag: `Needs Fix${percent}`, tone: score != null && score < 62 ? 'bad' : 'warn' };
}
