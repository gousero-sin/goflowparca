export type ClientState = 'offline' | 'connected' | 'queueing' | 'ready-check' | 'champ-select' | 'in-game';
export type QueueOption = { id: number; name: string; available: boolean };
/** A rune or item as the assistant named it; `id` is the Riot id when the model gave one. */
export type BuildRef = { name: string; id?: number };
/** Machine-readable build proposed by the assistant; the app validates it before applying. */
export type BuildPlan = {
  champion: string;
  runes?: {
    primaryTree?: string;
    /** Keystone first, then the three primary runes. */
    primary: BuildRef[];
    secondaryTree?: string;
    secondary: BuildRef[];
    shards: BuildRef[];
  };
  items?: Array<{ block: string; items: BuildRef[] }>;
  /** Two summoner spells; applying keeps Flash on the key the player already uses. */
  spells?: BuildRef[];
  /** First levels and the order to max the basic abilities (R whenever it can level). */
  skills?: { start: BasicSkill[]; max: BasicSkill[] };
};
export type BasicSkill = 'Q' | 'W' | 'E';
export type BuildPart = 'runes' | 'items' | 'spells';
export type ChatMessage = { role: 'user' | 'assistant' | 'error' | 'notice'; text: string; build?: BuildPlan };
export type CaptureWindow = { id: string; name: string };
export type Summoner = { name: string; tag: string | null; level: number; puuid?: string | null; iconId?: number | null };
export type QueueSearch = { timeInQueue: number; estimatedTime: number | null };
export type ReadyCheckInfo = { response: 'none' | 'accepted' | 'declined'; timer?: number | null };

/** Summoner's Rift positions, as the client names them. */
export type Position = 'TOP' | 'JUNGLE' | 'MIDDLE' | 'BOTTOM' | 'UTILITY';
export const positions: readonly Position[] = ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY'];
/** Families of queues whose games are comparable for builds and statistics. */
export type QueueGroup = 'ranked' | 'normal' | 'aram' | 'mayhem' | 'arena' | 'other';
export type Tier = 'S+' | 'S' | 'A' | 'B' | 'C' | 'D';
/** Games and wins behind a number: every statistic shows its sample. */
export type Sample = { games: number; wins: number };

