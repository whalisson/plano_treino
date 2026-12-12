// ── GORILA GYM — workoutlog.js ────────────────
// Registro de execucao de treinos: sessoes, sets realizados e historico

import { uid, g, saveState, showUndo, esc } from './state.js';
import { DAYS } from './constants.js';
import { startRestTimer, isTimerAutoStart } from './timer.js';

// ── Estado ────────────────────────────────────
export let workoutLog = [];
export function setWorkoutLog(v) { workoutLog = v; }

// ── Funcoes puras ──────────────────────────────

/**
 * Cria uma sessao nova a partir dos exercicios planejados em board[dayIdx].
 * Nao muta o board.
 */
export function createWorkoutSession(board, dayIdx, dateStr) {
  var day = board[dayIdx] || [];
  return {
    id: uid(),
    date: dateStr,
    dayIdx: dayIdx,
    dayLabel: DAYS[dayIdx] || 'Dia ' + (dayIdx + 1),
    startedAt: Date.now(),
    finishedAt: null,
    exercises: day.map(function(item) {
      return {
        srcId:        item.srcId || item.id,
        name:         item.name,
        group:        item.group || '',
        plannedKg:    item.kg,
        plannedReps:  item.reps,
        sets:         [],
      };
    }),
  };
}

/**
 * Adiciona um set {reps, kg} ao exercicio pelo nome.
 * Retorna nova sessao (imutavel).
 */
export function addSet(session, exerciseName, setData) {
  var exIdx = session.exercises.findIndex(function(e) {
    return e.name === exerciseName;
  });
  if (exIdx === -1) {
    throw new Error('Exercicio "' + exerciseName + '" nao encontrado na sessao');
  }
  var newSet = { reps: setData.reps, kg: setData.kg, completedAt: Date.now() };
  if (setData.rpe != null && setData.rpe !== '' && isFinite(+setData.rpe)) {
    newSet.rpe = +setData.rpe;
  }
  var newExercises = session.exercises.map(function(ex, i) {
    if (i !== exIdx) return ex;
    return Object.assign({}, ex, { sets: ex.sets.concat(newSet) });
  });
  return Object.assign({}, session, { exercises: newExercises });
}

/**
 * Remove um set pelo indice dentro do exercicio.
 * Retorna nova sessao (imutavel).
 */
export function removeSet(session, exerciseName, setIdx) {
  var exIdx = session.exercises.findIndex(function(e) {
    return e.name === exerciseName;
  });
  if (exIdx === -1) {
    throw new Error('Exercicio "' + exerciseName + '" nao encontrado na sessao');
  }
  var ex = session.exercises[exIdx];
  if (setIdx < 0 || setIdx >= ex.sets.length) {
    throw new Error('setIdx ' + setIdx + ' fora do intervalo (0..' + (ex.sets.length - 1) + ')');
  }
  var newSets = ex.sets.filter(function(_, i) { return i !== setIdx; });
  var newExercises = session.exercises.map(function(e, i) {
    if (i !== exIdx) return e;
    return Object.assign({}, e, { sets: newSets });
  });
  return Object.assign({}, session, { exercises: newExercises });
}

/**
 * Marca a sessao como finalizada.
 * Retorna nova sessao (imutavel).
 */
export function finishSession(session) {
  return Object.assign({}, session, { finishedAt: Date.now() });
}

/**
 * Calcula volume total da sessao: soma de (kg * reps) de todos os sets.
 */
export function calcSessionVolume(session) {
  var total = 0;
  session.exercises.forEach(function(ex) {
    ex.sets.forEach(function(s) { total += s.kg * s.reps; });
  });
  return Math.round(total * 100) / 100;
}

/**
 * Retorna array de { date, dayLabel, sets } para o exercicio, apenas sessoes
 * finalizadas, ordenadas da mais antiga para a mais recente.
 */
