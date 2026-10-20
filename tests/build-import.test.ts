import { describe, expect, it } from 'vitest';
import { extractBuildPlan } from '../src/main/build-plan';
import { BuildImporter, catalogText, itemSetMaps, purchasableItems, resolveItems, resolveRunes, resolveSpells, similarity, type Catalog } from '../src/main/lcu/build-importer';
import type { BuildPlan } from '../src/shared/contracts';

// A small slice of the real client data (pt-BR names, real ids).
const styles = [
  { id: 8100, name: 'Dominação', allowedSubStyles: [8000, 8200], slots: [
    { type: 'kKeyStone', perks: [8112, 8128] },
    { type: 'kMixedRegularSplashable', perks: [8126, 8139, 8143] },
    { type: 'kMixedRegularSplashable', perks: [8137, 8140, 8141] },
    { type: 'kMixedRegularSplashable', perks: [8135, 8105, 8106] },
    { type: 'kStatMod', perks: [5008, 5005, 5007] },
    { type: 'kStatMod', perks: [5008, 5010, 5001] },
    { type: 'kStatMod', perks: [5011, 5013, 5001] },
  ] },
  { id: 8200, name: 'Feitiçaria', allowedSubStyles: [8000, 8100], slots: [
    { type: 'kKeyStone', perks: [8214, 8229] },
    { type: 'kMixedRegularSplashable', perks: [8224, 8226, 8275] },
    { type: 'kMixedRegularSplashable', perks: [8210, 8234, 8233] },
    { type: 'kMixedRegularSplashable', perks: [8237, 8232, 8236] },
    { type: 'kStatMod', perks: [5008, 5005, 5007] },
    { type: 'kStatMod', perks: [5008, 5010, 5001] },
    { type: 'kStatMod', perks: [5011, 5013, 5001] },
  ] },
];
const perkNames: Array<[number, string]> = [
  [8112, 'Eletrocutar'], [8128, 'Colheita Sombria'], [8126, 'Golpe Desleal'], [8139, 'Gosto de Sangue'], [8143, 'Impacto Repentino'],
  [8137, 'Sexto Sentido'], [8140, 'Lembranças Aterrorizantes'], [8141, 'Sentinela Profunda'], [8135, 'Caçador de Tesouros'], [8105, 'Caça Incansável'], [8106, 'Caça Suprema'],
  [8214, 'Invocar Aery'], [8229, 'Cometa Arcano'], [8224, 'Arcanista do Axioma'], [8226, 'Faixa de Fluxo de Mana'], [8275, 'Manto de Nimbus'],
  [8210, 'Transcendência'], [8234, 'Celeridade'], [8233, 'Foco Absoluto'], [8237, 'Chamuscar'], [8232, 'Caminhar Sobre as Águas'], [8236, 'Tempestade Crescente'],
  [5008, 'Força Adaptativa'], [5005, 'Velocidade de Ataque'], [5007, 'Aceleração de Habilidade'], [5010, 'Velocidade de Movimento'], [5001, 'Escalamento de Vida'], [5011, 'Vida'], [5013, 'Tenacidade e Resistência a Lentidão'],
];
const catalog: Catalog = {
  styles,
  perks: new Map(perkNames),
  items: [
    { id: 1001, name: 'Botas' }, { id: 1056, name: 'Anel de Doran' }, { id: 2003, name: 'Poção de Vida' },
    { id: 3020, name: 'Sapatos do Feiticeiro' }, { id: 3089, name: 'Capuz da Morte de Rabadon' },
    { id: 3157, name: 'Ampulheta de Zhonya' }, { id: 6655, name: 'Eco de Luden' },
  ],
  champions: new Map([[103, 'Ahri'], [157, 'Yasuo']]),
  // Real client data: event and Arena copies share names with the regular spells.
  spells: [
    { id: 4, name: 'Flash', modes: ['ARAM', 'KIWI', 'CLASSIC', 'URF'] }, { id: 2202, name: 'Flash', modes: ['CHERRY'] },
    { id: 14, name: 'Incendiar', modes: ['ARAM', 'KIWI', 'CLASSIC'] }, { id: 12, name: 'Teleporte', modes: ['CLASSIC', 'SWIFTPLAY'] },
    { id: 32, name: 'Marca', modes: ['KIWI', 'ARAM'] }, { id: 39, name: 'Marca', modes: ['SNOWURF'] }, { id: 7, name: 'Curar', modes: ['ARAM', 'KIWI', 'CLASSIC'] },
  ],
  book: new Map(),
};

