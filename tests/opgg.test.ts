import { describe, expect, it } from 'vitest';
import { opggAugments, opggBuild, opggChampion, OpggClient, opggLanes, opggMeta, opggMode, opggTier, parseOpggText, type OpggStore } from '../src/main/builds/opgg';

// A real answer of lol_get_champion_analysis (Wukong, ranked, top), trimmed to the fields the app asks for.
const wukong = [
  'class LolGetChampionAnalysis: champion,data',
  'class Data: summary,core_items,boots,starter_items,fourth_items,summoner_spells,runes,skills,skill_masteries',
  'class Summary: average_stats',
  'class AverageStats: play',
  'class CoreItems: ids,play,win',
  'class Boots: ids,play,win',
  'class StarterItems: ids,play,win',
  'class Runes: primary_page_id,primary_rune_ids,secondary_page_id,secondary_rune_ids,stat_mod_ids,play,win',
  'class Skills: order,play,win',
  '',
  'LolGetChampionAnalysis("Wukong",Data(Summary(AverageStats(6880)),CoreItems([3078,3071,6333],507,296),Boots([3047],3286,1644),StarterItems([1055,2003],4394,2139),'
  + '[StarterItems([6333],291,175),StarterItems([3026],215,139),StarterItems([3071],212,106)],StarterItems([4,14],5358,2657),'
  + 'Runes(8000,[8010,9111,9104,8299],8400,[8242,8473],[5005,5008,5001],1966,950),'
  + 'Skills(["E","Q","W","Q","Q","R","Q","E","Q","E","R","E","E","W","W"],2883,1503),StarterItems(["Q","E","W"],4434,2342)))',
].join('\n');

const lanesText = [
  'class LolGetChampionAnalysis: champion,data',
  'class Data: summary',
  'class Summary: positions',
  'class Position: name,stats',
  'class Stats: role_rate',
  '',
  'LolGetChampionAnalysis("MONKEYKING",Data(Summary([Position("TOP",Stats(0.12)),Position("JUNGLE",Stats(0.85))])))',
].join('\n');

const answer = (text: string) => JSON.stringify({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text }] } });

describe('OP.GG answers', () => {
  it('reads the positional notation into objects named by the class lines', () => {
    expect(parseOpggText('class A: x,y\n\nA("ç\\u00e3o",[1,-2.5,null])')).toEqual({ x: 'ção', y: [1, -2.5, null] });
    expect(() => parseOpggText('class A: x\n\nA(1')).toThrow('OP.GG');
  });

  it('turns the analysis into a build: runes, spells, items without repeats and skill order', () => {
    const build = opggBuild(parseOpggText(wukong), 'TOP');
    expect(build).toEqual({
      games: 6880, position: 'TOP',
      runes: { primaryStyleId: 8000, subStyleId: 8400, perks: [8010, 9111, 9104, 8299, 8242, 8473, 5005, 5008, 5001], games: 1966, wins: 950 },
      spells: { ids: [4, 14], games: 5358, wins: 2657 },
      starting: { ids: [1055, 2003], games: 4394, wins: 2139 },
      core: { ids: [3078, 3071, 6333], games: 507, wins: 296 },
      boots: { ids: [3047], games: 3286, wins: 1644 },
      later: [{ ids: [3026], games: 215, wins: 139 }], // Death's Dance and Black Cleaver are already in the core.
      skills: { start: ['E', 'Q', 'W'], max: ['Q', 'E', 'W'], games: 4434, wins: 2342 },
      summary: { tier: null, rank: null, games: 6880, winRate: null, pickRate: null, banRate: null },
      counters: { weak: [], strong: [] },
    });
  });

  it('reads the tier, the rates and the lane counters (wins are the champion\'s own)', () => {
    const text = [
      'class LolGetChampionAnalysis: data', 'class Data: summary,strong_counters,weak_counters', 'class Summary: average_stats',
      'class AverageStats: play,win_rate,pick_rate,ban_rate,tier,rank', 'class StrongCounter: champion_id,play,win,my_win_rate', 'class WeakCounter: champion_id,play,win,my_win_rate',
      '', 'LolGetChampionAnalysis(Data(Summary(AverageStats(68750,0.5,0.08,0.14,3,51)),[StrongCounter(517,133,80,0.6)],[WeakCounter(19,403,171,0.42),WeakCounter(36,1314,null,0.44)]))',
    ].join('\n');
    const parsed = parseOpggText(text);
    // Only the summary and counters were asked: no build parts, so no build — they are read by the same reader.
    expect(opggBuild(parsed, 'TOP')).toBeNull();
    const data = (parsed as { data: Record<string, unknown> }).data;
    const withCore = opggBuild({ data: { ...data, core_items: { ids: [3078], play: 10, win: 5 } } } as never, 'TOP');
    expect(withCore?.summary).toEqual({ tier: 'A', rank: 51, games: 68750, winRate: 0.5, pickRate: 0.08, banRate: 0.14 });
    expect(withCore?.counters).toEqual({ weak: [{ championId: 19, games: 403, wins: 171 }, { championId: 36, games: 1314, wins: 578 }], strong: [{ championId: 517, games: 133, wins: 80 }] });
  });

  it('puts OP.GG\'s tiers on the app\'s scale', () => {
    expect([0, 1, 2, 3, 4, 5, null].map(value => opggTier(value))).toEqual(['S+', 'S+', 'S', 'A', 'B', 'C', null]);
    expect(opggTier(1, true)).toBe('D');
  });

  it('reads the lane tier lists with the real champion ids, not the special variants with the same name', () => {
    const champions = parseOpggText([
      'class LolListChampions: data', 'class Data: champions', 'class Champion: champion_id,key,name', '',
      'LolListChampions(Data([Champion(36,"DrMundo","Dr. Mundo"),Champion(62,"MonkeyKing","Wukong"),Champion(60036,"Jade_DrMundo","Dr. Mundo")]))',
    ].join('\n'));
    const meta = parseOpggText([
      'class LolListLaneMetaChampions: data', 'class Data: positions', 'class Positions: top,jungle',
      'class Top: champion,is_rip,play,win,win_rate,pick_rate,ban_rate,role_rate,tier,rank', 'class Jungle: champion,is_rip,play,win,win_rate,pick_rate,ban_rate,role_rate,tier,rank', '',
      'LolListLaneMetaChampions(Data(Positions([Top("Dr. Mundo",false,31601,16100,0.51,0.04,0.02,0.77,2,13),Top("Unknown",false,1,1,1,0,0,0,1,1)],[Jungle("Wukong",false,47307,24600,0.52,0.06,0.05,0.85,1,2),Jungle("Wukong",true,10,5,0.5,0,0,0.1,5,99)])))',
    ].join('\n'));
    expect(opggMeta(meta, champions)).toEqual([
      { championId: 36, position: 'TOP', tier: 'S', rank: 13, games: 31601, wins: 16100, pickRate: 0.04, banRate: 0.02, roleRate: 0.77 },
      { championId: 62, position: 'JUNGLE', tier: 'S+', rank: 2, games: 47307, wins: 24600, pickRate: 0.06, banRate: 0.05, roleRate: 0.85 },
      { championId: 62, position: 'JUNGLE', tier: 'D', rank: 99, games: 10, wins: 5, pickRate: 0, banRate: 0, roleRate: 0.1 },
    ]);
  });

  it('knows the champion\'s lanes, most played first', () => {
    expect(opggLanes(parseOpggText(lanesText))).toEqual(['JUNGLE', 'TOP']);
  });

  it('maps modes and champion keys the way OP.GG names them', () => {
    expect([opggMode('ranked'), opggMode('normal'), opggMode('aram'), opggMode('mayhem'), opggMode('arena'), opggMode('other')]).toEqual(['ranked', 'ranked', 'aram', 'aram', null, null]);
    expect(opggChampion('MonkeyKing')).toBe('MONKEYKING');
    expect(opggChampion("Kai'Sa")).toBe('KAISA');
  });
});

