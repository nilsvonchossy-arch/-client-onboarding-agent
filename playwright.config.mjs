import { defineConfig, devices } from '@playwright/test';
export default defineConfig({
  testDir:'./tests/browser',
  timeout:45000,
  workers:1,
  fullyParallel:false,
  use:{baseURL:'http://127.0.0.1:3100',trace:'retain-on-failure',screenshot:'only-on-failure'},
  projects:[
    {name:'desktop',use:{...devices['Desktop Chrome'],viewport:{width:1440,height:1000}}},
    {name:'ipad',use:{...devices['iPad Pro 11'],defaultBrowserType:'chromium'}},
  ],
  webServer:{
    command:'node server.mjs',
    url:'http://127.0.0.1:3100/api/health',
    reuseExistingServer:false,
    env:{ADMIN_PASSWORD:'browser-ci-password-123',PORT:'3100',HOST:'127.0.0.1',DATA_DIR:'./data/browser-tests',PUBLIC_URL:'http://127.0.0.1:3100',COOKIE_SECURE:'false',OPENAI_API_KEY:'',RESEND_API_KEY:''}
  }
});
