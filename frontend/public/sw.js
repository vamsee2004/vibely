// Network only: nothing is cached, so users never see stale or private data.
self.addEventListener('fetch', () => {});
