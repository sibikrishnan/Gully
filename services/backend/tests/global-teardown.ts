import { connectTo } from './global-setup';

export default async function globalTeardown(): Promise<void> {
  const name = process.env.TEST_RUN_DATABASE;
  if (!name) return;
  const server = connectTo('postgres');
  await server.raw('DROP DATABASE IF EXISTS ?? WITH (FORCE)', [name]);
  await server.destroy();
}
