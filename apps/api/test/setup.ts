process.env.NODE_ENV = "test";
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgresql://codesync:codesync@localhost:5433/codesync_test";
process.env.WEB_ORIGIN = "http://localhost:3100";
