// Simulated main process for `pnpm preview`, to look at every page without Electron or League.
// Query: ?state=offline|home|connected|queueing|ready-check|champ-select|busy|in-game|post-game|error &page=home|match|champions|
// champion|tierlist|mayhem|arena|builds|profile|game|overlays|settings &theme=blue &intro=on. Nothing here talks to League or Codex.
(() => {
  const params = new URLSearchParams(location.search);
  const scenario = params.get('state') ?? 'connected';
  const listeners = new Set();
  const navigators = new Set();
  const ddragon = 'https://ddragon.leagueoflegends.com/cdn';

  // The augment cards of a real match (Hwei), as the screen reader and the rating return them.
  const offerOptions = [
    { id: 1416, name: 'Alma Hextec', tier: 'S', best: false, sample: { games: 502, wins: 245 }, champion: { games: 9, wins: 5 }, opggTier: null, x: 0.308 },
    { id: 1044, name: 'Geladinho', tier: 'S+', best: true, sample: { games: 324, wins: 162 }, champion: { games: 10, wins: 7 }, opggTier: null, x: 0.5 },
    { id: 1046, name: 'Alma Infernal', tier: 'B', best: false, sample: { games: 471, wins: 225 }, champion: { games: 4, wins: 4 }, opggTier: 4, x: 0.692 },
  ];
  const liveTips = [
    { id: 't1', kind: 'item', title: 'Próximo item', text: 'Capuz da Morte de Rabadon: faltam 850 de ouro — ~43 CS ou 3 abates.', time: 612 },
    { id: 't2', kind: 'benchmark', title: 'Benchmark', text: '10 min: 62 CS, 19 abaixo da média local (81) · ouro -400 — priorize o farm nas próximas waves.', time: 602 },
    { id: 't3', kind: 'ai', title: 'Parça', text: 'O Zed já fechou Youmuu: compre a Ampulheta antes do Rabadon e só entre na luta depois que ele usar a ultimate.', time: 640 },
    { id: 't4', kind: 'scouting', title: 'Scouting', text: 'Zed vem forte: 9V 2D com o campeão.', time: 20 },
    { id: 't5', kind: 'augment', title: 'Aprimoramento', text: 'Pegue Geladinho (S+): 50,0% em 324 jogos · com Hwei: 7V em 10.', time: 544, offer: { top: 0.404, options: offerOptions } },
  ];

  // The overlay page only needs tips.
  if (location.pathname.endsWith('overlay.html')) {
    window.parcaOverlay = {
      onTip: callback => { liveTips.slice(-3).forEach((tip, index) => setTimeout(() => callback(tip, params.get('voice') === 'on'), 100 + index * 250)); return () => undefined; },
      onDismiss: () => () => undefined,
      // /overlay.html#offer: the marks over the cards, in a strip as tall as the window.
      onOffer: callback => { setTimeout(() => callback(offerOptions.map((option, index) => ({ ...option, left: [0.152, 0.5, 0.848][index] }))), 100); return () => undefined; },
    };
    return;
  }

  // ---------- game data ----------
  const champions = [
    [103, 'Ahri', ['mage', 'assassin']], [238, 'Zed', ['assassin']], [86, 'Garen', ['fighter', 'tank']], [22, 'Ashe', ['marksman', 'support']],
    [51, 'Caitlyn', ['marksman']], [12, 'Alistar', ['tank', 'support']], [99, 'Lux', ['mage', 'support']], [201, 'Braum', ['support', 'tank']],
    [202, 'Jhin', ['marksman']], [875, 'Sett', ['fighter', 'tank']], [13, 'Ryze', ['mage']], [89, 'Leona', ['tank', 'support']],
    [222, 'Jinx', ['marksman']], [267, 'Nami', ['support', 'mage']], [64, 'Lee Sin', ['fighter', 'assassin']], [157, 'Yasuo', ['fighter', 'assassin']],
    [25, 'Morgana', ['mage', 'support']], [54, 'Malphite', ['tank', 'fighter']], [1, 'Annie', ['mage']], [117, 'Lulu', ['support', 'mage']],
    [412, 'Thresh', ['support', 'tank']], [33, 'Rammus', ['tank']], [45, 'Veigar', ['mage']], [910, 'Hwei', ['mage']], [62, 'Wukong', ['fighter']],
    [96, "Kog'Maw", ['marksman']], [498, 'Xayah', ['marksman']], [236, 'Lucian', ['marksman']], [59, 'Jarvan IV', ['tank', 'fighter']], [777, 'Yone', ['assassin', 'fighter']],
  ].map(([id, name, roles]) => ({ id, name, alias: name.replace(/[^A-Za-z]/g, ''), roles }));
  const items = {
    1056: ['Anel de Doran', 400], 2003: ['Poção de Vida', 50], 3020: ['Sapatos do Feiticeiro', 1100], 6655: ['Eco de Luden', 2750], 3157: ['Ampulheta de Zhonya', 3250],
    3089: ['Capuz da Morte de Rabadon', 3500], 4645: ['Chama Sombria', 3200], 3135: ['Cajado do Vazio', 3000], 3102: ['Véu da Banshee', 3000], 3100: ['Flagelo do Lich', 3100],
    1052: ['Tomo Amplificador', 400], 3006: ['Grevas do Berserker', 1100], 3031: ['Gume do Infinito', 3450], 3046: ['Dançarina Fantasma', 2600], 3072: ['Sedenta por Sangue', 3400],
    3036: ['Lembranças do Lorde Dominik', 3000], 1055: ['Lâmina de Doran', 450], 3340: ['Totem Invisível', 0], 6672: ['Matadora de Krakens', 3100], 3143: ['Presságio de Randuin', 2700],
  };
  const perk = (id, name, path) => [id, { name, icon: `/lol-game-data/assets/perk-images/${path}`, short: null }];
  const perks = Object.fromEntries([
    perk(8112, 'Eletrocutar', 'Styles/Domination/Electrocute/Electrocute.png'), perk(8128, 'Colheita Sombria', 'Styles/Domination/DarkHarvest/DarkHarvest.png'),
    perk(9923, 'Chuva de Lâminas', 'Styles/Domination/HailOfBlades/HailOfBlades.png'), perk(8126, 'Golpe Desleal', 'Styles/Domination/CheapShot/CheapShot.png'),
    perk(8139, 'Gosto de Sangue', 'Styles/Domination/TasteOfBlood/GreenTerror_TasteOfBlood.png'), perk(8143, 'Impacto Repentino', 'Styles/Domination/SuddenImpact/SuddenImpact.png'),
    perk(8137, 'Sexto Sentido', 'Styles/Domination/ZombieWard/ZombieWard.png'), perk(8140, 'Lembranças Aterrorizantes', 'Styles/Domination/GhostPoro/GhostPoro.png'),
    perk(8141, 'Sentinela Profunda', 'Styles/Domination/EyeballCollection/EyeballCollection.png'), perk(8135, 'Caçador de Tesouros', 'Styles/Domination/TreasureHunter/TreasureHunter.png'),
    perk(8105, 'Caça Incansável', 'Styles/Domination/RelentlessHunter/RelentlessHunter.png'), perk(8106, 'Caça Suprema', 'Styles/Domination/UltimateHunter/UltimateHunter.png'),
    perk(8214, 'Invocar Aery', 'Styles/Sorcery/SummonAery/SummonAery.png'), perk(8229, 'Cometa Arcano', 'Styles/Sorcery/ArcaneComet/ArcaneComet.png'),
    perk(8230, 'Ímpeto Gradual', 'Styles/Sorcery/PhaseRush/PhaseRush.png'), perk(8224, 'Arcanista do Axioma', 'Styles/Sorcery/NullifyingOrb/Pokeshield.png'),
    perk(8226, 'Faixa de Fluxo de Mana', 'Styles/Sorcery/ManaflowBand/ManaflowBand.png'), perk(8275, 'Manto de Nimbus', 'Styles/Sorcery/NimbusCloak/6361.png'),
    perk(8210, 'Transcendência', 'Styles/Sorcery/Transcendence/Transcendence.png'), perk(8234, 'Celeridade', 'Styles/Sorcery/Celerity/CelerityTemp.png'),
    perk(8233, 'Foco Absoluto', 'Styles/Sorcery/AbsoluteFocus/AbsoluteFocus.png'), perk(8237, 'Chamuscar', 'Styles/Sorcery/Scorch/Scorch.png'),
    perk(8232, 'Caminhar Sobre as Águas', 'Styles/Sorcery/Waterwalking/Waterwalking.png'), perk(8236, 'Tempestade Crescente', 'Styles/Sorcery/GatheringStorm/GatheringStorm.png'),
    perk(8345, 'Entrega de Biscoitos', 'Styles/Inspiration/BiscuitDelivery/BiscuitDelivery.png'), perk(8347, 'Perspicácia Cósmica', 'Styles/Inspiration/CosmicInsight/CosmicInsight.png'),
    perk(8304, 'Calçados Mágicos', 'Styles/Inspiration/MagicalFootwear/MagicalFootwear.png'), perk(8321, 'Dinheiro Futuro', 'Styles/Inspiration/FuturesMarket/FuturesMarket.png'),
    perk(5008, 'Força Adaptativa', 'StatMods/StatModsAdaptiveForceIcon.png'), perk(5005, 'Velocidade de Ataque', 'StatMods/StatModsAttackSpeedIcon.png'),
    perk(5007, 'Aceleração de Habilidade', 'StatMods/StatModsCDRScalingIcon.png'), perk(5010, 'Velocidade de Movimento', 'StatMods/StatModsMovementSpeedIcon.png'),
    perk(5001, 'Escalamento de Vida', 'StatMods/StatModsHealthPlusIcon.png'), perk(5011, 'Vida', 'StatMods/StatModsHealthScalingIcon.png'), perk(5013, 'Tenacidade', 'StatMods/StatModsTenacityIcon.png'),
  ]);
  const shards = [[5008, 5005, 5007], [5008, 5010, 5001], [5011, 5013, 5001]];
  const styles = {
    8100: { name: 'Dominação', icon: '/lol-game-data/assets/perk-images/Styles/7200_Domination.png', slots: [[8112, 8128, 9923], [8126, 8139, 8143], [8137, 8140, 8141], [8135, 8105, 8106], ...shards] },
    8200: { name: 'Feitiçaria', icon: '/lol-game-data/assets/perk-images/Styles/7202_Sorcery.png', slots: [[8214, 8229, 8230], [8224, 8226, 8275], [8210, 8234, 8233], [8237, 8232, 8236], ...shards] },
    8300: { name: 'Inspiração', icon: '/lol-game-data/assets/perk-images/Styles/7203_Whimsy.png', slots: [[8351, 8360, 8369], [8306, 8304, 8321], [8313, 8352, 8345], [8347, 8410, 8316], ...shards] },
  };
  const spells = { 4: ['Flash', 'SummonerFlash'], 14: ['Incendiar', 'SummonerDot'], 32: ['Marca', 'SummonerSnowball'], 7: ['Curar', 'SummonerHeal'], 12: ['Teleporte', 'SummonerTeleport'], 11: ['Golpear', 'SummonerSmite'], 3: ['Exaustão', 'SummonerExhaust'], 21: ['Barreira', 'SummonerBarrier'] };
  const augments = { 1001: ['Tudo por Você', 'kGold'], 1002: ['Arquimago', 'kPrismatic'], 1003: ['Pele de Pedra', 'kSilver'], 1004: ['Banquete', 'kGold'], 1005: ['Mestre das Lâminas', 'kPrismatic'], 1006: ['Velocidade da Luz', 'kSilver'], 1007: ['Chuva de Meteoros', 'kGold'], 1008: ['Guarda Arcana', 'kSilver'] };
  const index = {
    patch: '16.20',
    champions: [...champions].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
    items: Object.fromEntries(Object.entries(items).map(([id, [name, price]]) => [id, { name, price, icon: `/lol-game-data/assets/item/${id}.png` }])),
    perks, styles,
    spells: Object.fromEntries(Object.entries(spells).map(([id, [name, key]]) => [id, { name, icon: `/lol-game-data/assets/spell/${key}.png` }])),
    augments: Object.fromEntries(Object.entries(augments).map(([id, [name, rarity]]) => [id, { name, rarity, icon: null }])),
  };
  const name = id => champions.find(champion => champion.id === id)?.name ?? `#${id}`;
  const ref = (id, table) => ({ name: table[id]?.name ?? table[id]?.[0] ?? String(id), id });

  // ---------- builds ----------
  const sample = (games, rate) => ({ games, wins: Math.round(games * rate) });
  const plan = {
    champion: 'Ahri',
    runes: {
      primaryTree: 'Dominação', primary: [8112, 8139, 8137, 8106].map(id => ref(id, perks)),
      secondaryTree: 'Feitiçaria', secondary: [8226, 8210].map(id => ref(id, perks)), shards: [5008, 5008, 5011].map(id => ref(id, perks)),
    },
    spells: [ref(4, index.spells), ref(32, index.spells)],
    items: [
      { block: 'Itens iniciais', items: [1052, 2003, 2003].map(id => ref(id, index.items)) },
      { block: 'Core', items: [6655, 4645, 3089].map(id => ref(id, index.items)) },
      { block: 'Botas', items: [ref(3020, index.items)] },
      { block: 'Situacionais', items: [3157, 3135, 3102, 3100].map(id => ref(id, index.items)) },
    ],
    skills: { start: ['Q', 'E', 'W'], max: ['Q', 'W', 'E'] },
  };
  const augmentStats = [[1001, 61, 0.59, 'S+'], [1002, 34, 0.57, 'S'], [1004, 48, 0.54, 'A'], [1007, 25, 0.52, 'B'], [1003, 30, 0.47, 'C']].map(([id, games, rate, tier]) => ({ id, name: augments[id][0], rarity: augments[id][1], icon: null, sample: sample(games, rate), tier }));
  const suggestion = {
    key: '777:103', championId: 103, champion: 'Ahri', group: 'mayhem', position: null, opponent: null, opponentId: null,
    enemies: ['Zed', 'Lux', 'Garen', 'Jinx', 'Nami'], enemyIds: [238, 99, 86, 222, 267],
    plan,
    sources: { runes: 'opgg', spells: 'opgg', items: 'opgg', skills: 'opgg' },
    samples: { champion: sample(312, 0.543), runes: sample(18120, 0.552), spells: sample(29604, 0.547), items: sample(4210, 0.561), skills: sample(20410, 0.55) },
    patch: '16.20', augments: augmentStats,
    alternatives: {
      runes: [
        { primaryStyleId: 8100, subStyleId: 8200, perks: [8112, 8139, 8137, 8106, 8226, 8210, 5008, 5008, 5011], sample: sample(18120, 0.552), source: 'opgg' },
        { primaryStyleId: 8200, subStyleId: 8100, perks: [8229, 8226, 8210, 8237, 8139, 8106, 5008, 5008, 5011], sample: sample(96, 0.531), source: 'stats' },
        { primaryStyleId: 8200, subStyleId: 8300, perks: [8229, 8224, 8233, 8237, 8345, 8347, 5008, 5008, 5011], sample: null, source: 'riot' },
      ],
      core: [{ items: [6655, 4645, 3089], sample: sample(88, 0.58) }, { items: [6655, 3157, 3089], sample: sample(61, 0.55) }, { items: [4645, 6655, 3135], sample: sample(29, 0.52) }],
      boots: [{ items: [3020], sample: sample(201, 0.55) }], starting: [{ items: [1052, 2003, 2003], sample: sample(140, 0.54) }], situational: [],
    },
    applied: { runes: true, spells: true, items: false }, libraryId: null, verified: false,
    note: 'OP.GG: 37.021 partidas',
  };
  const library = [
    { id: 'b1', championId: 103, champion: 'Ahri', group: 'mayhem', position: null, opponentId: null, opponent: null, enemyIds: [238, 99, 86, 222, 267], enemies: ['Zed', 'Lux', 'Garen', 'Jinx', 'Nami'], plan, source: 'luna', note: 'Contra duas ameaças de burst, Zhonya cedo e Chama Sombria primeiro: u.gg e lolalytics concordam no núcleo Luden → Chama Sombria.', patch: '16.20', createdAt: Date.now() - 3 * 86400000, lastUsedAt: Date.now() - 3600000, uses: 4, wins: 3, losses: 1, favorite: true },
    { id: 'b2', championId: 238, champion: 'Zed', group: 'ranked', position: 'MIDDLE', opponentId: 103, opponent: 'Ahri', enemyIds: [103], enemies: ['Ahri'], plan: { ...plan, champion: 'Zed' }, source: 'luna', note: 'Eletrocutar e Youmuu; respeite o encanto até o nível 6.', patch: '16.20', createdAt: Date.now() - 5 * 86400000, lastUsedAt: Date.now() - 2 * 86400000, uses: 2, wins: 1, losses: 1, favorite: false },
    { id: 'b3', championId: 22, champion: 'Ashe', group: 'aram', position: null, opponentId: null, opponent: null, enemyIds: [86, 54, 33], enemies: ['Garen', 'Malphite', 'Rammus'], plan: { ...plan, champion: 'Ashe' }, source: 'luna', note: null, patch: '16.19', createdAt: Date.now() - 9 * 86400000, lastUsedAt: Date.now() - 6 * 86400000, uses: 1, wins: 0, losses: 0, favorite: false },
  ];

  // ---------- statistics ----------
  const tiersOrder = ['S+', 'S', 'S', 'A', 'A', 'A', 'A', 'B', 'B', 'B', 'B', 'B', 'C', 'C', 'C', 'C', 'D', 'D'];
  const tierList = (group, position) => {
    const pool = position ? champions.slice(0, 14) : champions;
    const entries = pool.map((champion, rank) => {
      const rate = 0.57 - rank * 0.0045;
      return { championId: champion.id, position, sample: sample(40 + ((rank * 37) % 160), rate), pickRate: 0.02 + ((rank * 7) % 13) / 100, banRate: rank % 5 === 0 ? 0.08 : 0.01, tier: tiersOrder[Math.min(tiersOrder.length - 1, Math.floor(rank / pool.length * tiersOrder.length))] };
    });
    return { group, position, patch: '16.20', games: 2140, minGames: 14, entries, source: group === 'arena' ? 'local' : 'opgg', note: group === 'mayhem' ? 'O OP.GG não tem o ARAM: Desordem: estes são os tiers do ARAM.' : null };
  };
  const match = (gameId, championId, win, minutes, extra = {}) => ({
    gameId, queueId: 2400, group: 'mayhem', queueName: 'ARAM: Desordem', at: Date.now() - gameId * 3_000_000, duration: minutes * 60, win, remake: false,
    championId, kills: win ? 11 : 5, deaths: win ? 4 : 9, assists: win ? 19 : 12, cs: minutes * 4, gold: 13500, damage: win ? 41200 : 26800, vision: 6, level: 18,
    items: [6655, 4645, 3020, 3089, 3157], trinket: null, spells: [4, 32], keystone: 8112, subStyle: 8200, augments: [1001, 1004, 1002], position: null, ...extra,
  });
  const profile = {
    puuid: 'me', name: 'Gousero', tag: 'BR1', level: 725, iconId: 4568, isMe: true,
    ranks: [{ queue: 'solo', tier: 'EMERALD', division: 'III', lp: 54, wins: 61, losses: 52 }, { queue: 'flex', tier: 'PLATINUM', division: 'I', lp: 12, wins: 20, losses: 17 }],
    matches: [match(1, 103, true, 19), match(2, 13, false, 22), match(3, 103, true, 17), match(4, 99, true, 20), match(5, 222, false, 24, { queueId: 420, group: 'ranked', queueName: 'Ranqueada Solo/Duo', cs: 210, position: 'BOTTOM', augments: [] }), match(6, 103, true, 18), match(7, 202, false, 21), match(8, 45, true, 16)],
    champions: [{ championId: 103, sample: { games: 3, wins: 3 }, kills: 33, deaths: 12, assists: 57, csPerMin: 4 }, { championId: 13, sample: { games: 1, wins: 0 }, kills: 5, deaths: 9, assists: 12, csPerMin: 4 }, { championId: 99, sample: { games: 1, wins: 1 }, kills: 11, deaths: 4, assists: 19, csPerMin: 4 }],
    summary: { games: 8, wins: 5, kills: 69, deaths: 50, assists: 129, csPerMin: 4.4 },
  };
  const team = (teamId, ids, win, mine) => ({
    teamId, win, kills: ids.length * 8, gold: 62000, damage: 160000,
    players: ids.map((championId, slot) => ({
      participantId: teamId === 100 ? slot + 1 : slot + 6, teamId, championId, name: mine && slot === 0 ? 'Gousero#BR1' : `Jogador${slot + (teamId === 100 ? 1 : 6)}#BR1`, isMe: mine && slot === 0, position: null,
      kills: 4 + slot * 2, deaths: 6 - slot, assists: 10 + slot, cs: 70 + slot * 6, gold: 11000 + slot * 600, damage: 22000 + slot * 4100 + (mine && slot === 0 ? 12000 : 0), damageTaken: 20000, healing: 3000, vision: 6, level: 17,
      items: [6655, 4645, 3020, 3089, 3157].slice(0, 3 + (slot % 3)), trinket: null, spells: [4, 32], keystone: 8112, subStyle: 8200, augments: [1001, 1004], badge: mine && slot === 0 ? 'Mais dano' : slot === 3 && !mine ? 'Mais abates' : null,
    })),
  });
  const minutes = Array.from({ length: 20 }, (_, minute) => minute);
  const detail = {
    gameId: 1, queueId: 2400, group: 'mayhem', queueName: 'ARAM: Desordem', mapId: 12, patch: '16.20', at: Date.now() - 3_000_000, duration: 1140, remake: false,
    teams: [team(100, [103, 99, 201, 202, 875], true, true), team(200, [238, 86, 22, 222, 267], false, false)], me: 1,
    accolades: [{ key: 'carry', title: 'Carregou o time', text: 'Causou 34% do dano do seu time aos campeões.' }, { key: 'multikill', title: 'Abate triplo', text: 'Uma sequência de abates de respeito.' }],
    timeline: {
      minutes, gold: minutes.map(minute => 1400 + minute * 520), cs: minutes.map(minute => minute * 4), opponentGold: null, opponentCs: null,
      teamGoldDiff: minutes.map(minute => Math.round(Math.sin(minute / 3) * 1500 + minute * 180)),
    },
    deaths: [{ time: 412, killer: 238, assists: [86] }, { time: 905, killer: 222, assists: [] }],
    benchmarks: [{ key: 'cs', label: 'CS aos 10 min', value: 40, average: 37, mine: null }, { key: 'gold', label: 'Ouro aos 10 min', value: 6600, average: 6100, mine: null }, { key: 'cs', label: 'CS aos 15 min', value: 60, average: 58, mine: null }],
  };
  const championDetail = id => ({
    id, name: name(id), alias: name(id), title: id === 103 ? 'a Raposa de Nove Caudas' : 'campeão de Runeterra', roles: champions.find(champion => champion.id === id)?.roles ?? [], damageType: 'kMagic', difficulty: 2,
    abilities: ['P', 'Q', 'W', 'E', 'R'].map((key, position) => ({ key, name: id === 103 ? ['Absorção Essencial', 'Orbe da Ilusão', 'Fogo de Raposa', 'Encanto', 'Ímpeto Espiritual'][position] : `Habilidade ${key}`, icon: null, description: 'Descrição tirada dos dados do cliente, em português, sem a marcação dos tooltips.' })),
    group: 'mayhem', position: null, positions: [], sample: sample(312, 0.543), pickRate: 0.081, tier: 'S',
    suggestion: { ...suggestion, applied: {}, verified: false, libraryId: null, note: null, sources: { runes: 'stats', spells: 'stats', items: 'stats', skills: 'stats' } },
    riot: suggestion.alternatives.runes.filter(option => option.source === 'riot'),
    counters: [[238, 40, 0.45], [86, 33, 0.47], [222, 29, 0.49], [267, 31, 0.53], [99, 26, 0.56], [201, 21, 0.58]].map(([championId, games, rate]) => ({ championId, sample: sample(games, rate) })),
    synergies: [[201, 30, 0.6], [12, 22, 0.58], [89, 19, 0.57]].map(([championId, games, rate]) => ({ championId, sample: sample(games, rate) })),
    personal: { games: 14, wins: 9, kda: 3.4, csPerMin: 4.1 }, library: library.filter(build => build.championId === id), patch: '16.20', source: 'opgg',
  });

  // ---------- state ----------
  const aram = { gameId: 777, queueId: 2400, queueName: 'ARAM: Desordem', mapId: 12, gameMode: 'KIWI' };
  const chat = [
    { role: 'notice', text: 'Build de Ahri pronta (estatística local + biblioteca, 312 partidas locais) — build salva para este confronto (3V 1D).' },
    { role: 'notice', text: 'Runas aplicadas na página “Parça: Ahri”: Eletrocutar, Gosto de Sangue, Sexto Sentido, Caça Suprema.' },
    { role: 'notice', text: 'Feitiços aplicados: Flash e Marca (Flash na mesma tecla de antes).' },
    { role: 'user', text: 'E contra o Zed, vale Zhonya cedo?' },
    { role: 'assistant', text: '### Fontes\nu.gg e lolalytics (patch 26.20) concordam no núcleo **Eco de Luden → Chama Sombria**; seus números locais (55% em 181 jogos) também.\n\n### Contra esta escalação\n1. **Ampulheta de Zhonya** como 3º item: Zed e Garen entram em você.\n2. **Tudo por Você** é o aprimoramento mais forte com Ahri aqui (59% em 61 jogos).\n\n| Item | Por quê |\n|---|---|\n| Zhonya | anula a ultimate do Zed |', build: plan },
  ];
  const pickSlots = {
    myTeam: [
      { cellId: 0, championId: 103, champion: 'Ahri', position: null, isMe: true, puuid: 'me', name: 'Gousero#BR1', spells: [4, 32] },
      { cellId: 1, championId: 99, champion: 'Lux', position: null, isMe: false, puuid: 'p1', name: 'Luzinha#BR1', spells: [4, 32] },
      { cellId: 2, championId: 201, champion: 'Braum', position: null, isMe: false, puuid: 'p2', name: null, spells: [4, 32] },
      { cellId: 3, championId: 202, champion: 'Jhin', position: null, isMe: false, puuid: 'p3', name: 'Quatro#BR1', spells: [4, 32] },
      { cellId: 4, championId: 875, champion: 'Sett', position: null, isMe: false, puuid: 'p4', name: 'Chefe#BR1', spells: [4, 32] },
    ],
    theirTeam: [],
  };
  let state = {
    phase: 'Lobby', summoner: { name: 'Gousero', tag: 'BR1', level: 725, puuid: 'me', iconId: 4568 }, patch: '16.20', lobbyQueueId: 2400,
    search: null, readyCheck: null, champSelect: null, game: aram,
    client: 'connected',
    queues: [
      { id: 420, name: 'Ranqueada Solo/Duo', available: true }, { id: 440, name: 'Ranqueada Flexível', available: true },
      { id: 480, name: 'Escolha Rápida', available: true }, { id: 450, name: 'ARAM', available: true },
      { id: 2400, name: 'ARAM: Desordem', available: true }, { id: 1700, name: 'Arena', available: true },
    ],
    selectedQueueId: 2400, autoaccept: true, busy: false, clientBusy: false, error: null, messages: [], pinned: false, liveTips: [],
    gameWindowMode: 'borderless',
    settings: {
      aiEnabled: params.get('ai') === 'on', aiProvider: 'claude',
      startWithWindows: true, showWhenLeagueOpens: true, openOnChampSelect: true, introVideo: params.get('intro') === 'on', theme: params.get('theme') === 'blue' ? 'blue' : 'dark',
      autoaccept: true, instantBuild: true, autoBuildInChampSelect: true, reuseVerifiedBuilds: true, importRunes: true, importSpells: true, importItems: true, flashKey: 'keep',
      statsCollector: true, antiTilt: false,
      overlayEnabled: true, overlayAiTips: true, overlayObjectives: false, readAugments: true, overlayVoice: false, overlayBenchmarks: true, overlayScouting: true, autoReview: true,
    },
    suggestion: null, live: null, scouting: null, lastGameId: null,
    stats: { enabled: true, games: 2140, byGroup: { mayhem: 1384, aram: 402, ranked: 251, normal: 87, arena: 16 }, collecting: true, paused: null, requestsToday: 412, lastAdded: Date.now() - 40_000, patch: '16.20' },
  };
  const pick = { champion: 'Ahri', position: null, allies: ['Lux', 'Braum', 'Jhin', 'Sett'], enemies: [], complete: true, sessionKey: '777', championId: 103, locked: true, positionKey: null, ...pickSlots, bench: [157, 45, 910, 33], bans: [], timerPhase: 'FINALIZATION', timeLeft: 27 };
  const scouting = { key: 'select:777', at: Date.now(), players: [
    { team: 'ally', isMe: false, name: 'Luzinha#BR1', championId: 99, rank: { queue: 'solo', tier: 'GOLD', division: 'II', lp: 40, wins: 30, losses: 28 }, champion: { games: 12, wins: 8, kda: 3.9 }, recent: { games: 20, wins: 12 } },
    { team: 'ally', isMe: false, name: null, championId: 201, rank: { queue: 'solo', tier: 'DIAMOND', division: 'IV', lp: 12, wins: 80, losses: 71 }, champion: { games: 3, wins: 1, kda: 2.1 }, recent: { games: 20, wins: 9 } },
    { team: 'ally', isMe: false, name: 'Quatro#BR1', championId: 202, rank: null, champion: { games: 7, wins: 4, kda: 3.0 }, recent: { games: 20, wins: 11 } },
  ] };
  const players = (ids, team, mine) => ids.map((championId, slot) => ({ name: `${name(championId)}#BR1`, champion: name(championId), team, isMe: mine && slot === 0, level: 11 + slot % 3, dead: slot === 3 && !mine, kills: 3 + slot, deaths: 2 + (slot % 3), assists: 6 + slot, cs: 40 + slot * 4, items: [6655, 3020, 1052].slice(0, 1 + (slot % 3)), itemValue: 3100 + slot * 450 }));
  const live = {
    time: 742, mode: 'KIWI', map: 12, myTeam: players([103, 99, 201, 202, 875], 'ORDER', true), enemyTeam: players([238, 86, 22, 222, 267], 'CHAOS', false),
    benchmarks: [
      { key: 'cs', label: 'CS', value: 52, average: 58, mine: 49 }, { key: 'gold', label: 'Ouro (itens + bolso)', value: 6150, average: 6400, mine: 5900 },
      { key: 'kp', label: 'Participação em abates', value: 64, average: null, mine: null }, { key: 'kda', label: 'KDA', value: 3.5, average: null, mine: null },
      { key: 'level', label: 'Nível', value: 12, average: null, mine: null }, { key: 'vision', label: 'Placar de visão', value: 3, average: null, mine: null },
    ],
    timers: [], itemDiff: { team: 19850, enemy: 19100, opponent: null, mine: 3100, theirs: null },
    nextItem: { id: 4645, name: 'Chama Sombria', missing: 850 }, skill: 'R',
  };
  const matchScouting = { key: 'game:1', at: Date.now(), players: [
    ...scouting.players,
    { team: 'enemy', isMe: false, name: 'Sombra#BR1', championId: 238, rank: { queue: 'solo', tier: 'EMERALD', division: 'I', lp: 77, wins: 61, losses: 50 }, champion: { games: 11, wins: 9, kda: 4.4 }, recent: { games: 20, wins: 13 } },
    { team: 'enemy', isMe: false, name: 'Demacia#BR1', championId: 86, rank: { queue: 'solo', tier: 'SILVER', division: 'III', lp: 20, wins: 12, losses: 15 }, champion: { games: 4, wins: 1, kda: 1.6 }, recent: { games: 20, wins: 8 } },
    { team: 'enemy', isMe: false, name: 'Gelo#BR1', championId: 22, rank: null, champion: null, recent: null },
  ] };
  const scenarios = {
    offline: { client: 'offline', phase: null, summoner: null, patch: null, lobbyQueueId: null, game: null, queues: [], stats: { ...state.stats, collecting: false, paused: 'cliente fechado' } },
    home: { phase: 'None', lobbyQueueId: null, game: null },
    connected: {},
    queueing: { client: 'queueing', phase: 'Matchmaking', search: { timeInQueue: 83, estimatedTime: 120 } },
    'ready-check': { client: 'ready-check', phase: 'ReadyCheck', readyCheck: { response: 'none', timer: 4 } },
    'champ-select': { client: 'champ-select', phase: 'ChampSelect', champSelect: pick, messages: chat, suggestion, scouting },
    'champ-select-rift': {
      client: 'champ-select', phase: 'ChampSelect', game: { gameId: 778, queueId: 420, queueName: 'Ranqueada Solo/Duo', mapId: 11, gameMode: 'CLASSIC' }, suggestion: null, messages: [],
      champSelect: { ...pick, champion: null, championId: null, locked: false, complete: false, sessionKey: '778', position: 'Meio', positionKey: 'MIDDLE', bench: [], bans: [86, 157], timerPhase: 'BAN_PICK', timeLeft: 24,
        myTeam: pick.myTeam.map((slot, index) => ({ ...slot, championId: slot.isMe ? null : slot.championId, champion: slot.isMe ? null : slot.champion, position: ['MIDDLE', 'UTILITY', 'BOTTOM', 'TOP', 'JUNGLE'][index] })),
        theirTeam: [{ cellId: 6, championId: 238, champion: 'Zed', position: null, isMe: false, puuid: null, name: null, spells: null }] },
    },
    busy: { client: 'champ-select', phase: 'ChampSelect', champSelect: { ...pick, complete: false }, messages: chat.slice(0, 4), busy: true, suggestion, scouting },
    'in-game': { client: 'in-game', phase: 'InProgress', messages: chat, liveTips, live, suggestion, scouting: matchScouting, gameWindowMode: 'borderless' },
    'post-game': { client: 'connected', phase: 'EndOfGame', messages: chat, lastGameId: 1 },
    error: { error: 'Cliente do LoL recusou a operação (400): a fila exige escolher posições antes de buscar.' },
  };
  state = { ...state, ...(scenarios[scenario] ?? {}) };

  const emit = () => { const copy = structuredClone(state); for (const listener of listeners) listener(copy); };
  const update = patch => { state = { ...state, ...patch }; emit(); return Promise.resolve(); };
  const reply = text => {
    update({ busy: true, messages: [...state.messages, { role: 'user', text }] });
    setTimeout(() => update({ busy: false, messages: [...state.messages, { role: 'assistant', text: 'Resposta simulada do **Parça** (com as fontes pesquisadas) para: ' + text }] }), 1200);
    return Promise.resolve();
  };
  const delay = (value, ms = 160) => new Promise(resolve => setTimeout(() => resolve(structuredClone(value)), ms));
  const augmentList = group => (group === 'mayhem' || group === 'arena' ? Object.entries(augments).map(([id, [augment, rarity]], rank) => ({ id: Number(id), name: augment, rarity, icon: null, sample: sample(220 - rank * 21, 0.58 - rank * 0.016), tier: ['S+', 'S', 'A', 'A', 'B', 'B', 'C', 'D'][rank] })) : []);

  window.leagueParca = {
    getState: () => Promise.resolve(structuredClone(state)),
    onState: callback => { listeners.add(callback); return () => listeners.delete(callback); },
    onNavigate: callback => { navigators.add(callback); return () => navigators.delete(callback); },
    assetUrl: path => {
      if (path.startsWith('/lol-game-data/assets/item/')) return `${ddragon}/14.20.1/img/item/${path.split('/').pop()}`;
      if (path.startsWith('/lol-game-data/assets/spell/')) return `${ddragon}/14.20.1/img/spell/${path.split('/').pop()}`;
      if (path.startsWith('/lol-game-data/assets/perk-images/')) return `${ddragon}/img/${path.slice('/lol-game-data/assets/'.length)}`;
      return `https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/${path.slice('/lol-game-data/assets/'.length).toLowerCase()}`;
    },
    chooseLeagueDirectory: () => Promise.resolve(),
    listWindows: () => Promise.resolve(state.client === 'offline' ? [] : [{ id: 'window:1', name: 'League of Legends' }]),
    startQueue: () => update({ client: 'queueing', phase: 'Matchmaking', search: { timeInQueue: 0, estimatedTime: 95 } }),
    cancelSearch: () => update({ client: 'connected', phase: 'Lobby', search: null }),
    respondReadyCheck: accept => update({ readyCheck: { response: accept ? 'accepted' : 'declined', timer: 5 } }),
    leaveLobby: () => update({ phase: 'None', lobbyQueueId: null, game: null }),
    setAutoaccept: enabled => update({ autoaccept: enabled, settings: { ...state.settings, autoaccept: enabled } }),
    sendMessage: reply,
    analyzeScreen: text => reply(text),
    resetConversation: () => update({ messages: [] }),
    getAiStatus: () => delay([
      { provider: 'codex', name: 'Codex', model: 'GPT-6 Luna', signInWith: 'conta ChatGPT', installed: true, signedIn: true, account: 'Conta ChatGPT' },
      { provider: 'claude', name: 'Claude', model: 'Opus 5.5', signInWith: 'conta Claude', installed: true, signedIn: false, account: null },
      { provider: 'gemini', name: 'Gemini', model: 'Gemini CLI', signInWith: 'conta Google', installed: false, signedIn: false, account: null },
    ], 80),
    aiSignIn: () => Promise.resolve(),
    aiInstallPage: () => Promise.resolve(),
    applyBuild: (_index, part) => update({ messages: [...state.messages, { role: 'notice', text: `${part} aplicado (simulado).` }] }),
    applyPlan: (_plan, part) => update({ messages: [...state.messages, { role: 'notice', text: `${part} aplicado (simulado).` }] }),
    applySuggestion: part => update({ suggestion: state.suggestion && { ...state.suggestion, applied: { ...state.suggestion.applied, [part]: true } }, messages: [...state.messages, { role: 'notice', text: `${part} importado (simulado).` }] }),
    chooseSuggestion: () => Promise.resolve(),
    verifySuggestion: () => reply('Confira a build desta escalação.'),
    dismissError: () => update({ error: null }),
    setPinned: pinned => update({ pinned }),
    setSetting: (key, value) => update({ settings: { ...state.settings, [key]: value }, ...(key === 'autoaccept' ? { autoaccept: value } : {}) }),
    testOverlay: () => Promise.resolve(),
    getGameIndex: () => delay(index, 60),
    getProfile: target => delay(target?.riotId || target?.puuid ? { ...profile, puuid: 'other', name: target.riotId?.split('#')[0] ?? 'Sombra', isMe: false } : profile),
    getMatch: () => delay(detail),
    getChampions: group => delay(champions.map((champion, rank) => ({ ...champion, sample: sample(30 + ((rank * 41) % 200), 0.56 - rank * 0.004), pickRate: 0.03, tier: tiersOrder[Math.floor(rank / champions.length * tiersOrder.length)], positions: group === 'ranked' ? ['MIDDLE'] : [] }))),
    getChampion: id => delay(championDetail(id)),
    getTierList: (group, position) => delay(tierList(group, position)),
    getPickSuggestions: () => delay(state.game?.mapId === 11 && state.champSelect && !state.champSelect.locked ? { key: 'mock', position: 'MIDDLE', opponentId: 238, source: 'opgg', note: null, picks: [
      { championId: 103, position: 'MIDDLE', tier: 'S', sample: sample(97957, 0.512), score: 60, reasons: ['Tier S no Meio (OP.GG, 51%)', 'Você: 64% em 14 jogos'] },
      { championId: 1, position: 'MIDDLE', tier: 'S+', sample: sample(40211, 0.53), score: 58, reasons: ['Tier S+ no Meio (OP.GG, 53%)', 'Bom contra Zed: 56% em 1.204 jogos'] },
      { championId: 99, position: 'MIDDLE', tier: 'A', sample: sample(51000, 0.5), score: 41, reasons: ['Tier A no Meio (OP.GG, 50%)', 'Bom contra Zed: 54% em 860 jogos'] },
      { championId: 45, position: 'MIDDLE', tier: 'A', sample: sample(30500, 0.51), score: 35, reasons: ['Tier A no Meio (OP.GG, 51%)'] },
    ] } : null),
    getAugments: group => delay(augmentList(group)),
    getLibrary: () => delay(library),
    deleteSavedBuild: () => Promise.resolve(),
    favoriteSavedBuild: () => Promise.resolve(),
    applySavedBuild: () => Promise.resolve(),
    search: query => delay({ champions: champions.filter(champion => champion.name.toLowerCase().includes(query.toLowerCase())).slice(0, 8).map(({ id, name: label }) => ({ id, name: label })), player: query.includes('#') ? { puuid: 'other', name: query.split('#')[0], tag: query.split('#')[1] } : null }, 80),
    clearStats: () => update({ stats: { ...state.stats, games: 0, byGroup: {} } }),
  };

  // ?page= opens a page directly (the app starts on Início or, during a match, on Partida).
  const page = params.get('page');
  if (page) {
    const routes = { match: 'match' };
    addEventListener('DOMContentLoaded', () => setTimeout(() => {
      if (routes[page]) { for (const navigate of navigators) navigate(routes[page]); return; }
      const label = { home: 'Início', champions: 'Campeões', tierlist: 'Tier List', mayhem: 'ARAM: Desordem', arena: 'Arena', builds: 'Builds', profile: 'Perfil', overlays: 'Overlays' }[page];
      const button = [...document.querySelectorAll('.subnav button')].find(item => item.textContent.trim().startsWith(label ?? '\u0000'));
      if (button) button.click();
      if (page === 'settings') document.querySelector('[aria-label="Configurações"]')?.click();
      if (page === 'champion') {
        [...document.querySelectorAll('.subnav button')].find(item => item.textContent.includes('Campeões'))?.click();
        setTimeout(() => document.querySelector('.champ-card')?.click(), 500);
      }
      if (page === 'game') setTimeout(() => document.querySelector('.match-row')?.click(), 500);
    }, 400));
  }
})();