export function getExerciseHistory(log, exerciseName) {
  return log
    .filter(function(s) { return s.finishedAt !== null; })
    .map(function(s) {
      var ex = s.exercises.find(function(e) { return e.name === exerciseName; });
      if (!ex || ex.sets.length === 0) return null;
      return { date: s.date, dayLabel: s.dayLabel, sets: ex.sets, startedAt: s.startedAt };
    })
    .filter(Boolean)
    .sort(function(a, b) { return a.startedAt - b.startedAt; });
}

function _mostRecent(sessions) {
  if (sessions.length === 0) return null;
  return sessions.reduce(function(best, s) {
    return s.startedAt >= best.startedAt ? s : best;
  });
}

/**
 * Retorna a sessao mais recente do dia planejado (incluindo em andamento).
 * Sessoes de treino alternativo sao ignoradas — elas tem contexto proprio.
 * Retorna null se nenhuma sessao encontrada.
 */
export function getLastSessionForDay(log, dayIdx) {
  return _mostRecent(log.filter(function(s) {
    return s.dayIdx === dayIdx && !s.altBoardId;
  }));
}

/**
 * Retorna a sessao mais recente de um treino alternativo, em qualquer dia da
 * semana — um treino alternativo nao esta preso a um dia fixo.
 * Retorna null se nenhuma sessao encontrada.
 */
export function getLastSessionForAltBoard(log, altBoardId) {
  if (!altBoardId) return null;
  return _mostRecent(log.filter(function(s) { return s.altBoardId === altBoardId; }));
}

/**
 * Indice do dia de hoje na escala do board (0 = Segunda … 6 = Domingo).
 */
export function todayDayIdx() {
  var dow = new Date().getDay(); // 0 = Domingo
  return dow === 0 ? 6 : dow - 1;
}

/**
 * Sessoes antigas de treino alternativo foram gravadas no pseudo-dia 7, que
 * nao existe em DAYS, e ficaram sem dayLabel. Backfill do rotulo na carga.
 */
export function normalizeWorkoutLog(log) {
  if (!Array.isArray(log)) return log;
  return log.map(function(s) {
    if (s.dayLabel) return s;
    return Object.assign({}, s, { dayLabel: DAYS[s.dayIdx] || 'Treino alternativo' });
  });
}

/**
 * Retorna o set com maior kg registrado para o exercicio (apenas sessoes finalizadas).
 * Retorna { kg, reps, date } ou null.
 */
export function getPersonalRecord(log, exerciseName) {
  var best = null;
  log
    .filter(function(s) { return s.finishedAt !== null; })
    .forEach(function(s) {
      var ex = s.exercises.find(function(e) { return e.name === exerciseName; });
      if (!ex) return;
      ex.sets.forEach(function(set) {
        if (!best || set.kg > best.kg) {
          best = { kg: set.kg, reps: set.reps, date: s.date };
        }
      });
    });
  return best;
}

// ── Acoes com efeito (state + persist) ────────────────────────────────────────

/**
 * Inicia um treino: cria sessao e adiciona ao workoutLog.
 */
export function startWorkout(board, dayIdx, dateStr) {
  var session = createWorkoutSession(board, dayIdx, dateStr);
  workoutLog = workoutLog.concat(session);
  saveState();
  return session;
}

/**
 * Atualiza uma sessao existente no workoutLog pelo id.
 */
export function updateSession(session) {
  workoutLog = workoutLog.map(function(s) {
    return s.id === session.id ? session : s;
  });
  saveState();
}

/**
 * O peso oficial do exercicio segue a execucao real: a maior carga registrada
 * vira a carga planejada em todas as listas (banco, board, treinos alternativos).
 * Delegado via globalThis para nao criar import circular com logbook.js.
 */
function syncOfficialKg(srcId, name, sets) {
  if (!sets || !sets.length) return;
  var topKg = sets.reduce(function(max, s) { var kg = +s.kg || 0; return kg > max ? kg : max; }, 0);
  if (topKg <= 0) return;
  if (typeof globalThis.setExerciseKg === 'function') {
    globalThis.setExerciseKg(srcId, name, topKg, 'execução');
  }
}

