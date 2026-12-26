import request from 'supertest';
import app from '../../src/app';
import db from '../../src/shared/database/connection';
import { generateAccessToken } from '../../src/shared/utils/jwt.utils';

const hours = (n: number) => new Date(Date.now() + n * 3600000).toISOString();
const score = { challenger_score: 11, challenged_score: 6 };
let teams: string[];
let tokens: string[];
let users: number[];

beforeEach(async () => {
  const players = await db('users').insert(Array.from({ length: 5 }, (_, i) => ({
    username: 'season' + i, email: 'season' + i + '@example.com',
    password_hash: 'unused', skill_level: 'beginner',
  }))).returning('*');
  users = players.map(p => p.id);
  tokens = players.map(p => generateAccessToken(p));
  teams = [];
  for (const i of [0, 1, 2, 3, 4]) {
    const response = await post(i, 'teams', { name: 'Side ' + i, sport_name: 'pickleball' }, 201);
    teams.push(response.body.data.team.id);
  }
});

afterEach(async () => {
  await db.raw('TRUNCATE users, teams, leagues CASCADE');
});

function post(i: number, path: string, body = {}, status = 200) {
  return request(app).post('/api/' + path).auth(tokens[i], { type: 'bearer' }).send(body).expect(status);
}

function get(i: number, path: string, status = 200) {
  return request(app).get('/api/' + path).auth(tokens[i], { type: 'bearer' }).expect(status);
}

function send(a: number, b: number, time = hours(24), status = 201) {
  return post(a, 'challenges', {
    challenger_team_id: teams[a], challenged_team_id: teams[b], proposed_at: time,
  }, status);
}

async function accept(a: number, b: number, time = hours(24)) {
  const { id } = (await send(a, b, time)).body.data;
  await post(b, 'challenges/' + id + '/accept');
  return id;
}

async function play(id: string, a: number, b: number, ago: number) {
  await db('challenges').where({ id }).update({ proposed_at: hours(-ago) });
  await post(a, 'challenges/' + id + '/result', score);
  await post(b, 'challenges/' + id + '/result/confirm');
}

async function league(count: number, start = hours(48)) {
  const response = await post(4, 'leagues', {
    name: 'Season', sport_name: 'pickleball', starts_at: start,
  }, 201);
  const path = 'leagues/' + response.body.data.id;
  for (let i = 0; i < count; i++) await post(i, path + '/teams', { team_id: teams[i] }, 201);
  return path;
}

it('protects challenges and paginates the filtered team history', async () => {
  await request(app).get('/api/challenges').expect(401);
  await send(0, 0, hours(24), 400);
  await send(0, 1, hours(-1), 400);
  const id = (await send(0, 1)).body.data.id;
  await send(1, 0, hours(48), 409);
  const path = 'challenges/' + id;
  await get(2, path, 404);
  await get(2, 'challenges?team_id=' + teams[0], 404);
  await post(0, path + '/accept', {}, 403);
  await post(1, path + '/decline');
  const latest = (await send(1, 0)).body.data.id;
  const list = 'challenges?team_id=' + teams[0] + '&limit=1';
  const page = await get(0, list);
  expect(page.body.pagination).toMatchObject({ total: 2, hasMore: true });
  expect(page.body.data[0].id).toBe(latest);
  expect((await get(0, list + '&status=declined')).body.data[0].id).toBe(id);
  await post(1, 'challenges/' + latest + '/cancel');
  await db('teams').where({ id: teams[0] }).update({ is_public: false });
  await send(1, 0, hours(24), 404);
  await get(1, 'teams/' + teams[0] + '/record', 404);
  await get(0, 'teams/' + teams[0] + '/record');
});