/** A player in champion select. Names and puuids only when the client shows them. */
export type PickSlot = {
  cellId: number;
  championId: number | null;
  champion: string | null;
  position: Position | null;
  isMe: boolean;
  puuid: string | null;
  name: string | null;
  spells: [number, number] | null;
};
export type ChampSelectInfo = {
  champion: string | null;
  position: string | null;
  allies: string[];
  enemies: string[];
  /** Every pick is locked (finalization): the lineup of this game is known. */
  complete: boolean;
  /** Identifies this champion select, so automatic steps run once per game. */
  sessionKey: string | null;
  championId?: number | null;
  /** My pick is final: locked in draft modes; in ARAM the current champion (a swap changes it). */
  locked?: boolean;
  positionKey?: Position | null;
  myTeam?: PickSlot[];
  theirTeam?: PickSlot[];
  /** ARAM bench: champions anyone on my team can swap for. */
  bench?: number[];
  bans?: number[];
  /** PLANNING, BAN_PICK, FINALIZATION... */
  timerPhase?: string | null;
  /** Seconds left in the current phase. */
  timeLeft?: number | null;
};
/** The lobby or match the client is in: which queue, map and mode. */
export type GameInfo = {
  gameId: number | null;
  queueId: number | null;
  /** Localized queue name, e.g. "ARAM: Desordem". */
  queueName: string | null;
  /** 11 Summoner's Rift, 12 Howling Abyss, 30 Arena. */
  mapId: number | null;
  /** Client game mode, e.g. CLASSIC, ARAM, KIWI, CHERRY. */
  gameMode: string | null;
};
export type ThemeName = 'dark' | 'blue';
/** Where Flash goes when spells are imported: kept where the player has it, or always on D or F. */
export type FlashKey = 'keep' | 'D' | 'F';
/** Who answers as the Parça: each one runs through its own program installed on this PC, signed in there. */
export type AiProvider = 'codex' | 'claude' | 'gemini';
/** What the user reads of each assistant: its name, the model it answers with, and the account its sign-in uses. */
export const aiNames: Record<AiProvider, { name: string; model: string; signInWith: string }> = {
  codex: { name: 'Codex', model: 'GPT-6 Luna', signInWith: 'conta ChatGPT' },
  claude: { name: 'Claude', model: 'Opus 5.5', signInWith: 'conta Claude' },
  gemini: { name: 'Gemini', model: 'Gemini CLI', signInWith: 'conta Google' },
};
/** One of the assistants the Parça can use, as found on this PC. */
export type AiStatus = {
  provider: AiProvider;
  /** e.g. "Claude". */
  name: string;
  /** The model it answers with, e.g. "Opus 5.5". */
  model: string;
  /** The account its sign-in uses, e.g. "conta ChatGPT". */
  signInWith: string;
  /** Its program was found on this PC. */
  installed: boolean;
  /** Signed in there; null when the app cannot tell. */
  signedIn: boolean | null;
  /** What the sign-in is, when the program says, e.g. "Assinatura Max". */
  account: string | null;
};
export type AppSettings = {
  /** The assistant (chat, tips, reviews). Off on a fresh install: nothing is sent to any AI until it is turned on. */
  aiEnabled: boolean;
  aiProvider: AiProvider;
  /** Start hidden in the tray when Windows starts (installed app only). */
  startWithWindows: boolean;
  /** Bring the window up when the League client opens. */
  showWhenLeagueOpens: boolean;
  /** Bring the window up on the match page when champion select starts. */
  openOnChampSelect: boolean;
  /** The GoFlowOS intro, once per run. */
  introVideo: boolean;
  theme: ThemeName;
  /** Accept every ready check. Saved, on by default. */
  autoaccept: boolean;
  /** Import a build as soon as my champion is locked (or swapped, in ARAM): statistics, Riot's pages and the library. */
  instantBuild: boolean;
  /** When every champion is locked, ask the assistant to check this game's build (with a screenshot). */
  autoBuildInChampSelect: boolean;
  /** Skip the assistant's check when the library already has a build it verified for this matchup. */
  reuseVerifiedBuilds: boolean;
  /** Parts imported without a click, in champion select, for my champion only. */
  importRunes: boolean;
  importSpells: boolean;
  importItems: boolean;
  flashKey: FlashKey;
  /** Read public match histories through the client, slowly, to build the local statistics. */
  statsCollector: boolean;
  /** Hide other players' ranks and numbers (champion select, scouting). */
  antiTilt: boolean;
  /** In-game floating tips (next item, skills), from the official Live Client Data API. */
  overlayEnabled: boolean;
  /** When I die, ask the assistant for one short tip. */
  overlayAiTips: boolean;
  /** Remind dragon, Baron and inhibitor respawns a minute ahead (Summoner's Rift). */
  overlayObjectives: boolean;
  /** ARAM: Desordem: read the augment cards off the screen when they are offered and mark the best one. */
  readAugments: boolean;
  /** Read the tips aloud (Windows voice): works even when no window can show over the game. */
  overlayVoice: boolean;
  /** CS and gold against the local averages for my champion, in the panel and at 10/15/20 min. */
  overlayBenchmarks: boolean;
  /** Ranks and form of the players when the match starts. */
  overlayScouting: boolean;
  /** When a match ends, send its real stats to the assistant for a review. */
  autoReview: boolean;
};
/** The game's video setting: in true exclusive fullscreen no window can appear above it. */
export type GameWindowMode = 'fullscreen' | 'windowed' | 'borderless';
/** A floating tip from the in-game coach. */
export type LiveTip = {
  id: string;
  /** `status`: the panel Ctrl+Alt+P shows on demand. */
  kind: 'item' | 'skill' | 'objective' | 'ai' | 'augment' | 'status' | 'benchmark' | 'scouting';
  /** Short label, e.g. "Próximo item". */
  title: string;
  text: string;
  /** Game clock, in seconds. */
  time: number;
  /** The augments on screen, rated: the tip lists them. */
  offer?: AugmentOffer;
};
/** One of the augments offered on screen (ARAM: Desordem), rated for my champion. */
export type AugmentOption = {
  id: number;
  name: string;
  tier: Tier;
  /** The one to take: the best rated of the offer. */
  best: boolean;
  /** Everyone's games with it in this mode, and my champion's. */
  sample: Sample;
  champion: Sample;
  /** OP.GG's tier for my champion (3 to 5: its list leaves the two best tiers out); null when it is not on the list. */
  opggTier: number | null;
  /** Centre of its card, as a share of the game window's width. */
  x: number;
};
/** `top`: where the titles of the cards are, as a share of the game window's height. */
export type AugmentOffer = { options: AugmentOption[]; top: number };
/** A mark over an augment card: `left` is the card's centre in the marks window, as a share of its width. */
export type OfferMark = AugmentOption & { left: number };
export type ClientDetails = {
  phase: string | null;
  summoner: Summoner | null;
  patch: string | null;
  /** Queue of the lobby the player is in (Lobby phase only). */
  lobbyQueueId: number | null;
  search: QueueSearch | null;
  readyCheck: ReadyCheckInfo | null;
  champSelect: ChampSelectInfo | null;
  /** Lobby, queue, champion select or match in progress; null on the home screen. */
  game: GameInfo | null;
};

