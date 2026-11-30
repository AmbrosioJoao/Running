(function () {
  const Run = window.Run = window.Run || {};
  const utils = Run.utils;
  const STORAGE_KEY = "running.data.v1";
  const CHANGE_KEY = "running.changedAt";

  function emptyState() {
    return {
      shoes: [{ id: utils.uid(), name: "Tênis padrão", active: true, archived: false }],
      workouts: [],
      officialRaces: [],
      weights: []
    };
  }

  function normalizeShoe(shoe) {
    return {
      id: String(shoe && shoe.id ? shoe.id : utils.uid()),
      name: String(shoe && shoe.name ? shoe.name : "Tênis sem nome").slice(0, 80),
      active: Boolean(shoe && shoe.active),
      archived: Boolean(shoe && shoe.archived)
    };
  }

  function normalizeWorkout(workout) {
    const date = utils.parseISODate(workout && workout.date) ? String(workout.date) : utils.todayISO();
    const type = ["corrida", "tiros", "calistenia", "regenerativo"].indexOf(workout && workout.type) >= 0 ? workout.type : "corrida";
    const distance = utils.parseDistance(workout && workout.distanceKm);
    let total = Number(workout && workout.totalSeconds);
    let pace = Number(workout && workout.paceSeconds);
    total = Number.isFinite(total) && total > 0 ? Math.round(total) : null;
    pace = Number.isFinite(pace) && pace > 0 ? Math.round(pace) : null;
    if (distance && total && !pace) pace = utils.paceSecondsFromTotal(distance, total);
    if (distance && pace && !total) total = Math.round(distance * pace);
    return {
      id: String(workout && workout.id ? workout.id : utils.uid()),
      date: date,
      type: type,
      distanceKm: distance,
      totalSeconds: total,
      totalText: String(workout && workout.totalText ? workout.totalText : (total ? utils.formatDuration(total) : "")).slice(0, 20),
      paceSeconds: pace,
      paceText: String(workout && workout.paceText ? workout.paceText : (pace ? utils.formatPace(pace) : "")).slice(0, 20),
      shoeId: String(workout && workout.shoeId ? workout.shoeId : ""),
      raceId: String(workout && workout.raceId ? workout.raceId : "")
    };
  }

  function normalizeRace(race) {
    const distance = utils.parseDistance(race && race.distanceKm);
    let total = Number(race && race.totalSeconds);
    let pace = Number(race && race.paceSeconds);
    total = Number.isFinite(total) && total > 0 ? Math.round(total) : null;
    pace = Number.isFinite(pace) && pace > 0 ? Math.round(pace) : null;
    if (distance && total && !pace) pace = utils.paceSecondsFromTotal(distance, total);
    if (distance && pace && !total) total = Math.round(distance * pace);
    return {
      id: String(race && race.id ? race.id : utils.uid()),
      name: String(race && race.name ? race.name : "Prova sem nome").slice(0, 100),
      date: utils.parseISODate(race && race.date) ? String(race.date) : utils.todayISO(),
      distanceKm: distance,
      totalSeconds: total,
      totalText: String(race && race.totalText ? race.totalText : (total ? utils.formatDuration(total) : "")).slice(0, 20),
      paceSeconds: pace,
      paceText: String(race && race.paceText ? race.paceText : (pace ? utils.formatPace(pace) : "")).slice(0, 20),
      shoeId: String(race && race.shoeId ? race.shoeId : "")
    };
  }

  function normalizeWeight(entry) {
    const weight = utils.parseDistance(entry && entry.weightKg);
    return {
      id: String(entry && entry.id ? entry.id : utils.uid()),
      date: utils.parseISODate(entry && entry.date) ? String(entry.date) : utils.todayISO(),
      weightKg: weight ? Math.round(weight * 100) / 100 : null
    };
  }

  function raceWorkoutData(race) {
    return {
      id: utils.uid(),
      date: race.date,
      type: "corrida",
      distanceKm: race.distanceKm,
      totalSeconds: race.totalSeconds,
      totalText: race.totalText,
      paceSeconds: race.paceSeconds,
      paceText: race.paceText,
      shoeId: race.shoeId,
      raceId: race.id
    };
  }

  function normalizeState(raw) {
    const source = raw && typeof raw === "object" ? raw : {};
    const next = {
      shoes: Array.isArray(source.shoes) ? source.shoes.map(normalizeShoe) : [],
      workouts: Array.isArray(source.workouts) ? source.workouts.map(normalizeWorkout) : [],
      officialRaces: Array.isArray(source.officialRaces) ? source.officialRaces.map(normalizeRace) : [],
      weights: Array.isArray(source.weights) ? source.weights.map(normalizeWeight) : []
    };
    const weightsByDate = {};
    next.weights.forEach(function (entry) {
      if (entry.weightKg !== null) weightsByDate[entry.date] = entry;
    });
    next.weights = Object.keys(weightsByDate).sort().map(function (date) { return weightsByDate[date]; });
    next.officialRaces.forEach(function (race) {
      let index = next.workouts.findIndex(function (workout) { return workout.raceId === race.id; });
      if (index === -1) {
        index = next.workouts.findIndex(function (workout) {
          return !workout.raceId && workout.date === race.date && workout.type === "corrida" &&
            Math.abs((workout.distanceKm || 0) - (race.distanceKm || 0)) < 0.01 &&
            workout.paceSeconds === race.paceSeconds && workout.shoeId === race.shoeId;
        });
      }
      const data = raceWorkoutData(race);
      if (index >= 0) {
        data.id = next.workouts[index].id;
        next.workouts[index] = normalizeWorkout(data);
      } else {
        next.workouts.push(normalizeWorkout(data));
      }
    });
    if (next.shoes.length && !next.shoes.some(function (shoe) { return shoe.active && !shoe.archived; })) {
      const first = next.shoes.find(function (shoe) { return !shoe.archived; }) || next.shoes[0];
      first.active = true;
      first.archived = false;
    }
    return next;
  }

  let state = emptyState();

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      state = raw ? normalizeState(JSON.parse(raw)) : emptyState();
      save();
      if (raw && !localStorage.getItem(CHANGE_KEY) &&
          (state.workouts.length || state.officialRaces.length || state.weights.length)) {
        setLastChange(Date.now());
      }
    } catch (error) {
      state = emptyState();
    }
    return state;
  }

  function save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      return true;
    } catch (error) {
      if (Run.ui) Run.ui.toast("Não foi possível salvar no navegador.");
      return false;
    }
  }

  function lastChange() {
    try {
      const value = Number(localStorage.getItem(CHANGE_KEY));
      return Number.isFinite(value) ? value : 0;
    } catch (error) {
      return 0;
    }
  }

  function setLastChange(value) {
    try {
      localStorage.setItem(CHANGE_KEY, String(Number(value) || 0));
    } catch (error) {}
  }

  function commit() {
    setLastChange(Date.now());
    save();
    if (Run.ui) Run.ui.refreshAll();
  }

  function shoes() { return state.shoes; }
  function workouts() { return state.workouts; }
  function races() { return state.officialRaces; }
  function weights() { return state.weights; }

  function activeShoe() {
    return state.shoes.find(function (shoe) { return shoe.active && !shoe.archived; }) || null;
  }

  function findShoe(id) {
    return state.shoes.find(function (shoe) { return shoe.id === id; }) || null;
  }

  function addShoe(name) {
    const clean = String(name || "").trim();
    if (!clean) return null;
    const shoe = normalizeShoe({ name: clean, active: state.shoes.length === 0, archived: false });
    state.shoes.push(shoe);
    commit();
    return shoe;
  }

  function updateShoe(id, patch) {
    const shoe = findShoe(id);
    if (!shoe) return null;
    if (patch && typeof patch.name === "string" && patch.name.trim()) shoe.name = patch.name.trim().slice(0, 80);
    commit();
    return shoe;
  }

  function setActiveShoe(id) {
    const shoe = findShoe(id);
    if (!shoe || shoe.archived) return false;
    state.shoes.forEach(function (item) { item.active = item.id === id; });
    commit();
    return true;
  }

  function setArchivedShoe(id, archived) {
    const shoe = findShoe(id);
    if (!shoe) return false;
    shoe.archived = Boolean(archived);
    if (shoe.archived && shoe.active) {
      shoe.active = false;
      const replacement = state.shoes.find(function (item) { return !item.archived; });
      if (replacement) replacement.active = true;
    }
    if (!shoe.archived && !state.shoes.some(function (item) { return item.active && !item.archived; })) {
      shoe.active = true;
    }
    commit();
    return true;
  }

  function removeShoe(id) {
    const index = state.shoes.findIndex(function (shoe) { return shoe.id === id; });
    if (index === -1) return false;
    state.shoes.splice(index, 1);
    if (!state.shoes.some(function (shoe) { return shoe.active && !shoe.archived; })) {
      const replacement = state.shoes.find(function (shoe) { return !shoe.archived; });
      if (replacement) replacement.active = true;
    }
    commit();
    return true;
  }

  function findWorkout(id) {
    return state.workouts.find(function (workout) { return workout.id === id; }) || null;
  }

  function findRaceWorkout(raceId) {
    return state.workouts.find(function (workout) { return workout.raceId === raceId; }) || null;
  }

  function syncRaceWorkout(race) {
    const workout = findRaceWorkout(race.id);
    const data = raceWorkoutData(race);
    if (workout) {
      data.id = workout.id;
      Object.assign(workout, normalizeWorkout(data));
    } else {
      state.workouts.push(normalizeWorkout(data));
    }
  }

  function addWorkout(data) {
    const workout = normalizeWorkout(data);
    state.workouts.push(workout);
    commit();
    return workout;
  }

  function updateWorkout(id, data) {
    const workout = findWorkout(id);
    if (!workout) return null;
    const updated = normalizeWorkout(Object.assign({}, workout, data, { id: id }));
    Object.assign(workout, updated);
    commit();
    return workout;
  }

  function removeWorkout(id) {
    const index = state.workouts.findIndex(function (workout) { return workout.id === id; });
    if (index === -1) return false;
    state.workouts.splice(index, 1);
    commit();
    return true;
  }

  function findWeight(id) {
    return state.weights.find(function (entry) { return entry.id === id; }) || null;
  }

  function findWeightByDate(date) {
    return state.weights.find(function (entry) { return entry.date === date; }) || null;
  }

  function saveWeight(data) {
    const entry = normalizeWeight(data);
    if (entry.weightKg === null) return null;
    const existing = findWeightByDate(entry.date);
    if (existing) {
      existing.weightKg = entry.weightKg;
      commit();
      return existing;
    }
    state.weights.push(entry);
    state.weights.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
    commit();
    return entry;
  }

  function removeWeight(id) {
    const index = state.weights.findIndex(function (entry) { return entry.id === id; });
    if (index === -1) return false;
    state.weights.splice(index, 1);
    commit();
    return true;
  }

  function findRace(id) {
    return state.officialRaces.find(function (race) { return race.id === id; }) || null;
  }

  function addRace(data) {
    const race = normalizeRace(data);
    state.officialRaces.push(race);
    syncRaceWorkout(race);
    commit();
    return race;
  }

  function updateRace(id, data) {
    const race = findRace(id);
    if (!race) return null;
    Object.assign(race, normalizeRace(Object.assign({}, race, data, { id: id })));
    syncRaceWorkout(race);
    commit();
    return race;
  }

  function removeRace(id) {
    const index = state.officialRaces.findIndex(function (race) { return race.id === id; });
    if (index === -1) return false;
    state.officialRaces.splice(index, 1);
    const workout = findRaceWorkout(id);
    if (workout) state.workouts.splice(state.workouts.indexOf(workout), 1);
    commit();
    return true;
  }

  function mileageForShoe(id) {
    let total = 0;
    state.workouts.forEach(function (workout) {
      if (workout.shoeId === id && (workout.type === "corrida" || workout.type === "tiros" || workout.type === "regenerativo")) {
        total += Number(workout.distanceKm) || 0;
      }
    });
    return Math.round(total * 100) / 100;
  }

  function exportData() {
    return { version: 1, exportedAt: new Date().toISOString(), data: normalizeState(state) };
  }

  function replaceAll(raw) {
    const next = normalizeState(raw && raw.data ? raw.data : raw);
    const source = raw && raw.data ? raw.data : raw;
    if (!source || !Array.isArray(source.shoes) || !Array.isArray(source.workouts) || !Array.isArray(source.officialRaces)) return false;
    state = next;
    commit();
    return true;
  }

  function snapshot() {
    return normalizeState(state);
  }

  function replaceState(raw) {
    state = normalizeState(raw);
    save();
  }

  function init() {
    load();
  }

  Run.store = {
    init: init,
    shoes: shoes,
    workouts: workouts,
    races: races,
    weights: weights,
    activeShoe: activeShoe,
    findShoe: findShoe,
    addShoe: addShoe,
    updateShoe: updateShoe,
    setActiveShoe: setActiveShoe,
    setArchivedShoe: setArchivedShoe,
    removeShoe: removeShoe,
    findWorkout: findWorkout,
    findRaceWorkout: findRaceWorkout,
    addWorkout: addWorkout,
    updateWorkout: updateWorkout,
    removeWorkout: removeWorkout,
    findWeight: findWeight,
    findWeightByDate: findWeightByDate,
    saveWeight: saveWeight,
    removeWeight: removeWeight,
    findRace: findRace,
    addRace: addRace,
    updateRace: updateRace,
    removeRace: removeRace,
    mileageForShoe: mileageForShoe,
    exportData: exportData,
    replaceAll: replaceAll,
    normalizeState: normalizeState,
    snapshot: snapshot,
    replaceState: replaceState,
    lastChange: lastChange,
    setLastChange: setLastChange,
    save: save
  };
})();
