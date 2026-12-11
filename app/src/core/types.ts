export interface Article {
  title: string;
  views: number;
  vital: boolean;
  hub: boolean;
}

export interface ArticleNode extends Article {
  branches: Article[];
  live: boolean;
}

export interface DailyPair {
  start: string;
  target: string;
  par: number;
  reversePar: number;
}

export interface Schedule {
  launch: string;
  pairs: DailyPair[];
}

export type ShardRecord = [
  views: number,
  flags: number,
  branches: [string, number, number][],
];
export type Shard = Record<string, ShardRecord>;

export const FLAG_VITAL = 1;
export const FLAG_HUB = 2;

export interface Practice {
  titles: string[];
  pairs: [start: number, target: number, par: number][];
}