// ---------- builds ----------

/** Where a part of a build came from. */
export type BuildSource = 'opgg' | 'stats' | 'riot' | 'library' | 'luna' | 'default';
export type SuggestionPart = 'runes' | 'spells' | 'items' | 'skills';
export type RuneOption = { primaryStyleId: number; subStyleId: number; perks: number[]; sample: Sample | null; source: BuildSource };
export type ItemPathOption = { items: number[]; sample: Sample };
export type AugmentStat = { id: number; name: string; rarity: string | null; icon: string | null; sample: Sample; tier: Tier };
/** The build of my champion in this champion select, ready to import. */
export type BuildSuggestion = {
  key: string;
  championId: number;
  champion: string;
  group: QueueGroup;
  position: Position | null;
  /** Lane opponent (Summoner's Rift), when known. */
  opponent: string | null;
  opponentId: number | null;
  enemies: string[];
  enemyIds: number[];
  plan: BuildPlan;
  sources: Partial<Record<SuggestionPart, BuildSource>>;
  samples: Partial<Record<SuggestionPart | 'champion', Sample>>;
  patch: string | null;
  /** Strong augments for this champion (ARAM: Desordem, Arena). */
  augments: AugmentStat[];
  alternatives: { runes: RuneOption[]; core: ItemPathOption[]; boots: ItemPathOption[]; starting: ItemPathOption[]; situational: ItemPathOption[] };
  applied: Partial<Record<BuildPart, boolean>>;
  /** The saved build in use, when the library had one for this matchup. */
  libraryId: string | null;
  /** The assistant checked this build against this lineup. */
  verified: boolean;
  note: string | null;
};
export type SavedBuild = {
  id: string;
  championId: number;
  champion: string;
  group: QueueGroup;
  position: Position | null;
  /** Lane opponent's champion id (Summoner's Rift). */
  opponentId: number | null;
  opponent: string | null;
  enemyIds: number[];
  enemies: string[];
  plan: BuildPlan;
  source: BuildSource;
  note: string | null;
  patch: string | null;
  createdAt: number;
  lastUsedAt: number;
  uses: number;
  wins: number;
  losses: number;
  favorite: boolean;
};

// ---------- statistics and pages ----------

