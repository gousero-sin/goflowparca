import { readFile, writeFile } from 'node:fs/promises';
import { defaultSettings, settingChoices, type AppSettings } from '../shared/contracts';

/** A value the setting `key` accepts: on/off for most, one of its choices for the others (theme, Flash key). */
export function isSettingValue<K extends keyof AppSettings>(key: K, value: unknown): value is AppSettings[K] {
  const choices = settingChoices[key];
  return choices ? typeof value === 'string' && choices.includes(value) : typeof value === 'boolean';
}

/** Parses a saved settings file, keeping defaults for anything missing or malformed. */
export function parseSettings(raw: string | null): AppSettings {
  const settings = defaultSettings();
  if (!raw) return settings;
  try {
    const saved = JSON.parse(raw) as Partial<Record<string, unknown>>;
    const target = settings as Record<keyof AppSettings, unknown>;
    for (const key of Object.keys(settings) as Array<keyof AppSettings>) {
      if (isSettingValue(key, saved[key])) target[key] = saved[key];
    }
    // 0.2 had one switch for applying builds: turning it off kept every part off.
    if (saved.autoApplyBuilds === false && !['importRunes', 'importSpells', 'importItems'].some(key => key in saved)) {
      settings.importRunes = false;
      settings.importSpells = false;
      settings.importItems = false;
    }
  } catch { /* Corrupt file: fall back to defaults. */ }
  return settings;
}

export async function loadSettings(file: string): Promise<AppSettings> {
  try { return parseSettings(await readFile(file, 'utf8')); }
  catch { return parseSettings(null); }
}

export async function saveSettings(file: string, settings: AppSettings): Promise<void> {
  await writeFile(file, JSON.stringify(settings, null, 2), 'utf8');
}

export function isSettingKey(value: unknown): value is keyof AppSettings {
  return typeof value === 'string' && Object.hasOwn(defaultSettings(), value);
}