// ── UI do Modal de Registro ───────────────────────────────────────────────────

var _activeSession = null; // sessao em andamento no modal

function todayStr() {
  var d = new Date();
  return String(d.getDate()).padStart(2,'0') + '/' +
         String(d.getMonth()+1).padStart(2,'0') + '/' + d.getFullYear();
}

export function openWorkoutLogModal(board, dayIdx) {
  var last = getLastSessionForDay(workoutLog, dayIdx);
  _activeSession = createWorkoutSession(board, dayIdx, todayStr());
  g('mWorkoutLogTitle').textContent = 'Registrar — ' + _activeSession.dayLabel;
  g('mWorkoutLogDate').value = todayStr();
  renderWorkoutLogBody(last);
  g('mWorkoutLog').classList.add('on');
}

function renderWorkoutLogBody(lastSession) {
  var body = g('mWorkoutLogBody');
  if (!_activeSession || !_activeSession.exercises.length) {
    body.innerHTML = '<p style="color:var(--muted);font-size:13px;">Nenhum exercício planejado para este dia.</p>';
    return;
  }
  body.innerHTML = _activeSession.exercises.map(function(ex, idx) {
    var lastEx = lastSession && lastSession.exercises.find(function(e) { return e.name === ex.name; });
    var lastSets = lastEx && lastEx.sets.length
      ? lastEx.sets.map(function(s) { return s.kg + 'kg×' + s.reps; }).join(' · ')
      : null;
    var setsHtml = ex.sets.map(function(s, si) {
      var rpeStr = s.rpe != null ? '<span class="wl-set-rpe">@' + s.rpe + '</span>' : '';
      return '<span class="wl-set-chip" data-ex="' + idx + '" data-set="' + si + '">' +
        s.kg + 'kg×' + s.reps + rpeStr +
        '<button class="wl-del-set" onclick="wlRemoveSet(' + idx + ',' + si + ')">×</button></span>';
    }).join('');
    return '<div class="wl-ex-block" id="wl-ex-' + idx + '">' +
      '<div class="wl-ex-name">' + esc(ex.name) +
        '<span class="wl-planned"> (' + esc(ex.plannedReps) + ' · ' + ex.plannedKg + 'kg planejado)</span>' +
      '</div>' +
      (lastSets ? '<div class="wl-last">Última vez: ' + esc(lastSets) + '</div>' : '') +
      '<div class="wl-sets" id="wl-sets-' + idx + '">' + setsHtml + '</div>' +
      '<div class="wl-add-row">' +
        '<div class="wl-stepper">' +
          '<button class="wl-step" onclick="wlStep(\'wl-kg-' + idx + '\',-0.5)" type="button">−</button>' +
          '<input type="number" inputmode="decimal" class="wl-kg" id="wl-kg-' + idx + '" step="0.5" placeholder="kg" value="' + (ex.plannedKg || '') + '">' +
          '<button class="wl-step" onclick="wlStep(\'wl-kg-' + idx + '\',0.5)" type="button">+</button>' +
        '</div>' +
        '<div class="wl-stepper">' +
          '<button class="wl-step" onclick="wlStep(\'wl-reps-' + idx + '\',-1)" type="button">−</button>' +
          '<input type="number" inputmode="numeric" class="wl-reps" id="wl-reps-' + idx + '" placeholder="reps">' +
          '<button class="wl-step" onclick="wlStep(\'wl-reps-' + idx + '\',1)" type="button">+</button>' +
        '</div>' +
        '<select class="wl-rpe-select" id="wl-rpe-' + idx + '" title="RPE opcional">' +
          '<option value="">RPE</option>' +
          '<option value="6">@6</option><option value="6.5">@6.5</option>' +
          '<option value="7">@7</option><option value="7.5">@7.5</option>' +
          '<option value="8">@8</option><option value="8.5">@8.5</option>' +
          '<option value="9">@9</option><option value="9.5">@9.5</option>' +
          '<option value="10">@10</option>' +
        '</select>' +
        '<button class="wl-add-btn" onclick="wlAddSet(' + idx + ')">+ Série</button>' +
      '</div>' +
    '</div>';
  }).join('<hr style="border:none;border-top:1px solid var(--border);margin:8px 0;">');
}

