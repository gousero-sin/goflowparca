import { afterEach, describe, expect, it } from 'vitest';
import {
  AugmentCatalog, augmentBand, augmentScore, findOffer, marksLayout, nameKey, offerKey, offerText, rateOffer,
  type AugmentEvidence, type OfferedAugment, type ScreenLine, type ScreenText,
} from '../src/main/live/augment-offer';
import { AugmentWatch } from '../src/main/live/augment-watch';
import { parseScreenText, ScreenReader } from '../src/main/live/screen-reader';
import type { AugmentOffer, Sample } from '../src/shared/contracts';

// Ids as in the client: Arena's "Geladinho" is 44, ARAM: Desordem's is 1044.
const names = [
  { id: 1416, name: 'Alma Hextec' }, { id: 44, name: 'Geladinho' }, { id: 1044, name: 'Geladinho' }, { id: 1046, name: 'Alma Infernal' },
  { id: 1068, name: 'Recursão' }, { id: 1372, name: 'Eu sou Um Gatinho Bebê, Cadê a Mamãe?' }, { id: 3173, name: 'DOOM' },
  { id: 1337, name: 'Eu, Rei!' }, { id: 1004, name: 'Voltando ao Básico' }, { id: 1150, name: 'Pão com Geleia' }, { id: 1151, name: 'Pão com Queijo' },
];
const catalog = new AugmentCatalog(names, id => (id > 1000 ? 1 : 0));

// What the screen reader returned for a real 1920×1080 match (Hwei, level 12), band of `augmentBand`.
const line = (text: string, x: number, y: number, w: number, h: number): ScreenLine => ({ text, x, y, w, h });
const cards: ScreenLine[] = [
  line('Alma Hextec', 532, 436, 119, 16), line('Dano', 578, 467, 27, 8),
  line('Periodicamente, sua próxima Habilidade', 475, 510, 234, 13), line('ou Ataque que causa dano gera uma', 488, 527, 206, 13),
  line('explosão de raios que se propaga para os', 475, 544, 233, 13), line('inimigos, causando dano e Lentidão.', 489, 561, 206, 13),
  line('Geladinho', 912, 436, 95, 15), line('Utilidade', 937, 466, 45, 9),
  line('Seus efeitos de Lentidão reduzem a', 858, 510, 203, 11), line('Velocidade de Movimento em mais 75.', 848, 527, 224, 11),
  line('Alma Infernal', 1264, 436, 128, 16), line('Dano', 1314, 467, 27, 8),
  line('Vocé recebe Alma de Dragao Infernal,', 1216, 510, 222, 13), line('causando dano adicional aos inimigos', 1220, 527, 215, 13),
  line('atingidos por Habilidades ou Ataques.', 1219, 544, 218, 13),
];
const screen = (lines: ScreenLine[]): ScreenText => ({ width: 1920, height: 1080, lines });

describe('AugmentCatalog', () => {
  it('matches names whatever the accents, case and punctuation, and forgives a slip on longer names', () => {
    expect(nameKey('Eu, Rei!')).toBe('eurei');
    expect(catalog.match('alma hextec')?.id).toBe(1416);
    expect(catalog.match('Recursao')?.id).toBe(1068);
    expect(catalog.match('Voltando ao Basjco')?.id).toBe(1004); // One wrong letter in a long name.
    expect(catalog.match('Eu sou Um Gatinho Bebe, Cade a Mamae')?.id).toBe(1372);
  });

  it('refuses short or ambiguous texts', () => {
    expect(catalog.match('DOOM')?.id).toBe(3173);
    expect(catalog.match('DOQM')).toBeNull(); // Short names must be exact.
    expect(catalog.match('Dano')).toBeNull();
    expect(catalog.match('Pão com Gueijo')?.id).toBe(1151);
    const twins = new AugmentCatalog([{ id: 1, name: 'Aprimorar Zhonya' }, { id: 2, name: 'Aprimorar Zhonyo' }]);
    expect(twins.match('Aprimorar Zhonye')).toBeNull(); // One letter from two augments.
    expect(catalog.match('causando dano adicional aos inimigos')).toBeNull();
  });

  it('keeps the id this mode uses when two augments share a name', () => {
    expect(catalog.match('Geladinho')?.id).toBe(1044);
    expect(new AugmentCatalog(names).match('Geladinho')?.id).toBe(44);
  });
});