describe('OpggClient', () => {
  function client(texts: Array<string | Error>) {
    const bodies: Array<{ arguments: Record<string, unknown> }> = [];
    let clock = 0;
    const opgg = new OpggClient({
      now: () => clock,
      fetch: async (_url, init) => {
        bodies.push(JSON.parse(init.body).params);
        const next = texts.shift();
        if (!next || next instanceof Error) throw next ?? new Error('sem resposta');
        return { ok: true, status: 200, text: async () => next };
      },
    });
    return { opgg, bodies, tick: (ms: number) => { clock += ms; } };
  }

  it('asks for the lane given, and keeps the answer for hours', async () => {
    const { opgg, bodies, tick } = client([answer(wukong), answer(wukong)]);
    const build = await opgg.build('MonkeyKing', 'ranked', 'TOP');
    expect(build?.core?.ids).toEqual([3078, 3071, 6333]);
    expect(bodies[0]).toMatchObject({ arguments: { champion: 'MONKEYKING', game_mode: 'ranked', position: 'top' } });
    await opgg.build('MonkeyKing', 'normal', 'TOP');
    expect(bodies).toHaveLength(1);
    tick(7 * 60 * 60 * 1000);
    await opgg.build('MonkeyKing', 'ranked', 'TOP');
    expect(bodies).toHaveLength(2);
  });

  it('without a lane, uses the champion\'s main lane on OP.GG', async () => {
    const { opgg, bodies } = client([answer(lanesText), answer(wukong)]);
    const build = await opgg.build('MonkeyKing', 'ranked', null);
    expect(bodies.map(body => body.arguments.position)).toEqual(['mid', 'jungle']);
    expect(build?.position).toBe('JUNGLE');
  });

  it('ARAM and ARAM: Desordem use ARAM\'s build, with no lane', async () => {
    const { opgg, bodies } = client([answer(wukong)]);
    const build = await opgg.build('MonkeyKing', 'mayhem', 'TOP');
    expect(bodies[0]).toMatchObject({ arguments: { game_mode: 'aram' } });
    expect(build?.position).toBeNull();
  });

  it('gives null for Arena, an error or an unknown champion, and tries again next time', async () => {
    const { opgg, bodies } = client([new Error('offline'), JSON.stringify({ jsonrpc: '2.0', id: 2, error: { code: -32603, message: 'Unknown champion provided.' } }), answer(wukong)]);
    expect(await opgg.build('MonkeyKing', 'arena', null)).toBeNull();
    expect(bodies).toHaveLength(0);
    expect(await opgg.build('MonkeyKing', 'ranked', 'TOP')).toBeNull();
    expect(await opgg.build('MonkeyKing', 'ranked', 'TOP')).toBeNull();
    expect((await opgg.build('MonkeyKing', 'ranked', 'TOP'))?.core).not.toBeNull();
    expect(bodies).toHaveLength(3);
  });

  it('the lane tier list takes two requests, kept for hours', async () => {
    const champions = 'class LolListChampions: data\nclass Data: champions\nclass Champion: champion_id,key,name\n\nLolListChampions(Data([Champion(36,"DrMundo","Dr. Mundo")]))';
    const meta = 'class LolListLaneMetaChampions: data\nclass Data: positions\nclass Positions: top\nclass Top: champion,is_rip,play,win,win_rate,pick_rate,ban_rate,role_rate,tier,rank\n\nLolListLaneMetaChampions(Data(Positions([Top("Dr. Mundo",false,100,51,0.51,0.04,0.02,0.77,2,13)])))';
    const { opgg, bodies } = client([answer(meta), answer(champions)]);
    expect((await opgg.laneMeta()).map(entry => entry.championId)).toEqual([36]);
    await opgg.laneMeta();
    expect(bodies.map(body => (body as unknown as { name: string }).name)).toEqual(['lol_list_lane_meta_champions', 'lol_list_champions']);
  });

  it('ARAM tiers: one light request per champion, kept on disk and read back on the next run', async () => {
    const aram = (play: number, tier: number) => answer(`class LolGetChampionAnalysis: data\nclass Data: summary\nclass Summary: average_stats\nclass AverageStats: play,win_rate,pick_rate,ban_rate,tier,rank\n\nLolGetChampionAnalysis(Data(Summary(AverageStats(${play},0.52,0.1,null,${tier},7))))`);
    let saved: string | null = null;
    const store: OpggStore = { read: async () => saved, write: async text => { saved = text; } };
    const champions = [{ id: 103, alias: 'Ahri' }, { id: 22, alias: 'Ashe' }];
    const bodies: unknown[] = [];
    const texts = [aram(29077, 2), aram(15000, 1)];
    const fetch = async (_url: string, init: { body: string }) => { bodies.push(JSON.parse(init.body).params.arguments); return { ok: true, status: 200, text: async () => texts.shift()! }; };
    const first = new OpggClient({ fetch, store, concurrency: 1 });
    const tiers = await first.aramTiers(champions);
    expect(tiers).toEqual([
      { championId: 103, tier: 'S', rank: 7, games: 29077, winRate: 0.52, pickRate: 0.1, banRate: null },
      { championId: 22, tier: 'S+', rank: 7, games: 15000, winRate: 0.52, pickRate: 0.1, banRate: null },
    ]);
    expect(bodies).toMatchObject([{ champion: 'AHRI', game_mode: 'aram' }, { champion: 'ASHE', game_mode: 'aram' }]);
    const next = new OpggClient({ fetch, store });
    expect(await next.aramTiers(champions)).toEqual(tiers);
    expect(bodies).toHaveLength(2); // Read from the file, no new request.
  });

  it('reads an answer sent as server-sent events', async () => {
    const { opgg } = client([`event: message\ndata: ${answer(wukong)}\n\n`]);
    expect((await opgg.build('MonkeyKing', 'ranked', 'TOP'))?.runes?.primaryStyleId).toBe(8000);
  });

  // A real answer of lol_list_aram_augments (Hwei), trimmed: OP.GG lists tiers 3 to 5 only.
  const augments = 'class LolListAramAugments: data\nclass Data: augments\nclass Augment: id,tier\n\nLolListAramAugments(Data([Augment(2064,4),Augment(3132,4),Augment(1044,5),Augment(0,3),Augment(7,null),Augment(8,9)]))';

  it('reads the augment tiers of a champion in ARAM: Desordem, kept for hours', async () => {
    expect(opggAugments(parseOpggText(augments))).toEqual(new Map([[2064, 4], [3132, 4], [1044, 5]]));
    const { opgg, bodies, tick } = client([answer(augments), new Error('fora do ar'), answer(augments)]);
    expect((await opgg.aramAugments(910))?.get(1044)).toBe(5);
    expect(bodies[0]).toMatchObject({ name: 'lol_list_aram_augments', arguments: { champion_id: 910, desired_output_fields: ['data.augments[].{id,tier}'] } });
    await opgg.aramAugments(910);
    expect(bodies).toHaveLength(1);
    // A failure is not kept: the next offer asks again.
    expect(await opgg.aramAugments(99)).toBeNull();
    expect((await opgg.aramAugments(99))?.size).toBe(3);
    tick(7 * 60 * 60 * 1000);
    expect(await opgg.aramAugments(910)).toBeNull();
  });
});
