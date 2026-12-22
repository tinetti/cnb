declare namespace Cloudflare {
  interface Env {
    DB: D1Database;
    SHOTS: R2Bucket;
    GROUP_CODE: string;
    ADMIN_CODE: string;
    TEST_MIGRATIONS: import("@cloudflare/vitest-pool-workers").D1Migration[];
  }
}