export type StatsStatus = {
  enabled: boolean;
  games: number;
  byGroup: Partial<Record<QueueGroup, number>>;
  /** Collecting right now; false when paused or off. */
  collecting: boolean;
  /** Why the collector waits ("seleção de campeões", "limite por hora"...). */
  paused: string | null;
  requestsToday: number;
  lastAdded: number | null;
  patch: string | null;
};
export type RankEntry = { queue: 'solo' | 'flex'; tier: string; division: string | null; lp: number; wins: number; losses: number };
export type MatchSummary = {
  gameId: number; queueId: number; group: QueueGroup; queueName: string | null; at: number; duration: number; win: boolean; remake: boolean;
  championId: number; kills: number; deaths: number; assists: number; cs: number; gold: number; damage: number; vision: number; level: number;
  items: number[]; trinket: number | null; spells: [number, number]; keystone: number | null; subStyle: number | null; augments: number[]; position: Position | null;
};
export type ChampionRecord = { championId: number; sample: Sample; kills: number; deaths: number; assists: number; csPerMin: number };
export type ProfileData = {
  puuid: string; name: string; tag: string | null; level: number; iconId: number | null; isMe: boolean;
  ranks: RankEntry[];
  matches: MatchSummary[];
  champions: ChampionRecord[];
  summary: { games: number; wins: number; kills: number; deaths: number; assists: number; csPerMin: number };
};
export type Accolade = { key: string; title: string; text: string };
export type MatchPlayer = {
  participantId: number; teamId: number; championId: number; name: string | null; isMe: boolean; position: Position | null;
  kills: number; deaths: number; assists: number; cs: number; gold: number; damage: number; damageTaken: number; healing: number; vision: number; level: number;
  items: number[]; trinket: number | null; spells: [number, number]; keystone: number | null; subStyle: number | null; augments: number[];
  /** Short badge, e.g. "Mais dano". */
  badge: string | null;
};
export type MatchDetail = {
  gameId: number; queueId: number; group: QueueGroup; queueName: string | null; mapId: number; patch: string | null; at: number; duration: number; remake: boolean;
  teams: Array<{ teamId: number; win: boolean; kills: number; gold: number; damage: number; players: MatchPlayer[] }>;
  me: number | null;
  accolades: Accolade[];
  timeline: { minutes: number[]; gold: number[]; cs: number[]; opponentGold: number[] | null; opponentCs: number[] | null; teamGoldDiff: number[] } | null;
  deaths: Array<{ time: number; killer: number | null; assists: number[] }>;
  benchmarks: BenchmarkLine[];
};
export type Ability = { key: 'P' | 'Q' | 'W' | 'E' | 'R'; name: string; icon: string | null; description: string };
export type MatchupRow = { championId: number; sample: Sample };
export type ChampionListEntry = { id: number; name: string; alias: string; roles: string[]; sample: Sample | null; pickRate: number | null; tier: Tier | null; positions: Position[] };
export type ChampionDetail = {
  id: number; name: string; alias: string; title: string; roles: string[]; damageType: string | null; difficulty: number | null;
  abilities: Ability[];
  group: QueueGroup; position: Position | null;
  positions: Array<{ position: Position; games: number }>;
  sample: Sample | null; pickRate: number | null; tier: Tier | null;
  suggestion: BuildSuggestion | null;
  riot: RuneOption[];
  counters: MatchupRow[];
  synergies: MatchupRow[];
  personal: (Sample & { kda: number; csPerMin: number }) | null;
  library: SavedBuild[];
  patch: string | null;
  /** Where the tier, rates and counters came from: OP.GG, or the games this client read. */
  source: StatsSource;
};
/** OP.GG, or the local games this client read. */
export type StatsSource = 'opgg' | 'local';
/** A champion worth picking in this champion select, and why. */
export type PickSuggestion = { championId: number; position: Position | null; tier: Tier | null; sample: Sample | null; reasons: string[]; score: number };
export type PickSuggestions = { key: string; position: Position | null; opponentId: number | null; source: StatsSource; picks: PickSuggestion[]; note: string | null };
export type TierListEntry = { championId: number; position: Position | null; sample: Sample; pickRate: number; banRate: number; tier: Tier };
export type TierList = { group: QueueGroup; position: Position | null; patch: string | null; games: number; minGames: number; entries: TierListEntry[]; source: StatsSource; note: string | null };
export type SearchResult = { champions: Array<{ id: number; name: string }>; player: { puuid: string; name: string; tag: string | null } | null };
/** Names and icon paths of the game's objects, for the interface. Icons are client asset paths. */
export type GameIndex = {
  patch: string | null;
  champions: Array<{ id: number; name: string; alias: string; roles: string[] }>;
  items: Record<number, { name: string; icon: string | null; price: number }>;
  perks: Record<number, { name: string; icon: string | null; short: string | null }>;
  styles: Record<number, { name: string; icon: string | null; slots: number[][] }>;
  spells: Record<number, { name: string; icon: string | null }>;
  augments: Record<number, { name: string; icon: string | null; rarity: string | null }>;
};

