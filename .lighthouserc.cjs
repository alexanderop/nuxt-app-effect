const fs = require('node:fs')

function findChrome() {
  const paths = [
    // Linux
    '/usr/bin/google-chrome-stable',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium-browser',
    // macOS
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    // Windows
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  ]

  for (const p of paths) {
    if (fs.existsSync(p)) return p
  }

  return undefined
}

module.exports = {
  ci: {
    collect: {
      startServerCommand: 'pnpm preview',
      startServerReadyPattern: 'Listening',
      url: ['http://localhost:3000/'],
      numberOfRuns: 1,
      chromePath: findChrome(),
      puppeteerScript: './lighthouse-setup.cjs',
      settings: {
        onlyCategories: process.env.LH_PERF ? ['performance'] : ['accessibility'],
        skipAudits: ['valid-source-maps'],
      },
    },
    assert: {
      assertions: process.env.LH_PERF
        ? {
            'cumulative-layout-shift': ['error', { maxNumericValue: 0 }],
          }
        : {
            'categories:accessibility': ['error', { minScore: 1 }],
          },
    },
    upload: {
      target: 'temporary-public-storage',
    },
  },
}
