export interface PlaySubmission {
  day: number;
  route: string[];
  tiers: number[];
  hops: number;
  par: number;
  score: number;
  deviceId: string;
  ms: number;
}

export interface ChallengeSide {
  route: string[];
  tiers: number[];
  hops: number;
  par: number;
  score: number;
}

export interface Challenge {
  id: string;
  day: number;
  start: string;
  target: string;
  sender: ChallengeSide;
  reply: ChallengeSide | null;
  isSender: boolean;
}

export interface DayStats {
  plays: number;
  atOrUnderPar: number;
  averageHops: number;
  starts: number;
  completionRate: number | null;
  medianMs: number | null;
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `Server error ${res.status}`);
  return body as T;
}

export const server = {
  submitPlay: (p: PlaySubmission) =>
    call<{ ok: true }>("/plays", { method: "POST", body: JSON.stringify(p) }),
  stats: (day: number) => call<DayStats>(`/stats/${day}`),
  start: (day: number, deviceId: string) =>
    call<{ ok: true }>("/starts", {
      method: "POST",
      body: JSON.stringify({ day, deviceId }),
    }),
  createChallenge: (p: PlaySubmission) =>
    call<{ id: string }>("/challenges", {
      method: "POST",
      body: JSON.stringify(p),
    }),
  getChallenge: (id: string, deviceId: string) =>
    call<Challenge>(
      `/challenges/${encodeURIComponent(id)}?device=${encodeURIComponent(deviceId)}`,
    ),
  replyChallenge: (id: string, p: PlaySubmission) =>
    call<Challenge>(`/challenges/${encodeURIComponent(id)}/reply`, {
      method: "POST",
      body: JSON.stringify(p),
    }),
};
