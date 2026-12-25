/**
 * Each test run gets its own migrated database and drops it afterwards, so two runs
 * (two people, two worktrees) never see each other's rows.
 */
import knex from 'knex';
import knexConfig from '../knexfile';

const config = knexConfig.test;

export const connectTo = (database: string) =>
  knex({ ...config, connection: { ...(config.connection as object), database } });

export default async function globalSetup(): Promise<void> {
  const name = `${process.env.DB_NAME_TEST || 'gully_test'}_${process.pid}_${Date.now().toString(36)}`;

  const server = connectTo('postgres');
  await server.raw('CREATE DATABASE ??', [name]);
  await server.destroy();

  const db = connectTo(name);
  await db.migrate.latest();
  await db.destroy();

  process.env.DB_NAME_TEST = name; // inherited by the test files, which read it through knexfile
  process.env.TEST_RUN_DATABASE = name;
}
