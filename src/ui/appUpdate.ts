// Getting a new version onto the phone. The service worker caches the app so it
// works offline, and iOS is slow to notice a new one — so this compares the
// build you're running with the one on the server, and can force a clean reload.
// Your workouts live in IndexedDB, which none of this touches.

export type UpdateCheck = { kind: 'current' } | { kind: 'available'; build: string } | { kind: 'offline' }

/** Ask the server which build it's serving, bypassing every cache. */
export async function checkForUpdate(): Promise<UpdateCheck> {
  try {
    const res = await fetch(`./version.json?t=${Date.now()}`, { cache: 'no-store' })
    if (!res.ok) return { kind: 'offline' }
    const { build } = (await res.json()) as { build: string }
    return build === __BUILD_HASH__ ? { kind: 'current' } : { kind: 'available', build }
  } catch {
    return { kind: 'offline' }
  }
}

/** Drop the service worker and its cached files, then reload from the server. */
export async function reloadFresh(): Promise<void> {
  try {
    const registrations = (await navigator.serviceWorker?.getRegistrations()) ?? []
    await Promise.all(registrations.map((r) => r.unregister()))
    if ('caches' in window) await Promise.all((await caches.keys()).map((k) => caches.delete(k)))
  } finally {
    window.location.reload()
  }
}
