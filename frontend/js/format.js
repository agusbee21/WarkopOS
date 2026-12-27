export function formatRupiah(amount) {
  const value = Number(amount) || 0;
  return `Rp ${value.toLocaleString('id-ID')}`;
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function parseSqliteUtc(dateStr) {
  if (!dateStr) return new Date();
  // SQLite datetime('now') produces 'YYYY-MM-DD HH:MM:SS' in UTC
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(dateStr)) {
    return new Date(`${dateStr.replace(' ', 'T')}Z`);
  }
  return new Date(dateStr);
}

export function formatMinutesAgo(dateStr) {
  const created = parseSqliteUtc(dateStr);
  const diffMs = Math.max(0, Date.now() - created.getTime());
  const minutes = Math.floor(diffMs / 60000);
  if (minutes < 1) return 'Baru saja';
  if (minutes < 60) return `${minutes} mnt lalu`;
  const hours = Math.floor(minutes / 60);
  const rem = minutes % 60;
  return `${hours}j ${rem}m lalu`;
}

export function getElapsedMinutes(dateStr) {
  const created = parseSqliteUtc(dateStr);
  return Math.max(0, (Date.now() - created.getTime()) / 60000);
}

export function formatTimeWib(dateStr) {
  const d = parseSqliteUtc(dateStr);
  return d.toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
  });
}
