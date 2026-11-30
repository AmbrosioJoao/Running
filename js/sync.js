(function () {
  const Run = window.Run = window.Run || {};
  const store = Run.store;
  const REMOTE_URL = "data/state.json";
  const TIMEOUT_MS = 6000;

  function hasLocalData() {
    const state = store.snapshot();
    return state.workouts.length > 0 || state.officialRaces.length > 0 || state.weights.length > 0;
  }

  function valid(raw) {
    const source = raw && raw.data ? raw.data : raw;
    return Boolean(source && Array.isArray(source.shoes) && Array.isArray(source.workouts) && Array.isArray(source.officialRaces));
  }

  function byId(remote, local) {
    const seen = Object.create(null);
    (remote || []).forEach(function (item) { if (item && item.id) seen[item.id] = true; });
    return (remote || []).concat((local || []).filter(function (item) {
      return item && item.id && !seen[item.id];
    }));
  }

  function byDate(remote, local) {
    const seen = Object.create(null);
    (remote || []).forEach(function (item) { if (item && item.date) seen[item.date] = true; });
    return (remote || []).concat((local || []).filter(function (item) {
      return item && item.date && !seen[item.date];
    }));
  }

  function mergeStates(remoteRaw, localState) {
    const remote = store.normalizeState(remoteRaw && remoteRaw.data ? remoteRaw.data : remoteRaw);
    const local = store.normalizeState(localState);
    return store.normalizeState({
      shoes: byId(remote.shoes, local.shoes),
      workouts: byId(remote.workouts, local.workouts),
      officialRaces: byId(remote.officialRaces, local.officialRaces),
      weights: byDate(remote.weights, local.weights)
    });
  }

  function apply(raw) {
    if (!valid(raw)) return { ok: false, reason: "estrutura inválida" };
    const source = raw && raw.data ? raw.data : raw;
    const remoteAt = Date.parse(raw && raw.exportedAt) || 0;
    const localAt = store.lastChange();

    if (hasLocalData() && (remoteAt === 0 || remoteAt < localAt)) {
      store.replaceState(mergeStates(raw, store.snapshot()));
      return { ok: true, merged: true };
    }

    store.replaceState(source);
    store.setLastChange(remoteAt);
    return { ok: true, merged: false };
  }

  function applyPublished() {
    return apply(window.RUN_PUBLISHED);
  }

  async function pull() {
    if (typeof fetch !== "function") return { ok: false, reason: "fetch indisponível" };
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    const timer = controller ? window.setTimeout(function () { controller.abort(); }, TIMEOUT_MS) : null;
    let response;
    try {
      response = await fetch(REMOTE_URL + "?t=" + Date.now(), {
        cache: "no-store",
        signal: controller ? controller.signal : undefined
      });
    } catch (error) {
      return { ok: false, reason: "sem conexão" };
    } finally {
      if (timer) window.clearTimeout(timer);
    }
    if (!response.ok) return { ok: false, reason: "sem dados publicados" };
    let payload;
    try {
      payload = await response.json();
    } catch (error) {
      return { ok: false, reason: "json inválido" };
    }
    return apply(payload);
  }

  Run.sync = { apply: apply, applyPublished: applyPublished, pull: pull, mergeStates: mergeStates };
})();
