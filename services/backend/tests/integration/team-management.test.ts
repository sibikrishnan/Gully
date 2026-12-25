import request from 'supertest';
import app from '../../src/app';
import db from '../../src/shared/database/connection';
import { generateAccessToken } from '../../src/shared/utils/jwt.utils';

describe('Team management', () => {
  const teams = '/api/teams';
  const invitations = '/api/invitations';
  const payload = { name: 'Weekend Players', sport_name: 'paddle', location_city: 'Denver' };
  const ids: number[] = [];
  const tokens: string[] = [];
  const created: string[] = [];

  beforeEach(async () => {
    for (const username of ['manager', 'first_player', 'second_player', 'spectator']) {
      const [user] = await db('users').insert({
        username, email: username + '@example.com', password_hash: 'unused',
        skill_level: 'expert', phone_number: '12345', location_lat: 38, location_lng: 42,
        location_name: 'My house',
      }).returning('*');
      ids.push(user.id);
      tokens.push(generateAccessToken(user));
    }
  });

  afterEach(async () => {
    await db('teams').whereIn('id', created).del();
    await db('users').whereIn('id', ids).del();
    ids.length = tokens.length = created.length = 0;
  });

  function api(index: number, method: 'get' | 'post' | 'patch' | 'delete', path: string) {
    return request(app)[method](path).auth(tokens[index], { type: 'bearer' });
  }

  async function create(fields = {}, owner = 0) {
    const response = await api(owner, 'post', teams).send({ ...payload, ...fields }).expect(201);
    const team = response.body.data.team;
    created.push(team.id);
    return teams + '/' + team.id;
  }

  async function invite(path: string, player: number, captain = 0) {
    const result = await api(captain, 'post', path + '/invitations')
      .send({ user_id: ids[player] }).expect(201);
    return invitations + '/' + result.body.data.id;
  }

  async function join(path: string, player: number, captain = 0) {
    const invitation = await invite(path, player, captain);
    await api(player, 'post', invitation + '/accept').expect(200);
  }

  it('limits private roster access to members and pending invitees and exposes only public fields', async () => {
    const path = await create({ is_public: false });
    await api(1, 'get', path).expect(404);
    const invitation = await invite(path, 1);
    await api(0, 'post', path + '/invitations').send({ user_id: ids[1] }).expect(409);
    const pending = await api(1, 'get', invitations).expect(200);
    expect(pending.body.data).toEqual([expect.objectContaining({ team_id: created[0] })]);
    expect((await api(2, 'get', invitations)).body.data).toEqual([]);
    const result = await api(1, 'get', path).expect(200);
    expect(result.body.data.team.max_members).toBe(12);
    expect(result.body.data.members[0]).toMatchObject({ username: 'manager', role: 'captain' });
    expect(result.text).not.toMatch(/email|phone|location_lat|location_lng|location_name|password|My house/);
    await api(2, 'post', invitation + '/accept').expect(403);
    await api(2, 'post', invitation + '/decline').expect(403);
    await api(1, 'post', invitation + '/decline').expect(200);
    await api(1, 'get', path).expect(404);
    await api(1, 'post', invitation + '/accept').expect(409);
    await join(path, 1);
    await api(1, 'get', path).expect(200);
    await api(0, 'post', path + '/invitations').send({ user_id: ids[1] }).expect(409);
    await api(1, 'patch', path).send({ name: 'Forbidden' }).expect(403);
    await api(0, 'delete', path + '/members/' + ids[1]).expect(204);
    await api(1, 'patch', path).send({ name: 'Hidden' }).expect(404);
    await api(1, 'delete', path + '/members/' + ids[0]).expect(404);
  });

  it('filters public teams and paginates with numeric counts', async () => {
    const path = await create();
    await join(path, 1);
    await create({ name: 'Different city', location_city: 'Miami' });
    await create({ sport_name: 'pickleball' });
    await create({ name: 'Hidden', is_public: false });
    const query = { location_city: 'Denver', sport_name: 'paddle', limit: 1 };
    const result = await api(2, 'get', teams).query(query).expect(200);
    expect(result.body.data).toEqual([expect.objectContaining({ id: created[0], member_count: 2 })]);
    expect(result.body.pagination).toMatchObject({ total: 1, limit: 1, offset: 0 });
    await create({ name: 'Another team' });
    const page = await api(2, 'get', teams).query(query).expect('X-Total-Count', '2');
    expect(page.body.pagination.hasMore).toBe(true);
    expect(page.headers.link).toContain('sport_name=paddle');
    expect(page.headers.link).toContain('offset=1');
    const next = await api(2, 'get', teams).query({ ...query, offset: 1 });
    expect(next.body.data[0].id).not.toBe(page.body.data[0].id);
  });

  it('serializes competing accepts for one slot and permits retry after a departure', async () => {
    const path = await create({ max_members: 2 });
    const first = await invite(path, 1);
    const second = await invite(path, 2);
    const responses = await Promise.all([
      api(1, 'post', first + '/accept'), api(2, 'post', second + '/accept'),
    ]);
    expect(responses.map(r => r.status).sort()).toEqual([200, 409]);
    expect((await api(0, 'get', path)).body.data.members).toHaveLength(2);
    const winner = responses[0].status === 200 ? 1 : 2;
    await api(winner, 'delete', path + '/members/' + ids[winner]).expect(204);
    await api(3 - winner, 'post', (winner === 1 ? second : first) + '/accept').expect(200);
  });

  it('enforces captain permissions and keeps both captain records in sync', async () => {
    const path = await create();
    await join(path, 1);
    await join(path, 2);
    await api(1, 'patch', path).send({ name: 'New' }).expect(403);
    await api(1, 'delete', path).expect(403);
    await api(1, 'post', path + '/invitations').send({ user_id: ids[3] }).expect(403);
    await api(1, 'post', path + '/captain').send({ user_id: ids[2] }).expect(403);
    await api(1, 'delete', path + '/members/' + ids[2]).expect(403);
    await api(0, 'delete', path + '/members/' + ids[0]).expect(409);
    await api(0, 'patch', path).send({ max_members: 2 }).expect(409);
    await api(0, 'post', path + '/captain').send({ user_id: ids[1] }).expect(200);
    const { team, members } = (await api(0, 'get', path)).body.data;
    expect(team.captain_id).toBe(ids[1]);
    expect(members.filter((m: { role: string }) => m.role === 'captain'))
      .toEqual([expect.objectContaining({ user_id: ids[1] })]);
    await api(0, 'delete', path + '/members/' + ids[0]).expect(204);
    await api(1, 'delete', path + '/members/' + ids[2]).expect(204);
  });

  it('validates authenticated requests, updates team fields and frees deleted names', async () => {
    await request(app).get(teams).expect(401);
    await request(app).get(invitations).auth('bad', { type: 'bearer' }).expect(401);
    await api(0, 'get', teams + '/bad').expect(400);
    await api(0, 'get', teams).query({ limit: '1x' }).expect(400);
    await api(0, 'post', teams).send({ ...payload, max_members: 31 }).expect(400);
    const path = await create();
    for (const body of [{}, { sport_name: 'pickleball' }, { max_members: 1 }, { max_members: 2.5 }]) {
      await api(0, 'patch', path).send(body).expect(400);
    }
    const changes = { name: 'New', description: 'Games', logo_url: 'https://example.com/logo',
      location_city: 'Seattle', is_public: false, max_members: 30 };
    await api(0, 'patch', path).send(changes).expect(200);
    expect((await api(0, 'get', path)).body.data.team).toMatchObject(changes);
    const invitation = await invite(path, 1);
    await api(0, 'delete', path).expect(204);
    await api(0, 'get', path).expect(404);
    await api(1, 'post', invitation + '/accept').expect(404);
    expect((await api(1, 'get', invitations)).body.data).toEqual([]);
    expect((await db('teams').where({ id: created[0] }).first()).deleted_at).toBeTruthy();
    await create(changes);
  });

  it('rolls back invalid transfers and duplicate names', async () => {
    const path = await create();
    await create({ name: 'Taken' });
    await api(0, 'patch', path).send({ name: 'Taken' }).expect(409);
    await api(0, 'post', path + '/captain').send({ user_id: ids[2] }).expect(404);
    await api(0, 'post', path + '/invitations').send({ user_id: -1 }).expect(400);
    await api(0, 'post', path + '/invitations').send({ user_id: 2147483647 }).expect(404);
    const { team, members } = (await api(0, 'get', path)).body.data;
    expect(team.name).toBe(payload.name);
    expect(members[0]).toMatchObject({ user_id: ids[0], role: 'captain' });
  });

  it('restricts captain transfers and succession to active members', async () => {
    const path = await create();
    await join(path, 1);
    await join(path, 2);
    await db('users').where({ id: ids[1] }).update({ status: 'inactive' });
    await api(0, 'post', path + '/captain').send({ user_id: ids[1] }).expect(404);
    await api(0, 'delete', '/api/users/' + ids[0]).expect(204);
    expect((await api(2, 'get', path)).body.data.team.captain_id).toBe(ids[2]);
  });

  it('deletes an account with captaincies, membership and a pending invitation', async () => {
    const path = await create();
    await join(path, 2);
    await join(path, 1);
    const solo = await create({ name: 'Solo' });
    const other = await create({ name: 'Other' }, 3);
    await join(other, 0, 3);
    await invite(await create({ name: 'Pending' }, 3), 0, 3);
    await api(0, 'delete', '/api/users/' + ids[0]).expect(204);
    await api(3, 'get', solo).expect(404);
    const { team, members } = (await api(3, 'get', path)).body.data;
    expect(team.captain_id).toBe(ids[2]);
    expect(members).toContainEqual(expect.objectContaining({ user_id: ids[2], role: 'captain' }));
    expect(await db('team_members').where({ user_id: ids[0] })).toHaveLength(0);
    expect(await db('team_invitations').where({ user_id: ids[0], status: 'pending' })).toHaveLength(0);
  });
});
