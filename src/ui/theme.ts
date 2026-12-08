import { useColorScheme } from 'react-native';
import type { Stroke } from '../data/types';

export interface Theme {
  dark: boolean;
  bg: string;
  card: string;
  border: string;
  text: string;
  textMuted: string;
  primary: string;
  primaryText: string;
  danger: string;
  dangerBg: string;
  warningBg: string;
  warningText: string;
  chart: string[];
}

const light: Theme = {
  dark: false,
  bg: '#F2F4F7',
  card: '#FFFFFF',
  border: '#D0D5DD',
  text: '#0B1220',
  textMuted: '#475467',
  primary: '#0052CC',
  primaryText: '#FFFFFF',
  danger: '#B42318',
  dangerBg: '#FEE4E2',
  warningBg: '#FEF0C7',
  warningText: '#7A2E0E',
  chart: ['#0052CC', '#C4320A', '#067647'],
};

const dark: Theme = {
  dark: true,
  bg: '#000000',
  card: '#121821',
  border: '#344054',
  text: '#FFFFFF',
  textMuted: '#B4BCC8',
  primary: '#4C9AFF',
  primaryText: '#00152E',
  danger: '#FF7A70',
  dangerBg: '#3D1210',
  warningBg: '#3D2E05',
  warningText: '#FEDF89',
  chart: ['#4C9AFF', '#FF9C66', '#47CD89'],
};

export function useTheme(): Theme {
  return useColorScheme() === 'dark' ? dark : light;
}

/** Same stroke colours everywhere. White text on all of them passes contrast. */
export const STROKE_STYLE: Record<Stroke, { label: string; short: string; color: string }> = {
  freestyle: { label: 'Freestyle', short: 'FR', color: '#1D4ED8' },
  backstroke: { label: 'Backstroke', short: 'BK', color: '#047857' },
  breaststroke: { label: 'Breaststroke', short: 'BR', color: '#B45309' },
  butterfly: { label: 'Butterfly', short: 'FL', color: '#7E22CE' },
  mixed: { label: 'Mixed', short: 'MIX', color: '#475467' },
};

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 };
export const radius = 12;
