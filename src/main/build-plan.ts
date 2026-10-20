import type { BasicSkill, BuildPlan, BuildRef } from '../shared/contracts';

// The assistant ends build/rune answers with a fenced ```leagueparca JSON block.
// Model output is untrusted: this only shapes and bounds the data; ids are checked against the client later.
const blockPattern = /```leagueparca[^\n]*\n([\s\S]*?)```/i;

const text = (value: unknown, max = 60): string | null =>
  typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null;

function ref(value: unknown): BuildRef | null {
  if (typeof value === 'string') { const name = text(value); return name ? { name } : null; }
  if (typeof value !== 'object' || value === null) return null;
  const raw = value as { name?: unknown; id?: unknown };
  const name = text(raw.name);
  const number = typeof raw.id === 'string' && /^\d{1,9}$/.test(raw.id.trim()) ? Number(raw.id) : raw.id;
  const id = Number.isSafeInteger(number) && Number(number) > 0 ? Number(number) : undefined;
  if (!name && id === undefined) return null;
  return id === undefined ? { name: name ?? '' } : { name: name ?? '', id };
}

function refs(value: unknown, max: number): BuildRef[] {
  return Array.isArray(value) ? value.slice(0, max).map(ref).filter((item): item is BuildRef => item !== null) : [];
}

const basicSkills = new Set(['Q', 'W', 'E']);

/** "q", " E " → basic abilities only; `unique` for a max order. */
function skills(value: unknown, max: number, unique: boolean): BasicSkill[] {
  if (!Array.isArray(value)) return [];
  const keys = value.map(key => (typeof key === 'string' ? key.trim().toUpperCase() : '')).filter((key): key is BasicSkill => basicSkills.has(key));
  return (unique ? [...new Set(keys)] : keys).slice(0, max);
}

export function parseBuildPlan(raw: unknown): BuildPlan | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const data = raw as Record<string, unknown>;
  const champion = text(data.champion, 40);
  if (!champion) return null;
  const plan: BuildPlan = { champion };

  if (typeof data.runes === 'object' && data.runes !== null) {
    const runes = data.runes as Record<string, unknown>;
    const primary = refs(runes.primary, 4);
    const secondary = refs(runes.secondary, 2);
    if (primary.length && secondary.length) {
      plan.runes = {
        primaryTree: text(runes.primaryTree, 30) ?? undefined,
        primary,
        secondaryTree: text(runes.secondaryTree, 30) ?? undefined,
        secondary,
        shards: refs(runes.shards, 3),
      };
    }
  }

  if (Array.isArray(data.items)) {
    const blocks = data.items.slice(0, 8)
      .filter((block): block is Record<string, unknown> => typeof block === 'object' && block !== null)
      .map(block => ({ block: text(block.block, 40) ?? 'Itens', items: refs(block.items, 12) }))
      .filter(block => block.items.length);
    if (blocks.length) plan.items = blocks;
  }

  const spells = refs(data.spells, 2);
  if (spells.length === 2) plan.spells = spells;

  if (typeof data.skills === 'object' && data.skills !== null) {
    const raw = data.skills as Record<string, unknown>;
    const order = { start: skills(raw.start, 3, false), max: skills(raw.max, 3, true) };
    if (order.start.length || order.max.length) plan.skills = order;
  }

  return plan.runes || plan.items || plan.spells || plan.skills ? plan : null;
}

/** Appends the brackets a reply forgot to close at the end; anything else unbalanced is left alone. */
function closeBrackets(source: string): string {
  const open: string[] = [];
  let inString = false;
  for (let index = 0; index < source.length; index++) {
    const char = source[index];
    if (inString) {
      if (char === '\\') index++;
      else if (char === '"') inString = false;
    } else if (char === '"') inString = true;
    else if (char === '{') open.push('}');
    else if (char === '[') open.push(']');
    else if (char === '}' || char === ']') {
      if (open.pop() !== char) return source;
    }
  }
  return inString ? source : source.trimEnd() + open.reverse().join('');
}

/**
 * Slips seen in real replies: a word where an id number goes (`"id": stormsurge`, when the model does not
 * know it), trailing commas and the last brackets missing. Used only after a strict parse fails; a dropped
 * id leaves the name to decide.
 */
export function repairBlockJson(source: string): string {
  return closeBrackets(source
    .replace(/("id"\s*:\s*)(?!(?:true|false|null)\b)[A-Za-z_][\w.-]*/g, '$1null')
    .replace(/,(\s*[}\]])/g, '$1'));
}

const parseJson = (source: string): unknown => {
  try { return JSON.parse(source); }
  catch { return undefined; }
};

/** Splits an assistant reply into the text shown to the user and the build it proposes, if any. */
export function extractBuildPlan(reply: string): { text: string; build: BuildPlan | null } {
  const match = blockPattern.exec(reply);
  if (!match) return { text: reply, build: null };
  const shown = (reply.slice(0, match.index) + reply.slice(match.index + match[0].length)).trim();
  const raw = parseJson(match[1]) ?? parseJson(repairBlockJson(match[1]));
  return { text: shown || reply.trim(), build: raw === undefined ? null : parseBuildPlan(raw) };
}