describe('findOffer', () => {
  it('finds the three cards of a real match, left to right', () => {
    expect(findOffer(screen(cards), catalog)).toEqual([
      { id: 1416, name: 'Alma Hextec', x: (532 + 119 / 2) / 1920, top: 436 / 1080 },
      { id: 1044, name: 'Geladinho', x: (912 + 95 / 2) / 1920, top: 436 / 1080 },
      { id: 1046, name: 'Alma Infernal', x: (1264 + 128 / 2) / 1920, top: 436 / 1080 },
    ]);
  });

  it('sees no offer in a match without cards, or in a lone augment name', () => {
    expect(findOffer(screen([line('SUBIU DE NÍVEL! +1', 825, 432, 133, 13), line('Gousero the Sin', 1040, 330, 90, 12)]), catalog)).toEqual([]);
    expect(findOffer(screen([line('Geladinho', 300, 600, 95, 15), line('ENRAIZADO', 1250, 552, 85, 13)]), catalog)).toEqual([]);
    // Two names far apart in height are not cards side by side.
    expect(findOffer(screen([line('Geladinho', 300, 350, 95, 15), line('Recursão', 900, 520, 90, 15)]), catalog)).toEqual([]);
    expect(findOffer({ width: 0, height: 0, lines: cards }, catalog)).toEqual([]);
  });

  it('reads a title that wraps onto two lines as one card', () => {
    const offer = findOffer(screen([
      line('Eu sou Um Gatinho Bebê,', 500, 428, 190, 16), line('Cadê a Mamãe?', 530, 448, 130, 16),
      line('Recursão', 915, 436, 90, 15), line('Eu, Rei!', 1290, 436, 76, 16),
    ]), catalog);
    expect(offer.map(card => card.id)).toEqual([1372, 1068, 1337]);
  });

  it('does not take the tips window, which names the same augments beside the cards, for more cards', () => {
    const echo = [...cards, line('Recursão', 1420, 440, 80, 14), line('Geladinho', 1500, 452, 80, 14)];
    expect(findOffer(screen(echo), catalog).map(card => card.name)).toEqual(['Alma Hextec', 'Geladinho', 'Alma Infernal']);
  });

  it('keeps two cards while the third is still turning, and the same key in any order', () => {
    const two = findOffer(screen(cards.filter(item => item.text !== 'Alma Infernal')), catalog);
    expect(two.map(card => card.id)).toEqual([1416, 1044]);
    expect(offerKey(two)).toBe(offerKey([...two].reverse()));
  });
});

const sample = (games: number, wins: number): Sample => ({ games, wins });
function evidence(extra: Partial<AugmentEvidence> = {}): AugmentEvidence {
  return {
    all: new Map([[1416, sample(500, 245)], [1044, sample(320, 161)], [1046, sample(460, 219)], [1068, sample(1200, 640)], [3173, sample(100, 40)]]),
    champion: new Map([[1416, sample(9, 5)], [1044, sample(10, 7)], [1046, sample(4, 4)]]),
    players: 20000, championPlayers: 134, baseline: 0.5, opgg: null, ...extra,
  };
}
const offered: OfferedAugment[] = [{ id: 1416, name: 'Alma Hextec', x: 0.31, top: 0.4 }, { id: 1044, name: 'Geladinho', x: 0.5, top: 0.4 }, { id: 1046, name: 'Alma Infernal', x: 0.69, top: 0.4 }];

