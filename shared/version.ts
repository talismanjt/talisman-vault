/** Compares release-like version strings; a prerelease is older than its release. */
export function newerVersion(latest: string, installed: string) {
  const [remote, remotePrerelease] = latest.replace(/^v/, '').split('+')[0].split('-', 2)
  const [local, localPrerelease] = installed.replace(/^v/, '').split('+')[0].split('-', 2)
  const difference = remote.localeCompare(local, undefined, { numeric: true })
  return difference > 0 || difference === 0 && !remotePrerelease && Boolean(localPrerelease)
}
