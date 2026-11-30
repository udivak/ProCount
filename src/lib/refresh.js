// A background read may apply only if no local write started or finished since it began.
export function createRefreshGuard() {
  let revision = 0, pending = 0, latestRead = 0;
  let idle = Promise.resolve(), finishWrites;
  return {
    capture() {
      const current = ++revision;
      return () => pending === 0 && current === revision;
    },
    async mutate(operation) {
      revision++;
      if (pending++ === 0) idle = new Promise(resolve => { finishWrites = resolve; });
      try { return await operation(); }
      finally {
        revision++;
        if (--pending === 0) finishWrites();
      }
    },
    cancelRead() {
      latestRead++;
    },
    async readLatest(operation, apply) {
      const request = ++latestRead;
      while (request === latestRead) {
        await idle;
        if (request !== latestRead) return;
        if (pending) continue;
        const expectedRevision = revision;
        let result;
        try { result = { data: await operation() }; }
        catch (error) { result = { error }; }
        if (request === latestRead && revision === expectedRevision) {
          apply(result);
          return;
        }
      }
    },
  };
}