describe('rating the offer', () => {
  it('prefers what wins and what the champion\'s players pick more than everyone', () => {
    const rated = rateOffer(offered, evidence());
    expect(rated.options.find(option => option.best)?.name).toBe('Geladinho');
    expect(rated.options.map(option => option.x)).toEqual([0.31, 0.5, 0.69]);
    expect(rated.top).toBe(0.4);
    // 30 of the champion's 134 players took it, far above its share among everyone.
    const loved = evidence({ champion: new Map([[1046, sample(30, 15)]]) });
    expect(augmentScore(1046, loved)).toBeGreaterThan(augmentScore(1046, evidence({ champion: new Map() })));
    expect(rateOffer(offered, loved).options.find(option => option.best)?.name).toBe('Alma Infernal');
  });

  it('lowers what OP.GG places in its lower tiers for the champion', () => {
    const base = evidence();
    const marked = evidence({ opgg: new Map([[1044, 5]]) });
    expect(augmentScore(1044, marked)).toBeCloseTo(augmentScore(1044, base) - 0.05);
    const rated = rateOffer(offered, marked);
    expect(rated.options.find(option => option.best)?.name).not.toBe('Geladinho');
    expect(rated.options.find(option => option.id === 1044)?.opggTier).toBe(5);
  });

  it('rates with OP.GG alone on a fresh install, and names no best one without any data', () => {
    const fresh: AugmentEvidence = { all: new Map(), champion: new Map(), players: 0, championPlayers: 0, baseline: 0.5, opgg: new Map([[1416, 4], [1046, 5]]) };
    const rated = rateOffer(offered, fresh);
    expect(rated.options.find(option => option.best)?.name).toBe('Geladinho'); // Missing from OP.GG's list: its two best tiers.
    const blind = rateOffer(offered, { ...fresh, opgg: null });
    expect(blind.options.some(option => option.best)).toBe(false);
    expect(offerText(blind, 'Hwei')).toContain('Ainda não tenho');
  });

  it('gives each card its tier among all the augments of the mode', () => {
    const rated = rateOffer([{ id: 1068, name: 'Recursão', x: 0.3, top: 0.4 }, { id: 3173, name: 'DOOM', x: 0.5, top: 0.4 }], evidence({ champion: new Map(), championPlayers: 0 }));
    expect(rated.options.map(option => [option.name, option.tier, option.best])).toEqual([['Recursão', 'S+', true], ['DOOM', 'D', false]]);
  });

  it('says what to take in a line', () => {
    const text = offerText(rateOffer(offered, evidence({ opgg: new Map([[1416, 4]]) })), 'Hwei');
    expect(text).toMatch(/^Pegue Geladinho \([SABCD+]+\): 50,3% em 320 jogos · com Hwei: 7V em 10\. OP\.GG põe Alma Hextec entre os fracos aqui\.$/);
  });
});

describe('marksLayout', () => {
  it('puts a strip right above the cards, each mark over its card', () => {
    const offer: AugmentOffer = rateOffer(findOffer(screen(cards), catalog), evidence());
    const { bounds, marks } = marksLayout(offer, { x: 1920, y: 0, width: 1920, height: 1080 });
    // The cards' top edge is at 193 px in that match: the strip ends just above it.
    expect(bounds.y + bounds.height).toBeGreaterThan(165);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(193);
    expect(bounds.x).toBeGreaterThanOrEqual(1920 + 420);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(1920 + 1500);
    expect(marks.map(mark => Math.round(mark.left * 100))).toEqual([15, 50, 85]);
  });
});

