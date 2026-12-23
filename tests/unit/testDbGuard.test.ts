import { describe, expect, it } from 'vitest';
import { assertSafeTestDatabaseUrl } from '../integration/testDb';

describe('TEST_DATABASE_URL safety guard', () => {
  it('refuses to run when TEST_DATABASE_URL is missing', () => {
    expect(() =>
      assertSafeTestDatabaseUrl({
        DATABASE_URL: 'postgresql://user:pass@host/prod?sslmode=require',
      }),
    ).toThrow(/TEST_DATABASE_URL is not set/);
  });

  it('refuses to run when TEST_DATABASE_URL matches DATABASE_URL verbatim or semantically', () => {
    expect(() =>
      assertSafeTestDatabaseUrl({
        DATABASE_URL: 'postgresql://user:pass@ep-demo.neon.tech/dental?sslmode=require',
        TEST_DATABASE_URL: 'postgresql://user:pass@ep-demo.neon.tech/dental?sslmode=require',
      }),
    ).toThrow(/matches DATABASE_URL/);

    expect(() =>
      assertSafeTestDatabaseUrl({
        DATABASE_URL: 'postgresql://user:pass@ep-demo.neon.tech/dental?a=1&sslmode=require',
        TEST_DATABASE_URL: 'postgres://user:pass@EP-DEMO.NEON.TECH:5432/dental/?sslmode=require&a=1',
      }),
    ).toThrow(/matches DATABASE_URL/);
  });

  it('allows distinct TEST_DATABASE_URL', () => {
    const testUrl = 'postgresql://user:pass@ep-test.neon.tech/dental_test?sslmode=require';
    expect(
      assertSafeTestDatabaseUrl({
        DATABASE_URL: 'postgresql://user:pass@ep-prod.neon.tech/dental_prod?sslmode=require',
        TEST_DATABASE_URL: testUrl,
      }),
    ).toBe(testUrl);
  });
});