// ---------- in game ----------

export type BenchmarkLine = {
  key: 'cs' | 'gold' | 'kp' | 'kda' | 'level' | 'vision';
  label: string;
  value: number;
  /** Local average for this champion at this minute; null without enough games. */
  average: number | null;
  /** My own average with this champion. */
  mine: number | null;
};
export type ObjectiveTimer = { key: string; label: string; at: number; fromEvent: boolean };
export type LivePlayerView = {
  name: string; champion: string; team: string; isMe: boolean; level: number; dead: boolean;
  kills: number; deaths: number; assists: number; cs: number; items: number[]; itemValue: number;
};
export type LiveView = {
  time: number; mode: string; map: number;
  myTeam: LivePlayerView[]; enemyTeam: LivePlayerView[];
  benchmarks: BenchmarkLine[];
  timers: ObjectiveTimer[];
  itemDiff: { team: number; enemy: number; opponent: string | null; mine: number; theirs: number | null };
  nextItem: { id: number; name: string; missing: number } | null;
  skill: string | null;
};
export type ScoutPlayer = {
  team: 'ally' | 'enemy'; isMe: boolean; name: string | null; championId: number | null;
  rank: RankEntry | null;
  /** Recent games with this champion (their own history). */
  champion: (Sample & { kda: number }) | null;
  recent: Sample | null;
};
export type ScoutReport = { key: string; at: number; players: ScoutPlayer[] };

