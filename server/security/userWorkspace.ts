import crypto from 'node:crypto';
import { getSupabaseAdmin } from '../db/supabase.ts';

export interface UserFolder {
  id: string;
  name: string;
  description: string;
  color: string;
  instructions: string;
  defaultModelId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface UserFoldersStore {
  folders: UserFolder[];
  conversationMap: Record<string, string | null>;
}

export interface UserAiPreferences {
  avatarText: string;
  accentColor: string;
  aboutUser: string;
  customInstructions: string;
  tone: 'natural' | 'profesional' | 'cercano' | 'didactico';
  responseLength: 'breve' | 'media' | 'detallada';
  language: 'auto' | 'es' | 'en' | 'pt';
  useCustomPreferences: boolean;
}

export function defaultUserAiPreferences(): UserAiPreferences {
  return {
    avatarText: '',
    accentColor: '#E53935',
    aboutUser: '',
    customInstructions: '',
    tone: 'natural',
    responseLength: 'media',
    language: 'auto',
    useCustomPreferences: true,
  };
}

function foldersKey(userId: string): string {
  return `user_folders_v1_${userId}`;
}

function prefsKey(userId: string): string {
  return `user_prefs_v1_${userId}`;
}

export async function loadUserFoldersStore(userId: string): Promise<UserFoldersStore> {
  const supabase = getSupabaseAdmin();
  if (!supabase) return { folders: [], conversationMap: {} };

  const { data } = await supabase
    .from('system_settings')
    .select('value')
    .eq('key', foldersKey(userId))
    .maybeSingle();

  if (!data?.value || typeof data.value !== 'object' || Array.isArray(data.value)) {
    return { folders: [], conversationMap: {} };
  }

  const raw = data.value as Partial<UserFoldersStore>;
  return {
    folders: Array.isArray(raw.folders) ? raw.folders : [],
    conversationMap:
      raw.conversationMap && typeof raw.conversationMap === 'object' && !Array.isArray(raw.conversationMap)
        ? raw.conversationMap
        : {},
  };
}

export async function saveUserFoldersStore(
  userId: string,
  store: UserFoldersStore,
): Promise<UserFoldersStore> {
  const supabase = getSupabaseAdmin()!;
  const { error } = await supabase.from('system_settings').upsert({
    key: foldersKey(userId),
    value: store,
    description: 'Carpetas y proyectos personales de conversaciones por usuario.',
    updated_by: userId,
    updated_at: new Date().toISOString(),
  });
  if (error) throw error;
  return store;
}

export function createFolderRecord(input: {
  name: string;
  description?: string;
  color?: string;
  instructions?: string;
  defaultModelId?: string | null;
}): UserFolder {
  const now = new Date().toISOString();
  return {
    id: crypto.randomUUID(),
    name: input.name.trim(),
    description: (input.description ?? '').trim(),
    color: input.color ?? '#E53935',
    instructions: (input.instructions ?? '').trim(),
    defaultModelId: input.defaultModelId || null,
    createdAt: now,
    updatedAt: now,
  };
}

export async function loadUserAiPreferences(userId: string): Promise<UserAiPreferences> {
  const defaults = defaultUserAiPreferences();
  const supabase = getSupabaseAdmin();
  if (!supabase) return defaults;

  const { data } = await supabase
    .from('system_settings')
    .select('value')
    .eq('key', prefsKey(userId))
    .maybeSingle();

  if (!data?.value || typeof data.value !== 'object' || Array.isArray(data.value)) {
    return defaults;
  }

  return {
    ...defaults,
    ...(data.value as Partial<UserAiPreferences>),
  };
}

export async function saveUserAiPreferences(
  userId: string,
  patch: Partial<UserAiPreferences>,
): Promise<UserAiPreferences> {
  const current = await loadUserAiPreferences(userId);
  const merged: UserAiPreferences = {
    ...current,
    ...patch,
  };
  const supabase = getSupabaseAdmin()!;
  const { error } = await supabase.from('system_settings').upsert({
    key: prefsKey(userId),
    value: merged,
    description: 'Preferencias personales de respuesta de IA y perfil por usuario.',
    updated_by: userId,
    updated_at: new Date().toISOString(),
  });
  if (error) throw error;
  return merged;
}
