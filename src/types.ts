export type CardKind = "movie" | "song";

export interface Movie {
  kind?: "movie"; // optional for older catalog JSON without kind
  title: string;
  industry: string;
  diff: number; // 1 easy, 2 medium, 3 hard
  emojis: string[];
  year: number;
  cast: string;
  story: string;
  why: string; // one "|"-separated note per emoji
}

export interface Song {
  kind: "song";
  title: string;
  genre: string;
  decade: string;
  diff: number;
  emojis: string[];
  year: number;
  artist: string;
  hook: string; // short paraphrase; must not contain title words
  why: string;
  deezerId?: number;
  clip?: string; // locally served clip, e.g. clips/foo.mp3 (from private/clips)
  clipFrom?: "start" | "preview"; // start = begins at 0:00; preview = public 30s preview, usually mid-song
}

export type Card = Movie | Song;

export interface Catalog {
  movies: Movie[];
  songs: Song[];
}

export type AudioSource =
  | { kind: "deezer"; id: number }
  | { kind: "url"; url: string; from?: "start" | "preview" }
  | { kind: "spotify" }; // host-only: played via Spotify Connect (see spotify.ts), never sent to players

export type Hint =
  | { type: "text"; text: string }
  | { type: "audio"; source: AudioSource; label?: string; spotify?: true };

export interface GameConfig {
  kind: CardKind;
  names: string[];
  secs: number;
  rounds: number;
  diff: number;
  inds: string[]; // movies
  genres: string[]; // songs
  decades: string[]; // songs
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
  kind: CardKind;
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
  hints: Hint[];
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
  kind?: CardKind;
  names: string[];
  scores?: number[];
  round: number;
  rounds: number;
  single: string;
  secs: number;
  elapsed: number;
  pts: number;
  emojis?: string[];
  hints?: Hint[];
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
  catalog(): Promise<Catalog>;
  host(): Promise<HostSession>;
  player(pin: string): Promise<PlayerSession>;
}
