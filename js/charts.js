(function () {
  const Run = window.Run = window.Run || {};
  const utils = Run.utils;
  const store = Run.store;
  const COLORS = ["#1C1C1C", "#3F6B8A", "#8A4B3C", "#4F7A4B", "#7A5C9E", "#A8762C", "#2F7A76", "#9C5A78"];
  const WIDTH = 720;
  const HEIGHT = 260;
  const MARGIN = { top: 16, right: 18, bottom: 36, left: 62 };
  let selected = [];
  let weightHistoryOpen = false;

  function runs() {
    return store.workouts()
      .filter(function (workout) { return workout.type === "corrida"; })
      .sort(function (a, b) {
        if (a.date === b.date) return a.id.localeCompare(b.id);
        return a.date < b.date ? -1 : 1;
      });
  }

  function distanceWorkouts() {
    return store.workouts()
      .filter(function (workout) {
        return (workout.type === "corrida" || workout.type === "regenerativo") && workout.distanceKm;
      })
      .sort(function (a, b) {
        if (a.date === b.date) return a.id.localeCompare(b.id);
        return a.date < b.date ? -1 : 1;
      });
  }

  function availablePeriods() {
    const list = new Set();
    const today = new Date();
    list.add(String(today.getFullYear()));
    list.add(utils.monthKeyFromISO(utils.todayISO()));
    store.workouts().forEach(function (workout) {
      if (workout.type !== "corrida" && workout.type !== "regenerativo") return;
      list.add(String(workout.date).slice(0, 4));
      list.add(utils.monthKeyFromISO(workout.date));
    });
    const months = Array.from(list).filter(function (value) { return value.length === 7; }).sort().reverse();
    const years = Array.from(list).filter(function (value) { return value.length === 4; }).sort().reverse();
    return months.concat(years);
  }

  function seriesFor(metric) {
    const source = metric === "pace" ? runs() : distanceWorkouts();
    return selected.map(function (period, index) {
      return {
        period: period,
        label: utils.periodLabel(period),
        color: COLORS[index % COLORS.length],
        points: source.filter(function (workout) { return utils.inPeriod(workout.date, period); }).map(function (workout) {
          return {
            date: workout.date,
            value: metric === "pace" ? workout.paceSeconds : workout.distanceKm
          };
        })
      };
    }).filter(function (series) { return series.points.length > 0; });
  }

  function niceScale(values, metric) {
    const isPace = metric === "pace";
    let min = Math.min.apply(null, values);
    let max = Math.max.apply(null, values);
    if (!Number.isFinite(min) || !Number.isFinite(max)) return { min: 0, max: 1 };
    if (min === max) {
      const single = isPace ? 30 : metric === "weight" ? 1 : 2;
      min -= single;
      max += single;
    }
    const pad = Math.max(isPace ? 20 : metric === "weight" ? 0.5 : 1, (max - min) * 0.15);
    const step = isPace ? 10 : 0.5;
    min = Math.max(0, Math.floor((min - pad) / step) * step);
    max = Math.ceil((max + pad) / step) * step;
    if (max <= min) max = min + step;
    return { min: min, max: max };
  }

  function formatTick(value, metric) {
    return metric === "pace" ? utils.formatPace(value) : String(Number(value.toFixed(1)));
  }

  function formatValue(value, metric) {
    if (metric === "pace") return utils.formatPace(value) + "/km";
    if (metric === "weight") return utils.formatDistance(value) + " kg";
    return utils.formatDistance(value) + " km";
  }

  function chartHtml(series, metric) {
    if (!series.length) {
      return '<p class="empty">' + (metric === "weight" ? "Sem registros de peso." : "Sem corridas no período selecionado.") + "</p>";
    }

    const isPace = metric === "pace";
    const values = [];
    series.forEach(function (item) { item.points.forEach(function (point) { values.push(point.value); }); });
    const domain = niceScale(values, metric);
    const maxLength = Math.max.apply(null, series.map(function (item) { return item.points.length; }));
    const plotWidth = WIDTH - MARGIN.left - MARGIN.right;
    const plotHeight = HEIGHT - MARGIN.top - MARGIN.bottom;
    const x = function (index) {
      return maxLength === 1 ? MARGIN.left + plotWidth / 2 : MARGIN.left + index * plotWidth / (maxLength - 1);
    };
    const y = function (value) {
      return MARGIN.top + plotHeight - (value - domain.min) / (domain.max - domain.min) * plotHeight;
    };

    let grid = "";
    for (let tick = 0; tick <= 4; tick += 1) {
      const value = domain.min + (domain.max - domain.min) * tick / 4;
      const py = y(value);
      grid += `<line x1="${MARGIN.left}" y1="${py}" x2="${WIDTH - MARGIN.right}" y2="${py}" stroke="#D5D1C8" stroke-width="1" />`;
      grid += `<text x="${MARGIN.left - 8}" y="${py + 4}" text-anchor="end" font-size="11" fill="#5F5D58" font-family="ui-monospace, monospace">${formatTick(value, metric)}</text>`;
    }

    const labelEvery = Math.max(1, Math.ceil(maxLength / 8));
    let xLabels = "";
    for (let index = 0; index < maxLength; index += 1) {
      if (index % labelEvery !== 0 && index !== maxLength - 1) continue;
      const source = series[0].points[index];
      const text = series.length === 1 && source
        ? utils.formatDateBR(source.date).slice(0, 5)
        : String(index + 1);
      xLabels += `<text x="${x(index)}" y="${HEIGHT - MARGIN.bottom + 20}" text-anchor="middle" font-size="10" fill="#5F5D58" font-family="ui-monospace, monospace">${utils.escapeHtml(text)}</text>`;
    }
    const itemName = metric === "distance" ? "atividade" : "corrida";
    const axisLabel = metric === "weight" ? "data da pesagem" : series.length === 1 ? "data da " + itemName : "sequência da " + itemName + " no período";
    xLabels += `<text x="${WIDTH / 2}" y="${HEIGHT - 2}" text-anchor="middle" font-size="10" fill="#5F5D58">${axisLabel}</text>`;

    let curves = "";
    series.forEach(function (item) {
      const coordinates = item.points.map(function (point, index) {
        return x(index).toFixed(2) + "," + y(point.value).toFixed(2);
      });
      curves += `<polyline points="${coordinates.join(" ")}" fill="none" stroke="${item.color}" stroke-width="2" stroke-linejoin="round" />`;
      item.points.forEach(function (point, index) {
        const tip = item.label + " · " + utils.formatDateBR(point.date) + " · " + formatValue(point.value, metric);
        curves += `<circle cx="${x(index).toFixed(2)}" cy="${y(point.value).toFixed(2)}" r="3.5" fill="${item.color}"><title>${utils.escapeHtml(tip)}</title></circle>`;
      });
    });

    const legend = series.length > 1
      ? '<div class="chart-legend">' + series.map(function (item) {
          return `<span><i class="legend-line" style="background:${item.color}"></i>${utils.escapeHtml(item.label)}</span>`;
        }).join("") + "</div>"
      : "";

    const chartName = isPace ? "pace" : metric === "weight" ? "peso" : "distância";
    return legend + `<svg class="chart-svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" role="img" aria-label="Gráfico de ${chartName}">${grid}${xLabels}${curves}</svg>`;
  }

  function weightSeries() {
    const entries = store.weights().slice().sort(function (a, b) {
      if (a.date === b.date) return a.id.localeCompare(b.id);
      return a.date < b.date ? -1 : 1;
    });
    if (!entries.length) return [];
    return [{
      period: "weight",
      label: "Peso",
      color: COLORS[0],
      points: entries.map(function (entry) {
        return { date: entry.date, value: entry.weightKg };
      })
    }];
  }

  function weightFormHtml() {
    const today = utils.todayISO();
    const existing = store.findWeightByDate(today);
    return '<form id="weight-form" class="weight-form" novalidate>' +
      '<div class="form-row">' +
        '<div class="field"><label for="weight-date">Data</label>' +
          '<input id="weight-date" name="date" type="date" max="' + today + '" required value="' + today + '"></div>' +
        '<div class="field"><label for="weight-value">Peso (kg)</label>' +
          '<input id="weight-value" name="weight" class="mono-input" type="text" inputmode="decimal" placeholder="Ex.: 72.5" value="' +
            (existing ? utils.formatDistance(existing.weightKg) : "") + '"></div>' +
      "</div>" +
      '<p id="weight-error" class="form-error" role="alert" hidden></p>' +
      '<p id="weight-hint" class="hint">Um registro por dia; salvar novamente no mesmo dia atualiza.</p>' +
      '<div class="form-actions"><button type="submit" class="btn btn-primary btn-small">' +
        (existing ? "Atualizar" : "Registrar") + "</button></div>" +
    "</form>";
  }

  function weightListHtml() {
    const entries = store.weights().slice().sort(function (a, b) {
      return a.date < b.date ? 1 : a.date > b.date ? -1 : 0;
    });
    if (!entries.length) return "";
    return '<div class="weight-history">' +
      '<button type="button" class="weight-history-toggle" data-weight-history aria-expanded="' + (weightHistoryOpen ? "true" : "false") + '">' +
        '<span>Pesos passados</span><span class="hint">(' + entries.length + ")</span>" +
        '<span class="weight-history-caret" aria-hidden="true">' + (weightHistoryOpen ? "\u2212" : "+") + "</span>" +
      "</button>" +
      '<div class="weight-history-content"' + (weightHistoryOpen ? "" : " hidden") + ">" +
        '<ul class="list weight-list">' + entries.map(function (entry) {
          return '<li class="list-item">' +
            '<div class="list-item-main"><span class="list-item-title mono">' + utils.formatDistance(entry.weightKg) + ' kg</span>' +
            '<span class="list-item-meta">' + utils.formatDateBR(entry.date) + "</span></div>" +
            '<div class="list-item-actions">' +
              '<button type="button" class="btn btn-small" data-weight-action="edit" data-date="' + utils.escapeHtml(entry.date) + '">Editar</button>' +
              '<button type="button" class="btn btn-small" data-weight-action="delete" data-id="' + utils.escapeHtml(entry.id) + '">Excluir</button>' +
            "</div></li>";
        }).join("") + "</ul>" +
      "</div>" +
    "</div>";
  }

  function weightCardHtml() {
    return '<div class="card chart-card">' +
      '<div class="card-header"><div><h3>Peso (kg)</h3><p class="hint">Evolução das pesagens registradas.</p></div></div>' +
      weightFormHtml() +
      chartHtml(weightSeries(), "weight") +
      weightListHtml() +
    "</div>";
  }

  function syncWeightForm(container) {
    const form = container.querySelector("#weight-form");
    if (!form) return;
    const date = form.elements.date.value;
    const existing = store.findWeightByDate(date);
    form.elements.weight.value = existing ? utils.formatDistance(existing.weightKg) : "";
    form.querySelector('button[type="submit"]').textContent = existing ? "Atualizar" : "Registrar";
    const hint = form.querySelector("#weight-hint");
    if (hint) hint.textContent = existing
      ? "Já existe registro nesse dia; salvar atualiza o peso."
      : "Um registro por dia; salvar novamente no mesmo dia atualiza.";
  }

  function handleWeightSubmit(event) {
    const form = event.target.closest("#weight-form");
    if (!form) return;
    event.preventDefault();
    const error = form.querySelector("#weight-error");
    error.hidden = true;
    const date = form.elements.date.value;
    const weight = utils.parseDistance(form.elements.weight.value);
    if (!utils.parseISODate(date) || !weight) {
      error.textContent = "Informe uma data e um peso válido em kg (ex.: 72.5).";
      error.hidden = false;
      return;
    }
    const existing = store.findWeightByDate(date);
    store.saveWeight({ date: date, weightKg: weight });
    Run.ui.toast(existing ? "Peso atualizado." : "Peso registrado.");
  }

  function handleWeightClick(event, container) {
    const button = event.target.closest("[data-weight-action]");
    if (!button) return;
    if (button.dataset.weightAction === "edit") {
      const form = container.querySelector("#weight-form");
      form.elements.date.value = button.dataset.date;
      syncWeightForm(container);
      if (form.scrollIntoView) form.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    if (button.dataset.weightAction === "delete") {
      const entry = store.findWeight(button.dataset.id);
      if (!entry) return;
      if (window.confirm("Excluir o peso de " + utils.formatDateBR(entry.date) + "?")) {
        store.removeWeight(entry.id);
        Run.ui.toast("Peso excluído.");
      }
    }
  }

  function controlsHtml() {
    const periods = availablePeriods();
    if (!periods.length) return "";
    return '<div class="card">' +
      '<div class="card-header"><div><h2>Comparar períodos</h2><p class="hint">Selecione um ou mais períodos. As curvas são alinhadas pela ordem das corridas.</p></div></div>' +
      '<div class="period-grid">' + periods.map(function (value) {
        const checked = selected.indexOf(value) >= 0 ? " checked" : "";
        return `<label class="period-option"><input type="checkbox" data-period="${utils.escapeHtml(value)}"${checked}> ${utils.escapeHtml(utils.periodLabel(value))}</label>`;
      }).join("") + "</div>" +
    "</div>";
  }

  function totalsHtml() {
    if (!selected.length) return "";
    const totals = selected.map(function (period) {
      const total = distanceWorkouts().reduce(function (sum, workout) {
        return utils.inPeriod(workout.date, period) ? sum + (Number(workout.distanceKm) || 0) : sum;
      }, 0);
      return '<span class="mono">' + utils.escapeHtml(utils.periodLabel(period)) + " " +
        utils.formatDistance(Math.round(total * 10) / 10) + " km</span>";
    });
    return '<span class="hint chart-total" title="Soma das corridas e regenerativos com distância no período">Total: ' + totals.join(" · ") + "</span>";
  }

  function render() {
    const container = document.getElementById("charts-view");
    const periods = availablePeriods();
    selected = selected.filter(function (value) { return periods.indexOf(value) >= 0; });
    if (!selected.length && periods.length) selected.push(periods[0]);

    const paceSeries = seriesFor("pace");
    const distanceSeries = seriesFor("distance");
    container.innerHTML = controlsHtml() +
      '<div class="card chart-card"><div class="card-header"><h3>Pace (mm:ss/km)</h3><span class="hint">Quanto menor, melhor · apenas corridas</span></div>' + chartHtml(paceSeries, "pace") + "</div>" +
      '<div class="card chart-card"><div class="card-header"><h3>Distância (km)</h3>' + totalsHtml() + "</div>" + chartHtml(distanceSeries, "distance") + "</div>" +
      weightCardHtml();
  }

  function toggleWeightHistory(button) {
    weightHistoryOpen = !weightHistoryOpen;
    button.setAttribute("aria-expanded", weightHistoryOpen ? "true" : "false");
    button.querySelector(".weight-history-caret").textContent = weightHistoryOpen ? "\u2212" : "+";
    const content = button.parentElement.querySelector(".weight-history-content");
    if (content) content.hidden = !weightHistoryOpen;
  }

  function init() {
    const container = document.getElementById("charts-view");
    container.addEventListener("change", function (event) {
      if (event.target.id === "weight-date") {
        syncWeightForm(container);
        return;
      }
      const input = event.target.closest("[data-period]");
      if (!input) return;
      const value = input.dataset.period;
      const index = selected.indexOf(value);
      if (input.checked && index === -1) selected.push(value);
      if (!input.checked && index >= 0) selected.splice(index, 1);
      render();
    });
    container.addEventListener("submit", handleWeightSubmit);
    container.addEventListener("click", function (event) {
      const historyButton = event.target.closest("[data-weight-history]");
      if (historyButton) return toggleWeightHistory(historyButton);
      handleWeightClick(event, container);
    });
    render();
  }

  Run.charts = { init: init, render: render, availablePeriods: availablePeriods, seriesFor: seriesFor };
})();