export function wlAddSet(exIdx) {
  var ex   = _activeSession.exercises[exIdx];
  var kg   = parseFloat(g('wl-kg-' + exIdx).value);
  var reps = parseInt(g('wl-reps-' + exIdx).value, 10);
  if (!kg || !reps) return;
  var rpeEl = g('wl-rpe-' + exIdx);
  var rpe   = rpeEl && rpeEl.value ? parseFloat(rpeEl.value) : null;
  if (navigator.vibrate) navigator.vibrate(30);
  _activeSession = addSet(_activeSession, ex.name, { kg: kg, reps: reps, rpe: rpe });
  var lastSession = getLastSessionForDay(workoutLog, _activeSession.dayIdx);
  renderWorkoutLogBody(lastSession);
  var kgInput = g('wl-kg-' + exIdx);
  if (kgInput) kgInput.value = kg; // pré-fill com kg da última série
  if (isTimerAutoStart()) startRestTimer();
}

export function wlStep(id, delta) {
  var input = g(id); if (!input) return;
  var val = parseFloat(input.value) || 0;
  var newVal = Math.max(0, val + delta);
  input.value = (delta % 1 !== 0) ? Math.round(newVal * 2) / 2 : Math.round(newVal);
}
globalThis.wlStep = wlStep;

export function wlRemoveSet(exIdx, setIdx) {
  var ex = _activeSession.exercises[exIdx];
  _activeSession = removeSet(_activeSession, ex.name, setIdx);
  var lastSession = getLastSessionForDay(workoutLog, _activeSession.dayIdx);
  renderWorkoutLogBody(lastSession);
}

export function finishWorkoutLog() {
  if (!_activeSession) return;
  if (navigator.vibrate) navigator.vibrate([50, 30, 100]);
  var dateInput = g('mWorkoutLogDate').value.trim();
  if (dateInput) _activeSession = Object.assign({}, _activeSession, { date: dateInput });
  _activeSession = finishSession(_activeSession);
  workoutLog = workoutLog.concat(_activeSession);
  _activeSession.exercises.forEach(function(ex) { syncOfficialKg(ex.srcId, ex.name, ex.sets); });
  _activeSession = null;
  saveState();
  if (typeof globalThis.updateFadigaBar === 'function') globalThis.updateFadigaBar();
  g('mWorkoutLog').classList.remove('on');
  renderWorkoutHistory();
}

export function deleteExerciseHistory(name) {
  // Snapshot dos sets por (sessionId, exName) para permitir undo
  var backup = [];
  workoutLog = workoutLog.map(function(s) {
    var newExercises = s.exercises.map(function(ex, exIdx) {
      if (ex.name !== name || !ex.sets.length) return ex;
      backup.push({ sessionId: s.id, exIdx: exIdx, sets: ex.sets });
      return Object.assign({}, ex, { sets: [] });
    });
    return Object.assign({}, s, { exercises: newExercises });
  });
  renderWorkoutHistory();
  if (!backup.length) { saveState(); return; }
  showUndo('Histórico de "' + name + '" apagado', function() {
    var byId = {};
    backup.forEach(function(b) { (byId[b.sessionId] = byId[b.sessionId] || []).push(b); });
    workoutLog = workoutLog.map(function(s) {
      var restores = byId[s.id];
      if (!restores) return s;
      var newExercises = s.exercises.slice();
      restores.forEach(function(r) {
        if (newExercises[r.exIdx]) newExercises[r.exIdx] = Object.assign({}, newExercises[r.exIdx], { sets: r.sets });
      });
      return Object.assign({}, s, { exercises: newExercises });
    });
    renderWorkoutHistory();
    saveState();
  }, saveState);
}