const ahri: BuildPlan = {
  champion: 'Ahri',
  runes: {
    primaryTree: 'Dominação',
    primary: [{ name: 'Eletrocutar', id: 8112 }, { name: 'Gosto de Sangue' }, { name: 'Sexto Sentido' }, { name: 'Caça Suprema' }],
    secondaryTree: 'Feitiçaria',
    secondary: [{ name: 'Faixa de Fluxo de Mana' }, { name: 'Transcendência' }],
    shards: [{ name: 'Força Adaptativa' }, { name: 'Força Adaptativa' }, { name: 'Escalamento de Vida' }],
  },
  items: [
    { block: 'Itens iniciais', items: [{ name: 'Anel de Doran' }, { name: 'Poção de Vida' }, { name: 'Poção de Vida' }] },
    { block: 'Core', items: [{ name: 'Eco de Luden' }, { name: 'Ampulheta de Zhonya' }] },
  ],
};

describe('extractBuildPlan', () => {
  it('removes the leagueparca block from the text and keeps the plan', () => {
    const reply = 'Build forte.\n\n```leagueparca\n{"champion":"Ahri","items":[{"block":"Core","items":["Eco de Luden",{"name":"Ampulheta de Zhonya","id":3157}]}]}\n```';
    expect(extractBuildPlan(reply)).toEqual({
      text: 'Build forte.',
      build: { champion: 'Ahri', items: [{ block: 'Core', items: [{ name: 'Eco de Luden' }, { name: 'Ampulheta de Zhonya', id: 3157 }] }] },
    });
  });

  it('ignores malformed or empty blocks without breaking the reply', () => {
    expect(extractBuildPlan('Oi\n```leagueparca\n{nope\n```').build).toBeNull();
    expect(extractBuildPlan('Oi\n```leagueparca\n{"champion":"Ahri"}\n```')).toEqual({ text: 'Oi', build: null });
    expect(extractBuildPlan('Sem bloco')).toEqual({ text: 'Sem bloco', build: null });
  });

  it('reads spells and a skill order, dropping anything that is not a basic ability', () => {
    const reply = '```leagueparca\n{"champion":"Ryze","spells":["Flash",{"name":"Incendiar","id":14},"Curar"],"skills":{"start":["q","E","R","W"],"max":["Q","q","E","X"]}}\n```';
    expect(extractBuildPlan(reply).build).toEqual({
      champion: 'Ryze',
      spells: [{ name: 'Flash' }, { name: 'Incendiar', id: 14 }],
      skills: { start: ['Q', 'E', 'W'], max: ['Q', 'E'] },
    });
    expect(extractBuildPlan('```leagueparca\n{"champion":"Ryze","spells":["Flash"]}\n```').build).toBeNull();
  });

  it('repairs the JSON slips seen in real replies instead of losing the build', () => {
    // From a live Luna reply without the catalog: words in place of unknown ids.
    const reply = 'Fontes: lolalytics.\n```leagueparca\n{"champion":"Ahri","runes":{"primaryTree":"Dominação","primary":[{"name":"Eletrocutar","id":8112},{"name":"Globos Oculares","id": eyeball}],"secondaryTree":"Feitiçaria","secondary":[{"name":"Faixa de Fluxo de Mana","id":"8226"}],"shards":[]},"items":[{"block":"Core","items":[{"name":"Tempestade Crescente","id": stormsurge},{"name":"Chama Sombria","id":4645},]}]}\n```';
    expect(extractBuildPlan(reply)).toEqual({
      text: 'Fontes: lolalytics.',
      build: {
        champion: 'Ahri',
        runes: { primaryTree: 'Dominação', primary: [{ name: 'Eletrocutar', id: 8112 }, { name: 'Globos Oculares' }], secondaryTree: 'Feitiçaria', secondary: [{ name: 'Faixa de Fluxo de Mana', id: 8226 }], shards: [] },
        items: [{ block: 'Core', items: [{ name: 'Tempestade Crescente' }, { name: 'Chama Sombria', id: 4645 }] }],
      },
    });
    // Another live reply also forgot the last "]}".
    const cut = '```leagueparca\n{"champion":"Ahri","spells":[{"name":"Flash","id":4},{"name":"Marca","id":32}],"items":[{"block":"Core","items":[{"name":"Eco de Luden","id":6655}]},{"block":"Situacionais","items":[{"name":"Ampulheta de Zhonya","id":3157}]}\n```';
    expect(extractBuildPlan(cut).build?.items?.map(block => block.block)).toEqual(['Core', 'Situacionais']);
    expect(extractBuildPlan('```leagueparca\n{"champion":"Ahri","items":[}\n```').build).toBeNull();
    // Names that merely contain "id" stay as they are.
    expect(extractBuildPlan('```leagueparca\n{"champion":"Ahri","items":[{"block":"Core","items":[{"name":"\\"id\\": nada","id":6655},]}]}\n```').build?.items?.[0].items).toEqual([{ name: '"id": nada', id: 6655 }]);
  });

  it('bounds untrusted sizes', () => {
    const many = Array.from({ length: 30 }, () => '"Eco de Luden"').join(',');
    const plan = extractBuildPlan(`\`\`\`leagueparca\n{"champion":"Ahri","items":[{"block":"Core","items":[${many}]}]}\n\`\`\``).build!;
    expect(plan.items![0].items).toHaveLength(12);
  });
});

