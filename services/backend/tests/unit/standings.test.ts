import { standings } from '../../src/services/competition-service/services/standings.service';

function win(a: string, b: string, scored: number, conceded: number) {
  return {
    challenger_team_id: a, challenged_team_id: b,
    challenger_score: scored, challenged_score: conceded,
  };
}

it('counts head-to-head wins across the full tied group before point difference', () => {
  const rows = standings(['a', 'b', 'c', 'd', 'e'], [
    win('a', 'b', 1, 0), win('a', 'c', 1, 0),
    win('b', 'c', 2, 0), win('b', 'd', 5, 0),
    win('c', 'd', 10, 0), win('c', 'e', 10, 0),
  ]);
  expect(rows.map(row => row.team_id)).toEqual(['a', 'b', 'c', 'e', 'd']);
});

it('breaks circular ties by difference, total score and then id', () => {
  const teams = ['c', 'b', 'a'];
  const games = [win('a', 'b', 2, 1), win('b', 'c', 3, 2), win('c', 'a', 2, 1)];
  expect(standings(teams, games).map(row => row.team_id)).toEqual(['b', 'c', 'a']);
  games[2] = win('c', 'a', 3, 1);
  expect(standings(teams, games).map(row => row.team_id)).toEqual(['c', 'b', 'a']);
});