var _wlHistoryGroup = localStorage.getItem('wlHistoryGroupFilter') || '';

export function renderWorkoutHistory() {
  var section = g('wlHistorySection');
  var container = g('wlHistoryCharts');
  if (!section || !container) return;

  // Coleta nomes únicos + grupo de cada exercício de sessões finalizadas
  var exMap = {};
  workoutLog.filter(function(s) { return s.finishedAt !== null; }).forEach(function(s) {
    s.exercises.forEach(function(ex) {
      if (ex.sets.length && !exMap[ex.name]) exMap[ex.name] = ex.group || '';
    });
  });
  var names = Object.keys(exMap);

  if (!names.length) { section.style.display = 'none'; return; }
  section.style.display = '';

  // Aplica filtro de grupo
  var filtered = _wlHistoryGroup
    ? names.filter(function(n) { return exMap[n] === _wlHistoryGroup; })
    : names;

  container.innerHTML = filtered.map(function(name) {
    var hist = getExerciseHistory(workoutLog, name).slice(-5);
    var rows = hist.map(function(entry) {
      var setsStr = entry.sets.map(function(s) {
        return s.kg + 'kg×' + s.reps + (s.rpe != null ? '@' + s.rpe : '');
      }).join(' · ');
      return '<tr><td>' + esc(entry.date) + '</td><td>' + esc(setsStr) + '</td>' +
        '<td style="font-family:var(--mono);color:var(--teal);">' +
          Math.round(entry.sets.reduce(function(t,s){ return t + s.kg*s.reps; }, 0)) + ' kg</td></tr>';
    }).join('');
    return '<div class="wlh-card">' +
      '<div class="wlh-header">' +
        '<span class="wlh-name">' + esc(name) + '</span>' +
        '<button class="wlh-del" data-name="' + esc(name) + '" title="Apagar histórico"><svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg></button>' +
      '</div>' +
      '<table class="wlh-table"><thead><tr><th>Data</th><th>Séries</th><th>Volume</th></tr></thead>' +
      '<tbody>' + rows + '</tbody></table></div>';
  }).join('');

  // Wires up delete buttons (safer than inline — avoids quoting issues with special chars)
  container.querySelectorAll('.wlh-del').forEach(function(btn) {
    btn.onclick = function() {
      deleteExerciseHistory(btn.getAttribute('data-name'));
    };
  });
}

// ── Modal focado: um exercício por vez ───────────────────────────────────────

var _exLog = null; // { dayIdx, exIdx, exName, altBoardId, dayLabel, plannedKg, sets: [] }

// altBoard: { id, name } quando o registro parte de um treino alternativo.
function _openExLogCore(ex, dayIdx, exIdx, altBoard) {
  var last = altBoard
    ? getLastSessionForAltBoard(workoutLog, altBoard.id)
    : getLastSessionForDay(workoutLog, dayIdx);
  var lastEx = last && last.exercises.find(function(e) { return e.name === ex.name; });
  _exLog = { dayIdx: dayIdx, exIdx: exIdx, exName: ex.name, srcId: ex.srcId || ex.id,
    altBoardId: altBoard ? altBoard.id : null,
    dayLabel: altBoard ? (altBoard.name || 'Treino alternativo') : (DAYS[dayIdx] || 'Dia ' + (dayIdx + 1)),
    plannedKg: ex.kg, group: ex.group || '', bilateral: ex.bilateral || false, sets: [] };
  g('mExLogTitle').textContent = ex.name;
  g('mExLogPlanned').textContent = ex.reps + ' · ' + ex.kg + 'kg planejado';
  g('mExLogLast').textContent = lastEx && lastEx.sets.length
    ? 'Última: ' + lastEx.sets.map(function(s){ return s.kg+'kg×'+s.reps; }).join(' · ')
    : '';
  g('mExLogKg').value  = ex.kg || '';
  g('mExLogReps').value = '';
  _renderExLogSets();
  g('mExLog').classList.add('on');
  g('mExLogReps').focus();
}