describe('name matching', () => {
  it('does not take a short item that is only contained in the wanted name', () => {
    expect(similarity('Botas do Feiticeiro', 'Botas')).toBeLessThan(0.72);
  });

  it('resolves sloppy item names, ids and quantities', () => {
    const result = resolveItems([{ block: 'Core', items: [{ name: 'Botas do Feiticeiro' }, { name: 'Chapéu Mortal de Rabadon' }, { name: 'Sombras', id: 3157 }, { name: 'Poção de Vida' }, { name: 'poção de vida' }, { name: 'Espada Inventada' }] }], catalog);
    expect(result.blocks[0].items).toEqual([{ id: '3020', count: 1 }, { id: '3089', count: 1 }, { id: '3157', count: 1 }, { id: '2003', count: 2 }]);
    expect(result.notes).toEqual(['não encontrei “Espada Inventada”']);
  });

  it('builds a valid rune page in client order', () => {
    expect(resolveRunes(ahri.runes!, catalog)).toEqual({
      primaryStyleId: 8100, subStyleId: 8200,
      selectedPerkIds: [8112, 8139, 8137, 8106, 8226, 8210, 5008, 5008, 5001],
      notes: [],
    });
  });

  it('fills an invented minor rune with the row default and says so, but needs a real keystone', () => {
    const page = resolveRunes({ ...ahri.runes!, primary: [{ name: 'Eletrocutar' }, { name: 'Golpe Baixo' }, { name: 'Sexto Sentido' }, { name: 'Caçador Supremo' }] }, catalog);
    expect(page.selectedPerkIds.slice(0, 4)).toEqual([8112, 8126, 8137, 8106]);
    expect(page.notes).toEqual(['Dominação linha 1: usei Golpe Desleal']);
    expect(() => resolveRunes({ ...ahri.runes!, primary: [{ name: 'Runa Inventada' }] }, catalog)).toThrow();
  });

  it('keeps one purchasable entry per item name', () => {
    expect(purchasableItems([
      { id: 771056, name: 'Anel de Doran', inStore: true, displayInItemSets: false },
      { id: 1056, name: 'Anel de Doran', inStore: true, displayInItemSets: true, requiredChampion: '' },
      { id: 3040, name: 'Abraço de Seraph', inStore: false, displayInItemSets: true },
    ])).toEqual([{ id: 1056, name: 'Anel de Doran' }]);
  });
});

