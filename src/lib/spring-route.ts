/**
 * Spring ride, Freiburg to Nice: where each night lands.
 * Distances are rough cycling kilometres (rivers and quiet roads, not the motorway).
 * x / y are positions on the SpringRouteMap drawing (viewBox 0 0 473 736).
 */
export type SpringStop = {
  name: string;
  /** Riding day that ends here; 0 = the start */
  day: number;
  /** Rough kilometres ridden that day */
  km: number;
  x: number;
  y: number;
  /** Which side of the dot the label sits */
  side: 'left' | 'right' | 'above' | 'below';
};

export const springStops: SpringStop[] = [
  { name: 'Freiburg', day: 0, km: 0, x: 393.6, y: 112.6, side: 'above' },
  { name: 'Belfort', day: 1, km: 120, x: 322.5, y: 150.1, side: 'below' },
  { name: 'Besançon', day: 2, km: 125, x: 261.5, y: 191.7, side: 'below' },
  { name: 'Dijon', day: 3, km: 110, x: 190.1, y: 183, side: 'left' },
  { name: 'Tournus', day: 4, km: 105, x: 180.6, y: 261.8, side: 'right' },
  { name: 'Lyon', day: 5, km: 115, x: 175.1, y: 345, side: 'right' },
  { name: 'Valence', day: 6, km: 115, x: 179.2, y: 431.4, side: 'right' },
  { name: 'Orange', day: 7, km: 120, x: 173.2, y: 514.1, side: 'left' },
  { name: 'Aix-en-Provence', day: 8, km: 110, x: 219.5, y: 577.4, side: 'left' },
  { name: 'Fréjus', day: 9, km: 120, x: 313.3, y: 587.4, side: 'below' },
  { name: 'Nice', day: 10, km: 65, x: 351.5, y: 558.6, side: 'right' },
];

export const springTotalKm = springStops.reduce((sum, stop) => sum + stop.km, 0);