export function openExLog(board, dayIdx, exIdx) {
  var ex = board[dayIdx] && board[dayIdx][exIdx];
  if (!ex) return;
  _openExLogCore(ex, dayIdx, exIdx);
}

/**
 * Registro a partir de um exercicio solto — tipicamente de um treino
 * alternativo, que nao mora em nenhum dia do board. A sessao fica no dia de
 * hoje e leva o nome do treino alternativo como rotulo.
 */
export function openExLogFromEx(ex, altBoard) {
  if (!ex) return;
  _openExLogCore(ex, todayDayIdx(), 0, altBoard && altBoard.id ? altBoard : null);
}

function _renderExLogSets() {
  var el = g('mExLogSets');
  if (!el) return;
  el.innerHTML = _exLog.sets.map(function(s, i) {
    var rpeStr = s.rpe != null ? '<span class="wl-set-rpe">@' + s.rpe + '</span>' : '';
    return '<span class="wl-set-chip">' + s.kg + 'kg×' + s.reps + rpeStr +
      '<button class="wl-del-set" data-i="' + i + '">×</button></span>';
  }).join('');
  el.querySelectorAll('.wl-del-set').forEach(function(btn) {
    btn.onclick = function() {
      var i = parseInt(btn.getAttribute('data-i'), 10);
      _exLog.sets.splice(i, 1);
      _renderExLogSets();
    };
  });
}

export function exLogAddSet() {
  var kg   = parseFloat(g('mExLogKg').value);
  var reps = parseInt(g('mExLogReps').value, 10);
  if (!kg || !reps) return;
  var rpeEl = g('mExLogRpe');
  var rpe   = rpeEl && rpeEl.value ? parseFloat(rpeEl.value) : null;
  if (navigator.vibrate) navigator.vibrate(30);
  var entry = { kg: kg, reps: reps, completedAt: Date.now() };
  if (rpe != null && isFinite(rpe)) entry.rpe = rpe;
  _exLog.sets.push(entry);
  _renderExLogSets();
  g('mExLogReps').value = '';
  g('mExLogReps').focus();
  if (isTimerAutoStart()) startRestTimer();
}

export function exLogSave() {
  if (!_exLog || !_exLog.sets.length) { g('mExLog').classList.remove('on'); _exLog = null; return; }
  var savedExName = _exLog.exName;
  var savedSrcId  = _exLog.srcId;
  var savedSets   = _exLog.sets.slice();

  // Busca sessão aberta ou do mesmo treino nas últimas 4 horas (agrupa exercícios)
  var nowTs    = Date.now();
  var dateStr  = todayStr();
  var existing = _exLog.altBoardId
    ? getLastSessionForAltBoard(workoutLog, _exLog.altBoardId)
    : getLastSessionForDay(workoutLog, _exLog.dayIdx);
  var canReuse = existing && (
    existing.finishedAt === null
    || (existing.date === dateStr && (nowTs - (existing.startedAt || 0)) < 4 * 3600 * 1000)
  );
  var session;
  if (canReuse) {
    session = Object.assign({}, existing);
  } else {
    session = { id: uid(), date: dateStr, dayIdx: _exLog.dayIdx, dayLabel: _exLog.dayLabel,
      altBoardId: _exLog.altBoardId,
      startedAt: nowTs, finishedAt: null, exercises: [] };
    workoutLog = workoutLog.concat(session);
  }

  // Adiciona ou acumula sets no exercício
  var hasEx = session.exercises.some(function(e) { return e.name === _exLog.exName; });
  if (!hasEx) {
    var newEx = { srcId: _exLog.srcId, name: _exLog.exName, plannedKg: _exLog.plannedKg, group: _exLog.group, bilateral: _exLog.bilateral, sets: _exLog.sets.slice() };
    session = Object.assign({}, session, { exercises: session.exercises.concat(newEx) });
  } else {
    session = Object.assign({}, session, {
      exercises: session.exercises.map(function(e) {
        return e.name === _exLog.exName ? Object.assign({}, e, { sets: e.sets.concat(_exLog.sets) }) : e;
      })
    });
  }

  workoutLog = workoutLog.map(function(s) { return s.id === session.id ? finishSession(session) : s; });
  // Antes de checkExerciseProgression, para que a progressão parta da carga real
  syncOfficialKg(savedSrcId, savedExName, savedSets);
  saveState();
  if (typeof globalThis.updateFadigaBar === 'function') globalThis.updateFadigaBar();
  if (typeof globalThis.renderVolumeBars === 'function') { try { globalThis.renderVolumeBars(); } catch(e) {} }
  renderWorkoutHistory();
  g('mExLog').classList.remove('on');
  _exLog = null;
  if (typeof globalThis.checkExerciseProgression === 'function') {
    globalThis.checkExerciseProgression(savedExName, savedSets);
  }
}