describe('summoner spells', () => {
  it('keeps Flash on the key the player already uses', () => {
    expect(resolveSpells([{ name: 'Flash' }, { name: 'Incendiar' }], catalog.spells, 'CLASSIC', [14, 4])).toEqual([14, 4]);
    expect(resolveSpells([{ name: 'Incendiar' }, { name: 'Flash' }], catalog.spells, 'CLASSIC', [4, 7])).toEqual([4, 14]);
    expect(resolveSpells([{ name: 'Flash' }, { name: 'Curar' }], catalog.spells, 'CLASSIC', [12, 14])).toEqual([4, 7]);
  });

  it('only picks spells of the mode, by name or id', () => {
    expect(resolveSpells([{ name: 'Flash' }, { name: 'Marca', id: 39 }], catalog.spells, 'KIWI', [4, 32])).toEqual([4, 32]);
    expect(() => resolveSpells([{ name: 'Flash' }, { name: 'Teleporte' }], catalog.spells, 'KIWI', [4, 7])).toThrow('Teleporte');
    expect(() => resolveSpells([{ name: 'Flash' }, { name: 'Flash' }], catalog.spells, 'CLASSIC', [4, 7])).toThrow();
  });

  it('lists the spells and where they exist in the catalog text', () => {
    const text = catalogText(catalog);
    expect(text).toContain("Feitiços: Flash (4), Incendiar (14), Teleporte (12, só Summoner's Rift), Marca (32, só ARAM), Curar (7)");
    expect(text).not.toContain('2202');
  });
});

describe('itemSetMaps', () => {
  it('shows the set on the map of the game, or everywhere when unknown', () => {
    expect(itemSetMaps(11)).toEqual([11]);
    expect(itemSetMaps(12)).toEqual([12]);
    expect(itemSetMaps(null)).toEqual([]);
    expect(itemSetMaps(21)).toEqual([]);
    expect(() => itemSetMaps(30)).toThrow('Arena');
  });
});

