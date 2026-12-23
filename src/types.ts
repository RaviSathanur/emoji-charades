export interface Movie {
  title: string;
  industry: string;
  diff: number; // 1 easy, 2 medium, 3 hard
  emojis: string[];
  year: number;
  cast: string;
  story: string;
  why: string; // one "|"-separated note per emoji
}

export interface GameConfig {
  names: string[];
  secs: number;
  rounds: number;
  diff: number;
  inds: string[];
  hard?: boolean;
  auto?: boolean;
}

export interface LiveSettings {
  hard?: boolean;
  auto?: boolean;
  minDiff?: number;
  secs?: number;
}

export type Phase = "ready" | "playing" | "result" | "final";

/** Full private state: host screen only. */
export interface HostState {
  phase: Phase;
  names: string[];
  scores: number[];
  round: number;
  rounds: number;
  single: string | null;
  minDiff: number;
  cardDiff: number;
  auto: boolean;
  hard: boolean;
  curHard: boolean;
  nEmoji: number;
  secs: number;
  elapsed: number;
  shown: number;
  hints: string[];
  pts: number;
  title: string;
  emojis: string[];
  why: string[];
  winner: number | null;
  won: number;
}

/** What players may see during a game. Firebase drops empty arrays, hence the optional lists. */
export interface PublicGame {
  phase: Phase;
  names: string[];
  scores?: number[];
  round: number;
  rounds: number;
  single: string;
  secs: number;
  elapsed: number;
  pts: number;
  emojis?: string[];
  hints?: string[];
  winner: number; // -1 = nobody
  won: number;
  title: string; // empty until the result
}

export interface Lobby {
  phase: "idle";
  names?: string[];
}

export type PublicState = PublicGame | Lobby;

export interface PlayerInfo {
  name: string;
  team: number; // -1 = watching
}

export interface Player extends PlayerInfo {
  id: string;
}

export interface HostSession {
  pin: string;
  publish(state: PublicState): void | Promise<void>;
  onPlayers(cb: (players: Player[]) => void): void;
  close(): void | Promise<void>;
}

export interface PlayerSession {
  onState(cb: (state: PublicState) => void): void;
  join(info: PlayerInfo): void | Promise<void>;
  close(): void;
}

export interface Transport {
  mode: "local" | "firebase";
  hostSignIn(): Promise<string>;
  resumeHostSignIn?(): Promise<string | null>;
  catalog(): Promise<Movie[]>;
  host(): Promise<HostSession>;
  player(pin: string): Promise<PlayerSession>;
}
