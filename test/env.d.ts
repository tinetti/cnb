declare namespace Cloudflare {
  interface Env {
    DB: D1Database;
    SHOTS: R2Bucket;
    ADMIN_TOKEN: string;
    TEST_MIGRATIONS: import("@cloudflare/vitest-pool-workers").D1Migration[];
  }
}