describe('AugmentWatch', () => {
  function watch(frames: Array<ScreenLine[] | null>) {
    const shown: Array<{ names: string[]; text: string }> = [];
    let cleared = 0;
    const instance = new AugmentWatch({
      scan: async band => { expect(band).toBe(augmentBand); const lines = frames.shift(); return lines ? screen(lines) : null; },
      catalog: async () => catalog,
      champion: () => ({ id: 910, name: 'Hwei' }),
      evidence: async () => evidence(),
      show: (offer, text) => shown.push({ names: offer.options.map(option => option.name), text }),
      clear: () => { cleared++; },
      log: () => undefined,
    });
    return { instance, shown, cleared: () => cleared };
  }
  const rerolled = cards.map(item => (item.text === 'Alma Infernal' ? { ...item, text: 'Recursão' } : item));

  it('rates the cards once when they appear, again on a reroll, and clears when they leave', async () => {
    const { instance, shown, cleared } = watch([[], cards, cards, rerolled, [], cards.slice(0, 2), [], []]);
    await instance.tick();
    expect(shown).toEqual([]);
    await instance.tick();
    await instance.tick();
    expect(shown).toHaveLength(1);
    expect(shown[0].text).toContain('Pegue Geladinho');
    await instance.tick();
    expect(shown[1].names).toEqual(['Alma Hextec', 'Geladinho', 'Recursão']);
    await instance.tick(); // One scan without cards: maybe an animation.
    await instance.tick(); // A title alone is not an offer either.
    expect(cleared()).toBe(1);
    await instance.tick();
    expect(cleared()).toBe(1);
  });

  it('waits for a second look when only two cards are read, and ignores failed scans', async () => {
    const two = cards.filter(item => item.text !== 'Alma Infernal');
    const { instance, shown, cleared } = watch([two, null, cards, null, two, two]);
    await instance.tick();
    await instance.tick();
    expect(shown).toEqual([]);
    await instance.tick();
    expect(shown[0].names).toHaveLength(3);
    await instance.tick(); // The game window could not be read: the marks stay.
    expect(cleared()).toBe(0);
    await instance.tick();
    expect(shown).toHaveLength(1);
    await instance.tick(); // The same two cards twice: an offer of two.
    expect(shown[1].names).toEqual(['Alma Hextec', 'Geladinho']);
  });

  it('clears the marks of a match that ended', async () => {
    const { instance, cleared } = watch([cards]);
    await instance.tick();
    instance.reset();
    instance.reset();
    expect(cleared()).toBe(1);
  });
});

describe('ScreenReader', () => {
  // Stand-ins for parca-eyes.exe: Node scripts that speak the same line protocol.
  const helper = (body: string) => ['-e', `const lines = require('readline').createInterface({ input: process.stdin }); lines.on('close', () => process.exit(0)); ${body}`];
  const running: ScreenReader[] = [];
  const reader = (args: string[], timeoutMs = 4000) => { const instance = new ScreenReader(process.execPath, args, timeoutMs); running.push(instance); return instance; };
  afterEach(() => { for (const instance of running.splice(0)) instance.stop(); });

  it('shapes the helper\'s answer and drops what is not a line of text', () => {
    expect(parseScreenText('{"width":1920,"height":1080,"lines":[{"text":"Geladinho","x":912,"y":436,"w":95,"h":15},{"text":5},null]}'))
      .toEqual({ width: 1920, height: 1080, lines: [{ text: 'Geladinho', x: 912, y: 436, w: 95, h: 15 }] });
    expect(parseScreenText('{"error":"window"}')).toBeNull();
    expect(parseScreenText('ready')).toBeNull();
  });

  it('asks for the band and returns the text, one scan at a time', async () => {
    const eyes = reader(helper(`console.log('ready'); lines.on('line', line => setTimeout(() => console.log(JSON.stringify({ width: 1920, height: 1080, lines: [{ text: line, x: 1, y: 2, w: 3, h: 4 }] })), 30));`));
    const first = eyes.scan(augmentBand);
    expect(await eyes.scan(augmentBand)).toBeNull(); // Busy: skipped, not queued.
    expect((await first)?.lines[0].text).toBe('scan 0.5 0.3 0.26');
    expect((await eyes.scan(augmentBand))?.width).toBe(1920);
    expect(eyes.available).toBe(true);
  });

  it('answers null when the game has no window, and gives up on a helper that cannot run', async () => {
    const noWindow = reader(helper(`console.log('ready'); lines.on('line', () => console.log('{"error":"window"}'));`));
    expect(await noWindow.scan(augmentBand)).toBeNull();
    expect(noWindow.available).toBe(true);
    const broken = reader(['-e', 'process.exit(1)']);
    expect(await broken.scan(augmentBand)).toBeNull();
    expect(broken.available).toBe(false);
    const missing = reader([], 4000);
    Object.assign(missing, { command: 'C:\\nao-existe\\parca-eyes.exe' });
    expect(await missing.scan(augmentBand)).toBeNull();
    expect(missing.available).toBe(false);
  });

  it('restarts a helper that stopped answering', async () => {
    const stuck = reader(helper(`console.log('ready');`), 60);
    expect(await stuck.scan(augmentBand)).toBeNull();
    expect(stuck.available).toBe(true);
  });
});
