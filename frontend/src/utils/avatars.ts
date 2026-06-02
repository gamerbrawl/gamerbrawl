/**
 * Avatar preimpostati: 8 icone Ionicons + un colore di sfondo.
 * Usati come avatar dell'utente al posto dell'iniziale.
 */
import { ComponentProps } from 'react';
import { Ionicons } from '@expo/vector-icons';

export type IoniconName = ComponentProps<typeof Ionicons>['name'];

export interface AvatarPreset {
  id: string;
  icon: IoniconName;
  bg: string;
  label: string;
}

export const AVATAR_PRESETS: AvatarPreset[] = [
  { id: 'rocket', icon: 'rocket', bg: '#6366F1', label: 'Razzo' },
  { id: 'owl', icon: 'sparkles', bg: '#F59E0B', label: 'Stella' },
  { id: 'book', icon: 'book', bg: '#10B981', label: 'Libro' },
  { id: 'brain', icon: 'bulb', bg: '#EC4899', label: 'Lampadina' },
  { id: 'flask', icon: 'flask', bg: '#0EA5E9', label: 'Scienza' },
  { id: 'music', icon: 'musical-notes', bg: '#A855F7', label: 'Musica' },
  { id: 'planet', icon: 'planet', bg: '#EF4444', label: 'Pianeta' },
  { id: 'trophy', icon: 'trophy', bg: '#EAB308', label: 'Trofeo' },
];

export const getAvatarPreset = (id?: string | null): AvatarPreset | undefined =>
  AVATAR_PRESETS.find(a => a.id === id);
