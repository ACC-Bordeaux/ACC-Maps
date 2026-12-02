const nf1 = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const nf0 = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });

export const formatKm = (m: number) => `${nf1.format(m / 1000)} km`;
export const formatMeters = (m: number | null) => (m === null ? '—' : `${nf0.format(m)} m`);
export const formatDate = (iso: string) =>
  new Date(iso.replace(' ', 'T') + 'Z').toLocaleDateString('fr-FR');