it('serializes simultaneous bookings across both sides', async () => {
  const time = hours(24);
  const ids = await Promise.all([send(0, 1, time), send(2, 0, time)]);
  const responses = await Promise.all(ids.map((r, i) =>
    request(app).post('/api/challenges/' + r.body.data.id + '/accept')
      .auth(tokens[1 - i], { type: 'bearer' })));
  expect(responses.map(r => r.status).sort()).toEqual([200, 409]);
  await accept(0, 3, new Date(Date.parse(time) + 7200000).toISOString());
});

it('replays later ratings after late confirmation and void, including indirect opponents', async () => {
  const first = await accept(0, 1);
  const path = 'challenges/' + first;
  await post(0, path + '/result', score, 409);
  await play(await accept(0, 2, hours(32)), 0, 2, 3);
  await db('challenges').where({ id: first }).update({ proposed_at: hours(-9) });
  for (const challenger_score of [6, 2.5, -1, 100]) {
    await post(1, path + '/result', { ...score, challenger_score }, 400);
  }
  await post(1, path + '/result', score);
  await post(1, path + '/result/confirm', {}, 403);
  await post(0, path + '/result/dispute');
  await post(1, path + '/cancel', {}, 409);
  await play(first, 0, 1, 9);
  const record = async () => (await get(4, 'teams/' + teams[2] + '/record')).body.data;
  expect(await record()).toEqual({ played: 1, won: 0, lost: 1, rating: 985 });
  await post(1, path + '/void-request');
  await post(0, path + '/void-request', {}, 409);
  await post(1, path + '/void-approve', {}, 403);
  await post(0, path + '/void-approve');
  await post(0, path + '/void-request', {}, 409);
  expect((await record()).rating).toBe(984);
});

it.each([3, 4])('schedules each pair once for %i teams and supports agreed moves', async count => {
  const path = await league(count);
  await post(1, path + '/start', {}, 403);
  await post(4, path + '/start');
  const games = (await get(4, path + '/fixtures')).body.data;
  const pairs = new Set();
  const slots = new Set();
  for (const game of games) {
    const sides = [game.challenger_team_id, game.challenged_team_id];
    pairs.add(sides.sort().join());
    for (const side of sides) slots.add(side + game.proposed_at);
  }
  expect(pairs.size).toBe(count * (count - 1) / 2);
  expect(slots.size).toBe(games.length * 2);
  const game = games[0];
  const a = teams.indexOf(game.challenger_team_id);
  const b = teams.indexOf(game.challenged_team_id);
  const fixture = 'challenges/' + game.id;
  await post(a, fixture + '/cancel', {}, 409);
  await send(a, b);
  const proposed_at = hours(90);
  await post(a, fixture + '/reschedule', { proposed_at });
  await post(a, fixture + '/reschedule/accept', {}, 403);
  await post(b, fixture + '/reschedule/accept');
  expect((await get(a, fixture)).body.data.proposed_at).toBe(proposed_at);
  await play(game.id, a, b, 4);
  expect((await get(4, path + '/standings')).body.data[0]).toMatchObject({
    team_id: teams[a], points: 2, point_difference: 5,
  });
  await post(b, path + '/withdraw', { team_id: teams[b] });
  const table = (await get(4, path + '/standings')).body.data;
  expect(table).toHaveLength(count - 1);
  expect(table.every((row: { played: number }) => row.played === 0)).toBe(true);
  expect((await get(4, 'teams/' + teams[a] + '/record')).body.data.won).toBe(1);
});

it('rolls back an entire conflicting schedule', async () => {
  const path = await league(4);
  const id = await accept(0, 4, hours(48));
  await post(4, path + '/start', {}, 409);
  expect((await get(4, path + '/fixtures')).body.data).toEqual([]);
  await post(4, 'challenges/' + id + '/cancel');
  await post(4, path + '/start');
});