export type AppState = ClientDetails & {
  client: ClientState;
  queues: QueueOption[];
  selectedQueueId: number | null;
  autoaccept: boolean;
  /** An assistant turn is running. */
  busy: boolean;
  /** A client action (start, cancel, accept...) is running. Independent from the chat. */
  clientBusy: boolean;
  error: string | null;
  messages: ChatMessage[];
  pinned: boolean;
  settings: AppSettings;
  /** Tips of the match in progress, newest last. */
  liveTips: LiveTip[];
  /** From the game's Config/game.cfg; null until the League folder is known. */
  gameWindowMode: GameWindowMode | null;
  /** The build of the current champion select. */
  suggestion: BuildSuggestion | null;
  /** The running match, from the Live Client Data API. */
  live: LiveView | null;
  /** Players of this champion select or match. */
  scouting: ScoutReport | null;
  stats: StatsStatus;
  /** Last finished match, for the match page after the game. */
  lastGameId: number | null;
};
export type SettingValue<K extends keyof AppSettings> = AppSettings[K];
export interface LeagueParcaApi {
  getState(): Promise<AppState>;
  /** URL of a client asset (champion icon, item...), served from the local cache. */
  assetUrl(path: string): string;
  chooseLeagueDirectory(): Promise<void>;
  listWindows(): Promise<CaptureWindow[]>;
  startQueue(queueId: number): Promise<void>;
  cancelSearch(): Promise<void>;
  respondReadyCheck(accept: boolean): Promise<void>;
  leaveLobby(): Promise<void>;
  setAutoaccept(enabled: boolean): Promise<void>;
  sendMessage(text: string): Promise<void>;
  analyzeScreen(text: string, sourceId: string): Promise<void>;
  resetConversation(): Promise<void>;
  /** The assistants this PC has, and whether each is signed in. */
  getAiStatus(): Promise<AiStatus[]>;
  /** Opens the provider's own sign-in (its program, in a terminal window and the browser). */
  aiSignIn(provider: AiProvider): Promise<void>;
  /** Opens the page where the provider's program is downloaded. */
  aiInstallPage(provider: AiProvider): Promise<void>;
  applyBuild(messageIndex: number, part: BuildPart): Promise<void>;
  /** Imports a part of a build shown on a page (champion page); the main process validates it first. */
  applyPlan(plan: BuildPlan, part: BuildPart): Promise<void>;
  /** Imports a part of the current champion select's build. */
  applySuggestion(part: BuildPart): Promise<void>;
  /** Uses another rune page or core path of the suggestion. */
  chooseSuggestion(choice: { runes?: number; core?: number }): Promise<void>;
  /** Asks the assistant to check the current build against this lineup now. */
  verifySuggestion(): Promise<void>;
  dismissError(): Promise<void>;
  setPinned(pinned: boolean): Promise<void>;
  setSetting<K extends keyof AppSettings>(key: K, value: AppSettings[K]): Promise<void>;
  /** Shows a sample tip on the overlay, to check where it appears. */
  testOverlay(): Promise<void>;
  getGameIndex(): Promise<GameIndex>;
  getProfile(target?: { puuid?: string; riotId?: string }): Promise<ProfileData>;
  getMatch(gameId: number, puuid?: string): Promise<MatchDetail>;
  getChampions(group: QueueGroup): Promise<ChampionListEntry[]>;
  getChampion(championId: number, group: QueueGroup, position: Position | null): Promise<ChampionDetail>;
  getTierList(group: QueueGroup, position: Position | null): Promise<TierList>;
  /** Champions to pick in this champion select (Summoner's Rift); null elsewhere. */
  getPickSuggestions(): Promise<PickSuggestions | null>;
  getAugments(group: QueueGroup, championId?: number | null): Promise<AugmentStat[]>;
  getLibrary(): Promise<SavedBuild[]>;
  deleteSavedBuild(id: string): Promise<void>;
  favoriteSavedBuild(id: string, favorite: boolean): Promise<void>;
  applySavedBuild(id: string, part: BuildPart): Promise<void>;
  search(query: string): Promise<SearchResult>;
  clearStats(): Promise<void>;
  onState(callback: (state: AppState) => void): () => void;
  /** The main process asks for a page (champion select starting, a match ending). */
  onNavigate(callback: (page: string) => void): () => void;
}
/** Only the overlay page's bridge: it receives tips and nothing else. */
export interface OverlayApi {
  /** `speak`: read this tip aloud too. */
  onTip(callback: (tip: LiveTip, speak: boolean) => void): () => void;
  /** Take the tips of this kind off the screen now (the hotkey closing the status panel). */
  onDismiss(callback: (kind: LiveTip['kind']) => void): () => void;
  /** The marks over the augment cards on screen, or null when the cards are gone. */
  onOffer(callback: (marks: OfferMark[] | null) => void): () => void;
}
export const defaultSettings = (): AppSettings => ({
  aiEnabled: false, aiProvider: 'codex',
  startWithWindows: true, showWhenLeagueOpens: true, openOnChampSelect: true, introVideo: true, theme: 'dark',
  autoaccept: true,
  instantBuild: true, autoBuildInChampSelect: true, reuseVerifiedBuilds: true, importRunes: true, importSpells: true, importItems: true, flashKey: 'keep',
  statsCollector: true, antiTilt: false,
  overlayEnabled: true, overlayAiTips: true, overlayObjectives: false, readAugments: true, overlayVoice: false, overlayBenchmarks: true, overlayScouting: true,
  autoReview: true,
});
/** Choices of the settings that are not on/off. */
export const settingChoices: Partial<Record<keyof AppSettings, readonly string[]>> = {
  theme: ['dark', 'blue'],
  flashKey: ['keep', 'D', 'F'],
  aiProvider: ['codex', 'claude', 'gemini'],
};
export const emptyStats = (): StatsStatus => ({ enabled: true, games: 0, byGroup: {}, collecting: false, paused: null, requestsToday: 0, lastAdded: null, patch: null });
export const emptyDetails = (): ClientDetails => ({
  phase: null, summoner: null, patch: null, lobbyQueueId: null, search: null, readyCheck: null, champSelect: null, game: null,
});
export const initialState = (): AppState => ({
  ...emptyDetails(),
  client: 'offline', queues: [], selectedQueueId: null,
  autoaccept: defaultSettings().autoaccept, busy: false, clientBusy: false, error: null, messages: [], pinned: false,
  settings: defaultSettings(), liveTips: [], gameWindowMode: null,
  suggestion: null, live: null, scouting: null, stats: emptyStats(), lastGameId: null,
});
