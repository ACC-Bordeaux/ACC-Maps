export const PRATIQUES = ['route', 'gravel', 'vtt'] as const;
export type Pratique = (typeof PRATIQUES)[number];
export const PRATIQUE_LABELS: Record<Pratique, string> = {
  route: 'Route',
  gravel: 'Gravel',
  vtt: 'VTT',
};

/** Créneaux de sortie auxquels un parcours peut convenir. */
export const CRENEAUX = ['mer_courte', 'mer_longue', 'we_courte', 'we_longue'] as const;
export type Creneau = (typeof CRENEAUX)[number];
export const CRENEAU_LABELS: Record<Creneau, string> = {
  mer_courte: 'Mer. courte',
  mer_longue: 'Mer. longue',
  we_courte: 'WE courte',
  we_longue: 'WE longue',
};

export const RELIEFS = ['plat', 'vallonne', 'montagneux'] as const;
export type Relief = (typeof RELIEFS)[number];
export const RELIEF_LABELS: Record<Relief, string> = {
  plat: 'Plat',
  vallonne: 'Vallonné',
  montagneux: 'Montagneux',
};

/** Rose des vents à 8 directions, en français (O = ouest). */
export const DIRECTIONS = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'] as const;
export type Direction = (typeof DIRECTIONS)[number];
export const DIRECTION_LABELS: Record<Direction, string> = {
  N: 'Nord',
  NE: 'Nord-Est',
  E: 'Est',
  SE: 'Sud-Est',
  S: 'Sud',
  SO: 'Sud-Ouest',
  O: 'Ouest',
  NO: 'Nord-Ouest',
};

/** Point de tracé : [latitude, longitude]. */
export type LatLon = [number, number];
/** Point de profil : [distance cumulée en km, altitude en m]. */
export type ProfilePoint = [number, number];

/** Ce qui est calculé à partir du fichier GPX, rien à saisir. */
export interface GpxStats {
  distanceM: number;
  /** null si le fichier ne contient pas d'altitude */
  elevationGainM: number | null;
  elevationMinM: number | null;
  elevationMaxM: number | null;
  relief: Relief | null;
  outboundDirection: Direction;
  isLoop: boolean;
  pointCount: number;
}

export interface GpxAnalysis extends GpxStats {
  /** Tracé simplifié pour l'aperçu */
  track: LatLon[];
  /** Profil altimétrique ré-échantillonné ; vide sans altitude */
  profile: ProfilePoint[];
  suggestions: {
    name: string;
    pratique: Pratique | null;
    creneaux: Creneau[];
  };
}

/** Informations saisies par le mappeur. */
export interface ParcoursMeta {
  name: string;
  pratique: Pratique;
  creneaux: Creneau[];
}

export interface ParcoursSummary extends ParcoursMeta {
  id: number;
  fileName: string;
  distanceM: number;
  elevationGainM: number | null;
  relief: Relief | null;
  /** Miniature du tracé (≤ 60 points) */
  thumb: LatLon[];
  createdAt: string;
}

export interface Parcours extends ParcoursSummary, GpxStats {
  elevationMinM: number | null;
  elevationMaxM: number | null;
  track: LatLon[];
  profile: ProfilePoint[];
  updatedAt: string;
}

export interface ApiError {
  error: string;
  code?: string;
  /** Présent sur un doublon : parcours déjà au catalogue avec ce fichier */
  existingId?: number;
}