it('transfers ownership, retires empty teams and preserves opponents’ records', async () => {
  const path = await league(3);
  await db('team_members').insert([
    { team_id: teams[0], user_id: users[3], joined_at: hours(-1) },
    { team_id: teams[0], user_id: users[2], joined_at: hours(-9) },
  ]);
  await play(await accept(1, 0), 1, 0, 5);
  const pending = (await send(0, 1)).body.data.id;
  for (const i of [0, 4, 1]) {
    await request(app).delete('/api/users/' + users[i]).auth(tokens[i], { type: 'bearer' }).expect(204);
  }
  expect((await get(2, path)).body.data.organiser_id).toBe(users[2]);
  expect((await get(2, 'challenges/' + pending)).body.data.status).toBe('cancelled');
  expect((await get(2, 'teams/' + teams[0] + '/record')).body.data.rating).toBe(984);
  await send(2, 1, hours(24), 404);
});

it('keeps a submitted fixture from moving and cancels it on withdrawal', async () => {
  const path = await league(3);
  await post(4, path + '/start');
  const [game] = (await get(4, path + '/fixtures')).body.data;
  const a = teams.indexOf(game.challenger_team_id);
  const b = teams.indexOf(game.challenged_team_id);
  const match = 'challenges/' + game.id;
  await db('challenges').where({ id: game.id }).update({ proposed_at: hours(-3) });
  await post(a, match + '/reschedule', { proposed_at: hours(36) });
  await accept(b, 4, hours(36));
  await post(b, match + '/reschedule/accept', {}, 409);
  await post(a, match + '/result', score);
  await post(b, match + '/reschedule', { proposed_at: hours(72) }, 409);
  await post(b, path + '/withdraw', { team_id: teams[b] });
  await post(b, match + '/result/confirm', {}, 409);
  expect((await get(a, match)).body.data.status).toBe('cancelled');
});

it('enforces registration rules and cancels an empty league on organiser deletion', async () => {
  const path = await league(0);
  await post(4, path + '/start', {}, 409);
  await post(2, path + '/teams', { team_id: teams[1] }, 403);
  await post(0, path + '/teams', { team_id: teams[0] }, 201);
  await post(0, path + '/teams', { team_id: teams[0] }, 409);
  await post(0, path + '/withdraw', { team_id: teams[0] });
  await request(app).delete('/api/users/' + users[4]).auth(tokens[4], { type: 'bearer' }).expect(204);
  expect((await get(2, path)).body.data.status).toBe('cancelled');
  await post(1, path + '/teams', { team_id: teams[1] }, 409);
});

it('requires the opposing team even when a new captain takes over a submission', async () => {
  const id = await accept(0, 1);
  await db('team_members').insert({ team_id: teams[0], user_id: users[2] });
  await db('challenges').where({ id }).update({ proposed_at: hours(-1) });
  const path = 'challenges/' + id;
  await post(0, path + '/result', score);
  await request(app).delete('/api/users/' + users[0]).auth(tokens[0], { type: 'bearer' }).expect(204);
  await post(2, path + '/result/confirm', {}, 403);
  await post(1, path + '/result/confirm');
  await post(2, path + '/void-request');
  await post(1, path + '/void-approve');
});

it('prevents a single user from approving their own score after changing sides', async () => {
  const id = await accept(0, 1);
  const path = 'challenges/' + id;
  await db('challenges').where({ id }).update({ proposed_at: hours(-1) });
  await post(0, path + '/result', score);
  await db('team_members').insert({ team_id: teams[1], user_id: users[0] });
  await request(app).delete('/api/users/' + users[1]).auth(tokens[1], { type: 'bearer' }).expect(204);
  await post(0, path + '/result/confirm', {}, 403);
});

it('checks for shared captains at start after ownership changes', async () => {
  const path = await league(4);
  await db('team_members').insert({ team_id: teams[1], user_id: users[0] });
  await request(app).delete('/api/users/' + users[1]).auth(tokens[1], { type: 'bearer' }).expect(204);
  await post(4, path + '/start', {}, 409);
  expect((await get(4, path + '/fixtures')).body.data).toEqual([]);
  await post(0, path + '/withdraw', { team_id: teams[1] });
  await post(4, path + '/start');
});
