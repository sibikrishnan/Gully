import { Played } from './record.service';

export function standings(teams: string[], games: Played[]) {
  const rows = new Map(teams.map(team_id => [team_id, {
    team_id, played: 0, won: 0, lost: 0, points: 0, point_difference: 0,
    total: 0, opponentsBeaten: [] as string[],
  }]));

  for (const game of games) {
    const a = rows.get(game.challenger_team_id);
    const b = rows.get(game.challenged_team_id);
    if (!a || !b) continue; // A withdrawn team's matches leave both sides' standings.
    const difference = game.challenger_score - game.challenged_score;
    a.played++;
    b.played++;
    a.total += game.challenger_score;
    b.total += game.challenged_score;
    a.point_difference += difference;
    b.point_difference -= difference;
    const [winner, loser] = difference > 0 ? [a, b] : [b, a];
    winner.won++;
    winner.points += 2;
    winner.opponentsBeaten.push(loser.team_id);
    loser.lost++;
  }

  // Head-to-head wins are counted against the whole group tied on points.
  return Array.from(rows.values(), ({ opponentsBeaten, ...row }) => ({
    ...row,
    headToHead: opponentsBeaten.filter(id => rows.get(id)?.points === row.points).length,
  })).sort((a, b) =>
    b.points - a.points || b.headToHead - a.headToHead ||
    b.point_difference - a.point_difference || b.total - a.total ||
    a.team_id.localeCompare(b.team_id)
  ).map(({ total, headToHead, ...row }) => row);
}
