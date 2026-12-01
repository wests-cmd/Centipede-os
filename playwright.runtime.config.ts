import { defineConfig } from '@playwright/test';
const origin='http://127.0.0.1:32190';
export default defineConfig({
  testDir:'tests/runtime-ui',
  testMatch:'**/*.playwright.ts',
  timeout:30000,
  use:{baseURL:origin, browserName:'chromium'},
  webServer:[
    {command:'python3 tests/fixtures/kingdom-contract-fixture.py',url:'http://127.0.0.1:32191/status',env:{PORT:'32191'},reuseExistingServer:false},
    {command:'node bundle/bin/server.mjs',url:origin+'/api/v1/health',env:{
      HOST:'127.0.0.1',PORT:'32190',CENTIPEDE_WEB_ROOT:process.cwd()+'/bundle/web',
      KINGDOM_API_URL:'http://127.0.0.1:32191',
      KINGDOM_API_TOKEN:'fixture-only-owner-code-not-a-real-secret-123456'
    },reuseExistingServer:false}
  ]
});
