// One visit per document load and pupil. Re-rendering after saving/deleting is not a visit.
export function createVisitReporter(post, newId = () => crypto.randomUUID()) {
  const visits = new Map();
  return async (token) => {
    if (!visits.has(token)) visits.set(token, { id: newId(), done: false, pending: null });
    const visit = visits.get(token);
    if (visit.done) return;
    if (visit.pending) return visit.pending;
    visit.pending = (async () => {
      try {
        await post(token, visit.id);
        visit.done = true;
      } finally { visit.pending = null; }
    })();
    return visit.pending;
  };
}
