/**
 * Lighthouse CI puppeteer setup.
 *
 * Sets the color mode (light/dark) via localStorage before each audit when
 * LIGHTHOUSE_COLOR_MODE is set. Extend this file to seed auth state, mock
 * API responses, or warm up routes. Default is a no-op for projects that
 * don't differentiate light/dark audits.
 */
module.exports = async function setup(browser, { url }) {
  const colorMode = process.env.LIGHTHOUSE_COLOR_MODE
  if (!colorMode) return

  const page = await browser.newPage()
  await page.evaluateOnNewDocument(mode => {
    try {
      localStorage.setItem('nuxt-color-mode', mode)
    } catch {
      // Ignore storage errors in restricted contexts.
    }
  }, colorMode)
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120_000 })
  await page.close()
}
