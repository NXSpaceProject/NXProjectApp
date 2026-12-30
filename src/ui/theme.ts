import {useStore} from '../session/store';
import {settingsStore} from '../storage/settings';

/** Colores tomados del parche NX Project (assets/patch.png). */
export const C = {
  navy: '#002743',
  navyUp: '#0B3A5B',
  red: '#C80000',
  redDeep: '#8E0000',
  white: '#FFFFFF',
  mist: '#9DB8C4',
  flame: '#FF9B3C',
  paper: '#F2F5F6',
  inkSoft: '#46616F',
} as const;

export interface Ground {
  bg: string;
  /** Grupos de filas. */
  panel: string;
  /** Zona de acción y pestañas. */
  foot: string;
  ink: string;
  soft: string;
  /** Separadores. */
  line: string;
  /** Borde de algo que se toca: contrasta más que un separador. */
  edge: string;
  /** Pendiente, problema o acción que corta algo. */
  accent: string;
  /** Botón principal y pestaña activa. */
  solid: string;
  onSolid: string;
  mark: string;
  curve: string;
  /** Curva con la que se compara. */
  versus: string;
  burn: string;
}

const light: Ground = {
  bg: C.paper,
  panel: C.white,
  foot: C.white,
  ink: C.navy,
  soft: C.inkSoft,
  line: '#CBD7DC',
  edge: C.inkSoft,
  accent: C.red,
  solid: C.navy,
  onSolid: C.white,
  mark: C.navy,
  curve: C.red,
  versus: C.inkSoft,
  burn: 'rgba(200,0,0,0.07)',
};
const blue: Ground = {
  bg: C.navy,
  panel: C.navyUp,
  foot: C.navy,
  ink: C.white,
  soft: C.mist,
  line: 'rgba(199,213,218,0.24)',
  edge: C.mist,
  accent: C.flame,
  solid: C.white,
  onSolid: C.navy,
  mark: C.flame,
  curve: C.white,
  versus: C.flame,
  burn: 'rgba(255,255,255,0.08)',
};
export const themes = {light, blue} as const;
export type ThemeName = keyof typeof themes;
export const useTheme = (): Ground => useStore(settingsStore, s => themes[s.theme] ?? light);

/** Franja de estado: azul en los dos temas. */
export const band: Ground = blue;
/** Encendedor o motor activo. El rojo de pantalla completa no depende del tema ni se usa para otra cosa. */
export const live: Ground = {
  ...blue,
  bg: C.red,
  panel: C.red,
  foot: C.red,
  soft: '#FFD9D4',
  line: 'rgba(255,255,255,0.34)',
  edge: C.white,
  accent: C.white,
  onSolid: C.red,
};

export const F = {
  regular: 'SairaSemiCondensed-Regular',
  medium: 'SairaSemiCondensed-Medium',
  semi: 'SairaSemiCondensed-SemiBold',
  display: 'SairaExtraCondensed-SemiBold',
  heavy: 'SairaExtraCondensed-Bold',
} as const;

export const GUTTER = 16;
export const RADIUS = 10;
/** Ancho útil dentro de un grupo, sin su borde. */
export const panelWidth = (window: number): number => window - GUTTER * 2 - 2;