describe('BuildImporter', () => {
  type Set = { title: string; uid: string; associatedChampions: number[]; associatedMaps?: number[]; blocks?: Array<{ type: string; items: unknown[] }> };
  function fakeClient(pages: Array<{ id: number; name: string; current?: boolean; isEditable?: boolean }>, canAdd: boolean, initialSets?: Set[]) {
    const calls: Array<{ method: string; path: string; body?: unknown }> = [];
    let itemSets: Set[] = initialSets ?? [
      { title: 'Parça: Ahri', associatedChampions: [103], uid: 'old' },
      { title: 'Blitz: Yasuo', associatedChampions: [157], uid: 'blitz' },
    ];
    const client = {
      request: async <T>(method: string, path: string, body?: unknown): Promise<T> => {
        calls.push({ method, path, body });
        if (path === '/lol-perks/v1/styles') return styles as T;
        if (path === '/lol-perks/v1/perks') return perkNames.map(([id, name]) => ({ id, name })) as T;
        if (path === '/lol-game-data/assets/v1/items.json') return catalog.items.map(item => ({ ...item, inStore: true, displayInItemSets: true })) as T;
        if (path === '/lol-game-data/assets/v1/champion-summary.json') return [{ id: 103, name: 'Ahri' }, { id: 157, name: 'Yasuo' }] as T;
        if (path === '/lol-game-data/assets/v1/summoner-spells.json') return catalog.spells.map(spell => ({ id: spell.id, name: spell.name, gameModes: spell.modes })) as T;
        if (path === '/lol-champ-select/v1/session') return { localPlayerCellId: 3, myTeam: [{ cellId: 3, spell1Id: 7, spell2Id: 4 }] } as T;
        if (path === '/lol-champ-select/v1/session/my-selection' && method === 'PATCH') return undefined as T;
        if (path === '/lol-perks/v1/pages' && method === 'GET') return pages as T;
        if (path === '/lol-perks/v1/inventory') return { canAddCustomPage: canAdd } as T;
        if (path.startsWith('/lol-perks/v1/pages')) return { id: 77, current: true, isValid: true } as T;
        if (path === '/lol-summoner/v1/current-summoner') return { summonerId: 42 } as T;
        if (path === '/lol-item-sets/v1/item-sets/42/sets' && method === 'GET') return { accountId: 9, itemSets } as T;
        if (path === '/lol-item-sets/v1/item-sets/42/sets' && method === 'PUT') { itemSets = (body as { itemSets: typeof itemSets }).itemSets; return undefined as T; }
        throw new Error(`Unexpected ${method} ${path}`);
      },
    };
    return { client, calls, sets: () => itemSets };
  }
  const writes = (calls: Array<{ method: string; path: string }>) => calls.filter(call => call.method !== 'GET').map(call => `${call.method} ${call.path}`);

  it('creates a new current page when there is room', async () => {
    const fake = fakeClient([{ id: 1, name: 'Blitz: Yasuo', current: true, isEditable: true }], true);
    const message = await new BuildImporter(fake.client).apply(ahri, 'runes');
    expect(writes(fake.calls)).toEqual(['POST /lol-perks/v1/pages']);
    expect(fake.calls.find(call => call.method === 'POST')?.body).toMatchObject({ name: 'Parça: Ahri', primaryStyleId: 8100, subStyleId: 8200, current: true });
    expect(message).toContain('Runas aplicadas');
  });

  it('reuses its own page instead of taking another slot', async () => {
    const fake = fakeClient([{ id: 5, name: 'Parça: Yasuo', isEditable: true }, { id: 1, name: 'Blitz', current: true, isEditable: true }], true);
    await new BuildImporter(fake.client).apply(ahri, 'runes');
    expect(writes(fake.calls)).toEqual(['PUT /lol-perks/v1/pages/5']);
  });

  it('overwrites the current page only when there is no free slot, and says which', async () => {
    const fake = fakeClient([{ id: 1, name: 'Minha página', current: true, isEditable: true }], false);
    const message = await new BuildImporter(fake.client).apply(ahri, 'runes');
    expect(writes(fake.calls)).toEqual(['PUT /lol-perks/v1/pages/1']);
    expect(message).toContain('substituiu a página “Minha página”');
  });

  it('replaces its item set for the champion and keeps the others', async () => {
    const fake = fakeClient([], true);
    const message = await new BuildImporter(fake.client).apply(ahri, 'items');
    expect(writes(fake.calls)).toEqual(['PUT /lol-item-sets/v1/item-sets/42/sets']);
    const sets = fake.sets();
    expect(sets.map(set => set.title)).toEqual(['Parça: Ahri', 'Blitz: Yasuo']);
    expect(sets[0].uid).not.toBe('old');
    expect(sets[0].associatedChampions).toEqual([103]);
    expect(sets[0].associatedMaps).toEqual([]);
    expect(sets[0].blocks?.[0]).toMatchObject({ type: 'Itens iniciais', items: [{ id: '1056', count: 1 }, { id: '2003', count: 2 }] });
    expect(message).toContain('4 itens');
    expect(message).toContain('qualquer mapa');
  });

  it('saves an ARAM game build for the Howling Abyss, next to the Summoner\'s Rift one', async () => {
    const summonersRift = { title: 'Parça: Ahri', associatedChampions: [103], associatedMaps: [11], uid: 'sr' };
    const fake = fakeClient([], true, [summonersRift, { title: 'U.GG - Ahri', associatedChampions: [103], associatedMaps: [12], uid: 'ugg' }]);
    const message = await new BuildImporter(fake.client).apply(ahri, 'items', { mapId: 12 });
    const sets = fake.sets();
    expect(sets.map(set => set.title)).toEqual(['Parça: Ahri · ARAM', 'Parça: Ahri', 'U.GG - Ahri']);
    expect(sets[0].associatedMaps).toEqual([12]);
    expect(message).toContain('Howling Abyss');

    await new BuildImporter(fake.client).apply(ahri, 'items', { mapId: 12 });
    expect(fake.sets().map(set => set.title)).toEqual(['Parça: Ahri · ARAM', 'Parça: Ahri', 'U.GG - Ahri']);
    await new BuildImporter(fake.client).apply(ahri, 'items', { mapId: 11 });
    expect(fake.sets().map(set => [set.title, set.associatedMaps])).toEqual([['Parça: Ahri', [11]], ['Parça: Ahri · ARAM', [12]], ['U.GG - Ahri', [12]]]);
    expect(fake.sets()[0].uid).not.toBe('sr');
  });

  it('sets the summoner spells of champion select, Flash on the same key', async () => {
    const fake = fakeClient([], true);
    const message = await new BuildImporter(fake.client).apply({ ...ahri, spells: [{ name: 'Flash' }, { name: 'Incendiar' }] }, 'spells', { mapId: 11, gameMode: 'CLASSIC' });
    expect(writes(fake.calls)).toEqual(['PATCH /lol-champ-select/v1/session/my-selection']);
    expect(fake.calls.at(-1)?.body).toEqual({ spell1Id: 14, spell2Id: 4 });
    expect(message).toBe('Feitiços aplicados: Incendiar e Flash (Flash na mesma tecla de antes).');
  });

  it('turns a build into the in-game path: no starting items, no consumables, each item once', async () => {
    const items = [
      { id: 1056, name: 'Anel de Doran', priceTotal: 400, inStore: true, displayInItemSets: true, from: [] },
      { id: 2003, name: 'Poção de Vida', priceTotal: 50, inStore: true, displayInItemSets: true, categories: ['Consumable'] },
      { id: 6655, name: 'Eco de Luden', priceTotal: 2750, inStore: true, displayInItemSets: true, from: [3802] },
      { id: 3157, name: 'Ampulheta de Zhonya', priceTotal: 3250, inStore: true, displayInItemSets: true, from: [1058, 2420] },
    ];
    const client = {
      request: async <T>(_method: string, path: string): Promise<T> => {
        if (path === '/lol-perks/v1/styles') return styles as T;
        if (path === '/lol-perks/v1/perks') return perkNames.map(([id, name]) => ({ id, name })) as T;
        if (path === '/lol-game-data/assets/v1/items.json') return items as T;
        return [] as T;
      },
    };
    const plan = await new BuildImporter(client).livePlan({
      champion: 'Ahri',
      items: [
        { block: 'Itens iniciais', items: [{ name: 'Anel de Doran' }, { name: 'Poção de Vida' }] },
        { block: 'Core', items: [{ name: 'Eco de Luden' }, { name: 'Poção de Vida' }, { name: 'Ampulheta de Zhonya' }] },
        { block: 'Situacionais', items: [{ name: 'Ampulheta de Zhonya' }] },
      ],
      skills: { start: ['Q', 'E', 'W'], max: ['Q', 'W', 'E'] },
    });
    expect(plan.path).toEqual([{ id: 6655, name: 'Eco de Luden' }, { id: 3157, name: 'Ampulheta de Zhonya' }]);
    expect(plan.book.get(3157)).toEqual({ name: 'Ampulheta de Zhonya', price: 3250, from: [1058, 2420] });
    expect(plan.book.has(2003)).toBe(false);
    expect(plan.skills?.max).toEqual(['Q', 'W', 'E']);
  });

  it('refuses item sets in Arena without touching the client', async () => {
    const fake = fakeClient([], true);
    await expect(new BuildImporter(fake.client).apply(ahri, 'items', { mapId: 30 })).rejects.toThrow('Arena');
    expect(writes(fake.calls)).toEqual([]);
  });

  it('refuses a champion the client does not know', async () => {
    const fake = fakeClient([], true);
    await expect(new BuildImporter(fake.client).apply({ ...ahri, champion: 'Campeão Inventado' }, 'items')).rejects.toThrow('não encontrado');
    expect(writes(fake.calls)).toEqual([]);
  });
});
