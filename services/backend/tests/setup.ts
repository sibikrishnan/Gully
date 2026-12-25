// Global test setup and teardown
// This file runs before all tests

import db from '../src/shared/database/connection';

// Set test environment
process.env.NODE_ENV = 'test';

// Increase timeout for all tests (can be overridden per test)
jest.setTimeout(10000);

// Global test lifecycle hooks
beforeAll(async () => {
  // tests/global-setup.ts has already created and migrated this run's database
});

afterAll(async () => {
  // Close database connection after all tests
  await db.destroy();
});

// Reset mocks between tests
afterEach(() => {
  jest.clearAllMocks();
});
