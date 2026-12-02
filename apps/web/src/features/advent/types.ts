// What games-api's /v1/advent routes answer with.

export type DoorKind = "open" | "quiz" | "poll";
export type RewardKind = "points" | "hive" | "hp" | "delegation" | "spotlight";
export type DoorStatus = "locked" | "open" | "closed" | "drawn";

/// What anyone may see of a door: its content only once it has unlocked.
export interface PublicDoor {
  day: number;
  unlockAt: string;
  closeAt: string;
  kind: DoorKind;
  reward: { kind: RewardKind; amounts: number[] };
  status: DoorStatus;
  prompt?: string;
  choices?: string[];
  artwork?: string | null;
}

export type PayoutStatus = "pending" | "paid" | "failed" | "unconfirmed" | "cancelled";

/// The signed-in reader's part in one door.
export interface MeDoor {
  opened: boolean;
  answered: boolean;
  late: boolean;
  prize?: { place: number; kind: RewardKind; amount: number; status: PayoutStatus };
  participation?: { amount: number; status: "paid" | "pending" };
  /// The entry as committed when its door closed: only its owner sees the secret.
  fingerprint?: string;
  secret?: string;
}

export interface SeasonState {
  season: number;
  doors: PublicDoor[];
  /// Participation Points not paid out yet.
  pool?: { left: number };
  me?: {
    account: string;
    doors: Record<string, MeDoor>;
    answered: number;
    reminders: boolean;
    /// A place in the grand draw.
    grand?: { place: number; amount: number; status: PayoutStatus };
    /// The reader's entry in the grand draw, once the season is sealed.
    grandEntry?: { fingerprint: string; secret: string };
  };
}

export interface OpenedDoor extends PublicDoor {
  entry: { answered: boolean; answer: string | null; choice: number | null; late: boolean; wave: string | null };
}

/// A draw's entries as committed before its seed block existed: the root over
/// their fingerprints, posted on chain.
export interface Commitment {
  root: string | null;
  count: number | null;
  committedAt: string | null;
  tx: string | null;
  postedAt: string | null;
  /// When a door's verdicts were frozen (doors only).
  judgedAt?: string | null;
  seedAt: string | null;
}

/// What a committed draw publishes: no name but the winners'.
export interface Revealed {
  commit?: Commitment;
  /// Every committed entry as its fingerprint: anyone can redo the draw from the eligible ones.
  fingerprints?: { fingerprint: string; eligible: boolean }[];
  /// A fingerprint; only a server from before commitments sends an account.
  skipped?: { fingerprint?: string | null; account?: string; cause: string }[];
  winners: { place: number; account: string; fingerprint?: string | null; secret?: string | null; cancelled?: boolean }[];
}

export interface DoorResult extends Revealed {
  day: number;
  seedBlock: number | null;
  seedId: string | null;
  rule?: string;
  eligibleCount?: number;
  /// Only from a server that still names every qualifier (before commitments).
  eligible?: string[] | null;
  entries: number;
  answerIndex?: number;
  tallies?: number[];
}

/// The season's grand draw among readers who answered most doors, in Points.
export interface GrandDraw {
  season: number;
  status: "scheduled" | "drawn";
  drawAt: string;
  minDoors: number;
  amounts: number[];
  seedBlock?: number | null;
  seedId?: string | null;
  rule?: string;
  eligibleCount?: number;
  commit?: Commitment;
  fingerprints?: { fingerprint: string; eligible: boolean }[];
  skipped?: { fingerprint?: string | null; account?: string; cause: string }[];
  winners?: { place: number; account: string; fingerprint?: string | null; secret?: string | null; cancelled?: boolean }[];
}
