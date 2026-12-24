import { access, constants } from 'node:fs/promises'
import { createRequire } from 'node:module'

export default async function prepareDesktop() {
  // On a clean runner Electron downloads its binary on first require. Keep
  // setup outside the first journey's timeout and skip it for extracted apps.
  const executable = process.env.TALISMAN_TEST_EXECUTABLE || createRequire(import.meta.url)('electron')
  await access(executable, constants.X_OK)
}