// Evento de fechar modal
if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', function() {
    var btnCancel = g('btnCancelWorkoutLog');
    var btnFinish = g('btnFinishWorkoutLog');
    if (btnCancel) btnCancel.addEventListener('click', function() {
      _activeSession = null;
      g('mWorkoutLog').classList.remove('on');
    });
    if (btnFinish) btnFinish.addEventListener('click', finishWorkoutLog);

    var btnCancelEx = g('btnCancelExLog');
    var btnSaveEx   = g('btnSaveExLog');
    var btnAddSetEx = g('btnAddSetExLog');
    if (btnCancelEx) btnCancelEx.addEventListener('click', function() { g('mExLog').classList.remove('on'); _exLog = null; });
    if (btnSaveEx)   btnSaveEx.addEventListener('click', exLogSave);
    if (btnAddSetEx) btnAddSetEx.addEventListener('click', exLogAddSet);

    // Enter no campo reps adiciona série
    var repsInput = g('mExLogReps');
    if (repsInput) repsInput.addEventListener('keydown', function(e) { if (e.key === 'Enter') exLogAddSet(); });

    // Toggle recolher/expandir histórico de execução
    (function() {
      var body = g('wlHistoryBody');
      var btn  = g('btnToggleWlHistory');
      if (!body || !btn) return;
      var hidden = localStorage.getItem('wlHistoryHidden') === '1';
      function apply() {
        body.style.display = hidden ? 'none' : '';
        btn.textContent = hidden ? '▼ mostrar' : '▲ ocultar';
        btn.title = hidden ? 'Mostrar histórico' : 'Ocultar histórico';
      }
      apply();
      btn.addEventListener('click', function() {
        hidden = !hidden;
        localStorage.setItem('wlHistoryHidden', hidden ? '1' : '0');
        apply();
      });
    })();

    // Filtro de grupo no histórico de execução
    var wlFilter = g('wlHistoryGroupFilter');
    if (wlFilter) {
      // Restaura visualmente o botão ativo a partir do localStorage
      wlFilter.querySelectorAll('.bank-filter-btn').forEach(function(b) {
        if (b.dataset.group === _wlHistoryGroup) b.classList.add('active');
        else                                     b.classList.remove('active');
      });
      wlFilter.addEventListener('click', function(e) {
        var btn = e.target.closest('.bank-filter-btn'); if (!btn) return;
        _wlHistoryGroup = btn.dataset.group;
        localStorage.setItem('wlHistoryGroupFilter', _wlHistoryGroup);
        wlFilter.querySelectorAll('.bank-filter-btn').forEach(function(b) { b.classList.remove('active'); });
        btn.classList.add('active');
        renderWorkoutHistory();
      });
    }
  });
}
