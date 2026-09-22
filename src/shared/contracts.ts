export type ClientState = 'offline' | 'connected' | 'queueing' | 'ready-check' | 'in-game';
export type QueueOption = { id: number; name: string; available: boolean };
export type ChatMessage = { role: 'user' | 'assistant' | 'error'; text: string };
export type CaptureWindow = { id: string; name: string };
export type AppState = {
  client: ClientState;
  queues: QueueOption[];
  selectedQueueId: number | null;
  autoaccept: boolean;
  busy: boolean;
  error: string | null;
  messages: ChatMessage[];
};
export interface LeagueParcaApi {
  getState(): Promise<AppState>;
  chooseLeagueDirectory(): Promise<void>;
  listWindows(): Promise<CaptureWindow[]>;
  startQueue(queueId: number): Promise<void>;
  setAutoaccept(enabled: boolean): Promise<void>;
  sendMessage(text: string): Promise<void>;
  analyzeScreen(text: string, sourceId: string): Promise<void>;
  onState(callback: (state: AppState) => void): () => void;
}
export const initialState = (): AppState => ({
  client: 'offline', queues: [], selectedQueueId: null,
  autoaccept: false, busy: false, error: null, messages: [],
});
