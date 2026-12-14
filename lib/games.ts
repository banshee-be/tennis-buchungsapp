export const levels = ["Einstieg", "Freizeit", "Fortgeschritten", "Wettkampf"];
export const windows = [
  "Mo–Fr vormittags",
  "Mo–Fr nachmittags",
  "Mo–Fr ab 17 Uhr",
  "Wochenende vormittags",
  "Wochenende nachmittags",
  "Wochenende ab 17 Uhr",
];
export type Profile = {
  level: number;
  times: number[];
  visible: boolean;
  ranked: boolean;
  goal: number;
  year: number;
};
export type Game = {
  stamp: string;
  open: boolean;
  size: number;
  pending: string[];
  declined: string[];
  joined: string[];
};
export type GameAction =
  | "open"
  | "close"
  | "invite"
  | "retract"
  | "accept"
  | "decline"
  | "join"
  | "leave";
export function changeGame(
  g: Game,
  players: string[],
  owner: string,
  actor: string,
  action: GameAction,
  target: string,
  size: number,
) {
  const own = owner === actor;
  const waiting = g.pending.includes(actor);
  const full = players.length + g.pending.length >= g.size - 1;
  const remove = (a: string[], id: string) => a.filter((x) => x !== id);
  const game = structuredClone(g);
  if (
    action === "open" &&
    own &&
    [2, 4].includes(size) &&
    players.length + g.pending.length < size
  ) {
    game.open = true;
    game.size = size;
  } else if (action === "close" && own) game.open = false;
  else if (
    action === "invite" &&
    own &&
    !full &&
    target &&
    target !== owner &&
    ![...players, ...g.pending, ...g.declined].includes(target)
  )
    game.pending.push(target);
  else if (action === "retract" && own && g.pending.includes(target))
    game.pending = remove(g.pending, target);
  else if (action === "decline" && !own && waiting) {
    game.pending = remove(g.pending, actor);
    game.declined.push(actor);
  } else if (
    action === "leave" &&
    !own &&
    g.joined.includes(actor) &&
    players.includes(actor)
  ) {
    game.joined = remove(g.joined, actor);
    players = remove(players, actor);
  } else if (
    !own &&
    !players.includes(actor) &&
    players.length < g.size - 1 &&
    ((action === "join" && g.open && !full && !waiting) ||
      (action === "accept" && waiting))
  ) {
    players = [...players, actor];
    game.pending = remove(g.pending, actor);
    game.declined = remove(g.declined, actor);
    game.joined.push(actor);
  } else return null;
  return { game, players };
}
export function fit(a: Profile, b: Profile) {
  const common = a.times.filter((t) => b.times.includes(t)),
    diff = Math.abs(a.level - b.level);
  return {
    common,
    score:
      b.visible && common.length && diff <= 1
        ? common.length * 2 + (diff === 0 ? 3 : 0)
        : 0,
  };
}
export function repeatDate(start: string, now: string) {
  const t = Date.parse(start),
    next =
      t +
      Math.max(
        1,
        Math.floor((Date.parse(now.slice(0, 19) + "Z") - t) / 604800000) + 1,
      ) *
        604800000;
  return new Date(next).toISOString().slice(0, 10);
}
export function badges(count: number) {
  return [
    [1, "Saisonstart"],
    [5, "Stammspieler"],
    [15, "Dauerbrenner"],
    [30, "Platzprofi"],
  ]
    .filter(([n]) => count >= Number(n))
    .map(([, name]) => String(name));
}
