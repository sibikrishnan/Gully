import request from 'supertest';
import app from '../../src/app';
import db from '../../src/shared/database/connection';
import { generateAccessToken } from '../../src/shared/utils/jwt.utils';

describe('POST /api/teams', () => {
  const payload = { name: 'Court Kings', sport_name: 'pickleball' };
  let userId: number;
  let token: string;
  let expiredToken: string;

  beforeAll(async () => {
    const [user] = await db('users').insert({
      username: 'team_creator',
      email: 'team_creator@example.com',
      password_hash: 'unused',
      skill_level: 'beginner',
    }).returning('*');
    userId = user.id;
    token = generateAccessToken(user);
    const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.UTC(2000, 0, 1));
    try {
      expiredToken = generateAccessToken(user);
    } finally {
      clock.mockRestore();
    }
  });

  afterEach(async () => {
    await db('teams').where({ captain_id: userId }).delete();
  });

  afterAll(async () => {
    await db('users').where({ id: userId }).delete();
  });

  function createTeam(body: object) {
    return request(app).post('/api/teams').auth(token, { type: 'bearer' }).send(body);
  }

  it('creates a public team with the authenticated user as its sole captain', async () => {
    const response = await createTeam({ ...payload, captain_id: -1 }).expect(201);
    const { team, captain } = response.body.data;
    expect(team).toMatchObject({ ...payload, captain_id: userId, is_public: true });
    expect(captain).toMatchObject({ team_id: team.id, user_id: userId, role: 'captain' });
    expect(await db('teams').where({ id: team.id }).first()).toMatchObject({
      ...payload, captain_id: userId, is_public: true,
    });
    expect(await db('team_members').where({ team_id: team.id })).toEqual([
      expect.objectContaining({ id: captain.id, user_id: userId, role: 'captain' }),
    ]);
  });

  it('persists optional fields and explicit private visibility', async () => {
    const body = {
      ...payload,
      description: 'Weekend games',
      logo_url: 'https://example.com/logo.png',
      location_city: 'Austin',
      is_public: false,
    };
    const response = await createTeam(body).expect(201);
    expect(response.body.data.team).toMatchObject(body);
    expect(await db('teams').where({ id: response.body.data.team.id }).first()).toMatchObject(body);
  });

  it('rejects a concurrent duplicate but allows the same name in another sport', async () => {
    const results = await Promise.all([createTeam(payload), createTeam(payload)]);
    expect(results.map(result => result.status).sort()).toEqual([201, 409]);
    expect(await db('team_members').where({ user_id: userId })).toHaveLength(1);
    await createTeam({ ...payload, sport_name: 'paddle' }).expect(201);
  });

  it.each([
    { name: undefined },
    { name: '  ' },
    { name: 'x'.repeat(101) },
    { sport_name: undefined },
    { sport_name: 'unknown' },
    { description: 'x'.repeat(501) },
    { logo_url: 'invalid' },
    { location_city: 10 },
    { is_public: 'false' },
  ])('rejects invalid fields %j', async (fields) => {
    await createTeam({ ...payload, ...fields }).expect(400);
    expect(await db('teams').where({ captain_id: userId })).toHaveLength(0);
  });

  it('rejects missing, invalid and expired tokens', async () => {
    await request(app).post('/api/teams').send(payload).expect(401);
    for (const bearer of ['invalid', expiredToken]) {
      await request(app).post('/api/teams').auth(bearer, { type: 'bearer' }).send(payload).expect(401);
    }
    expect(await db('teams').where({ captain_id: userId })).toHaveLength(0);
  });

  it('rolls back the team when PostgreSQL rejects the membership insert', async () => {
    await db.raw("ALTER TABLE team_members ADD CONSTRAINT reject_captain CHECK (role <> 'captain') NOT VALID");
    try {
      await createTeam(payload).expect(500);
      expect(await db('teams').where(payload)).toHaveLength(0);
      expect(await db('team_members').where({ user_id: userId })).toHaveLength(0);
    } finally {
      await db.raw('ALTER TABLE team_members DROP CONSTRAINT reject_captain');
    }
  });
});
