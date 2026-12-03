const SENDER_COLORS = [
  '#1f7aec', // blue
  '#e542a3', // pink
  '#00a884', // teal
  '#d97706', // amber
  '#7c3aed', // violet
  '#0891b2', // cyan
  '#dc2626', // red
  '#65a30d', // lime
  '#c026d3', // fuchsia
  '#ea580c', // orange
];

export function getSenderColor(sender: string): string {
  let hash = 0;
  for (let i = 0; i < sender.length; i++) {
    hash = (hash * 31 + sender.charCodeAt(i)) | 0;
  }
  return SENDER_COLORS[Math.abs(hash) % SENDER_COLORS.length];
}
