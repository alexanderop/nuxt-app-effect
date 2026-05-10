import type { KnipConfig } from 'knip'

const config: KnipConfig = {
  entry: ['app/**/*.{ts,vue}', '.lighthouserc.cjs', 'lighthouse-setup.cjs'],
  project: ['**/*.{ts,vue,cjs,mjs}', '!repos/**', '!test/fixtures/**', '!test/e2e/helpers/**'],
  ignore: ['repos/**'],
  ignoreDependencies: [
    /** Oxlint plugins configured via Vite+ but not auto-detected by Knip */
    '@e18e/eslint-plugin',
    'eslint-plugin-regexp',
  ],
}

export default config
