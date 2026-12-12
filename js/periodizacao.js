// ── GORILA GYM — periodizacao.js ─────────────
// Tabela de periodização, lifts customizados, histórico de ciclos e banner de PR

import { uid, g, round05, getWeekRange, parseSetCount, showUndo, saveState, esc,
  BASE_SUP, BASE_AGA, BASE_TER,
  checksState, setChecksState, rmTestValues, setRmTestValues,
  kgHistory, customLifts, cycleHistory, setCycleHistory, cycleStartDates,
  rmHistory, periodLog, setPeriodLog, amrapReps, rmTestReps } from './state.js';
import { estimate1RM } from './rm.js';
import { DAYS, LIFT_LABELS, LIFT_COLORS, LIFT_FILL, LIFT_SOLID, CUSTOM_LIFT_PALETTE } from './constants.js';
export { DAYS, LIFT_LABELS, LIFT_COLORS, LIFT_FILL, LIFT_SOLID, CUSTOM_LIFT_PALETTE };

function parseRMDate(dStr) {
  var p = dStr.split('/');
  return new Date(parseInt(p[2]), parseInt(p[1]) - 1, parseInt(p[0]));
}

// Semana parcialmente marcada é encerrada automaticamente após 7 dias sem atividade
var STALE_WEEK_MS = 7 * 24 * 3600 * 1000;

// Retorna 'done' (todos checks), 'sealed' (parcial + inativa), 'active' (parcial recente), 'empty'
export function weekStatus(liftKey, wi, wEff) {
  if (!wEff.series) return 'empty';
  var totalChecks = 0;
  wEff.series.forEach(function(s) { totalChecks += parseSetCount(s.r); });
  var state = (checksState[liftKey] || {})[wi] || {};
  var done  = Object.values(state).filter(Boolean).length;
  if (done >= totalChecks) return 'done';
  if (done === 0)          return 'empty';
  var lastTs = 0;
  for (var i = 0; i < periodLog.length; i++) {
    var e = periodLog[i];
    if (e.liftKey === liftKey && e.weekIdx === wi && e.ts > lastTs) lastTs = e.ts;
  }
  return (lastTs > 0 && (Date.now() - lastTs) > STALE_WEEK_MS) ? 'sealed' : 'active';
}

// ── Tabela de periodização (única — antes duplicada 3×) ──
export var periodBase = [
  { label:'Semana 1',  series:[{r:'8 reps',p:.50},{r:'5 reps',p:.55},{r:'6x4',p:.60}] },
  { label:'Semana 2',  series:[{r:'8 reps',p:.50},{r:'5 reps',p:.55},{r:'6x4',p:.65}] },
  { label:'Semana 3',  series:[{r:'8 reps',p:.50},{r:'5 reps',p:.55},{r:'5x4',p:.70}] },
  { label:'Semana 4',  series:[{r:'8 reps',p:.30},{r:'5 reps',p:.55},{r:'5 reps',p:.60},{r:'4x4',p:.75}] },
  { label:'Semana 5',  deload:true, note:'Volume −50% · Foco em técnica', series:[{r:'8 reps',p:.50},{r:'2x4',p:.60}] },
  { label:'Semana 6',  series:[{r:'8 reps',p:.50},{r:'5 reps',p:.53},{r:'4 reps',p:.65},{r:'4x3',p:.80}] },
  { label:'Semana 7',  series:[{r:'8 reps',p:.50},{r:'5 reps',p:.55},{r:'3 reps',p:.70},{r:'3x3',p:.85}] },
  { label:'Semana 8',  series:[{r:'8 reps',p:.50},{r:'5 reps',p:.55},{r:'3 reps',p:.70},{r:'2 reps',p:.80},{r:'2x2',p:.90,amrap:true}] },
  { label:'Semana 9',  series:[{r:'8 reps',p:.50},{r:'5 reps',p:.55},{r:'6x3',p:.70}] },
  { label:'Semana 10', rest:true, note:'Descanso Total' },
  { label:'Semana 11', series:[{r:'8 reps',p:.50},{r:'5 reps',p:.60},{r:'3 reps',p:.70},{r:'2 reps',p:.80},{r:'1 rep',p:.90},{r:'1 rep',p:1.00},{r:'? reps',p:1.05}], note:'Teste Novo RM' },
  { label:'Semana 12', byLift:{
      supino: { skip:true },
      agacha: { skip:true },
      terra:  { rest:true, note:'Descanso Total — Terra' },
    }
  },
];

// LIFT_LABELS, LIFT_COLORS, LIFT_FILL, LIFT_SOLID, CUSTOM_LIFT_PALETTE
// estão em constants.js e re-exportados no topo deste arquivo.

export function hexToRgb(hex) {
  return parseInt(hex.slice(1,3),16)+','+parseInt(hex.slice(3,5),16)+','+parseInt(hex.slice(5,7),16);
}
export function getCustomColor(idx) { return CUSTOM_LIFT_PALETTE[idx % CUSTOM_LIFT_PALETTE.length]; }

// ── Construção da tabela semanal ──────────────
function buildWeekTable(baseWeeks, tid, liftKey, rm) {
  var c = g(tid);
  if (!c) return;
  c.innerHTML = '';

  // Detecta semana atual: primeira não-encerrada, desde que todas anteriores estejam feitas ou encerradas.
  // Semanas parciais inativas há > 7 dias são consideradas encerradas (usuário passou para a próxima).
  var currentWeekIdx = -1;
  var allPrevDone    = true;
  baseWeeks.forEach(function(w, wi) {
    var wEff = (w.byLift && w.byLift[liftKey]) ? Object.assign({}, w, w.byLift[liftKey]) : w;
    if (wEff.skip || wEff.rest || !wEff.series) return;
    var status          = weekStatus(liftKey, wi, wEff);
    var effectivelyDone = (status === 'done' || status === 'sealed');
    if (currentWeekIdx === -1 && !effectivelyDone) {
      if (allPrevDone || status === 'active') currentWeekIdx = wi;
    }
    if (!effectivelyDone) allPrevDone = false;
  });

  baseWeeks.forEach(function(w, wi) {
    var wEff = (w.byLift && w.byLift[liftKey]) ? Object.assign({}, w, w.byLift[liftKey]) : w;
    if (wEff.skip) return;
    if (wEff.rest) {
      var restEl = document.createElement('div');
      restEl.style.cssText = 'background:rgba(251,191,36,.07);border:1px solid rgba(251,191,36,.2);border-radius:9px;padding:9px 13px;margin-bottom:9px;font-size:13px;color:var(--amber);';
      restEl.textContent = '🏖️ ' + w.label + (wEff.note ? ' — ' + wEff.note : '');
      c.appendChild(restEl);
      return;
    }
    if (!wEff.series) return;

    var totalChecks = 0;
    wEff.series.forEach(function(s) { totalChecks += parseSetCount(s.r); });

    if (!checksState[liftKey]) checksState[liftKey] = {};
    if (!checksState[liftKey][wi]) checksState[liftKey][wi] = {};
    var weekState  = checksState[liftKey][wi];
    var doneCount  = Object.values(weekState).filter(Boolean).length;
    var status     = weekStatus(liftKey, wi, wEff);
    var weekDone   = (status === 'done');
    var weekSealed = (status === 'sealed');
    var isCurrent  = wi === currentWeekIdx;

    var block = document.createElement('div');
    block.className = 'week-block'
      + (weekDone   ? ' completed' : '')
      + (weekSealed ? ' sealed'    : '')
      + (isCurrent  ? ' current-week' : '')
      + (wEff.deload ? ' deload-week' : '');
    block.id = 'wb-' + liftKey + '-' + wi;

    var hdr = document.createElement('div');
    hdr.className = 'week-header';
    hdr.innerHTML = '<span class="week-header-label">' + w.label + '</span>';
    if (wEff.deload && !weekDone && !weekSealed) hdr.innerHTML += '<span class="week-deload-badge">⬇ Deload</span>';
    if (isCurrent && !weekDone && !weekSealed)   hdr.innerHTML += '<span class="week-current-badge">▶ Em andamento</span>';
    if (weekDone)                                 hdr.innerHTML += '<span class="week-done-badge">✓ Concluída</span>';
    if (weekSealed)                               hdr.innerHTML += '<span class="week-sealed-badge" title="Semana encerrada automaticamente (7d sem atividade)">⏭ Encerrada</span>';
    if (wEff.note && !weekDone && !weekSealed)   hdr.innerHTML += '<span class="week-header-note">' + wEff.note + '</span>';

    var progWrap = document.createElement('div');
    progWrap.className = 'week-header-progress';
    progWrap.innerHTML = '<span class="week-prog-text">' + doneCount + '/' + totalChecks + '</span>'
      + '<div class="week-prog-bar"><div class="week-prog-fill lift-' + liftKey + (weekDone ? ' done' : '') + '" id="pf-' + liftKey + '-' + wi + '" style="width:' + Math.round(doneCount / totalChecks * 100) + '%"></div></div>';
    hdr.appendChild(progWrap);
    block.appendChild(hdr);

    var colHdr = document.createElement('div');
    colHdr.className = 'week-cols';
    colHdr.innerHTML = '<span>Série</span><span>Carga</span><span>% RM</span><span style="text-align:right;">Sets</span>';
    block.appendChild(colHdr);

    var checkIdx = 0;
    wEff.series.forEach(function(s, si) {
      var isQreps   = s.r === '? reps';
      var isLast    = si === wEff.series.length - 1;
      var isMainSet = wEff.series.length > 2 && isLast && !isQreps;
      var numChecks = parseSetCount(s.r);
      var kg        = round05(rm * s.p);
      var serReps   = (function() { var m = s.r.match(/^(\d+)x(\d+)$/); if (m) return parseInt(m[2]); var n = s.r.match(/^(\d+)\s*rep/); return n ? parseInt(n[1]) : 0; })();
      var serVol    = isQreps ? 0 : serReps * kg;
      var serPct    = isQreps ? 0 : s.p;

      var row = document.createElement('div');
      row.className = 'series-row' + (isMainSet ? ' main-set' : '') + (isQreps ? ' rm-test-set' : '');
      row.style.borderBottom = si < wEff.series.length - 1 ? '1px solid var(--border)' : 'none';

      var lbl = document.createElement('span');
      lbl.className = 'ser-label';
      lbl.style.color = isQreps ? 'var(--green)' : isMainSet ? 'var(--text)' : 'var(--muted)';
      lbl.textContent = s.r;
      row.appendChild(lbl);

      var kgSpan = document.createElement('span');
      kgSpan.className = 'ser-kg';
      kgSpan.style.fontWeight = (isMainSet || isQreps) ? 600 : 400;
      kgSpan.style.color = isQreps ? 'var(--green)' : isMainSet ? 'var(--accent)' : 'var(--text)';
      var lado = Math.round((kg - 20) * 2) / 4; // arredonda ao 0.25 mais próximo
      if (isMainSet && kg > 20) {
        kgSpan.innerHTML = kg + ' kg<br><span style="font-size:10px;font-weight:400;color:var(--muted);letter-spacing:.02em;">lado: ' + lado + ' kg</span>';
      } else {
        kgSpan.textContent = kg + ' kg';
      }
      row.appendChild(kgSpan);

      var pctSpan = document.createElement('span');
      pctSpan.className = 'ser-pct';
      pctSpan.textContent = Math.round(s.p * 100) + '%';
      row.appendChild(pctSpan);

      var checksWrap = document.createElement('div');
      checksWrap.className = 'ser-checks';
      checksWrap.style.justifyContent = 'flex-end';

      if (isQreps) {
        var testWrap = document.createElement('div');
        testWrap.className = 'rm-test-input-wrap';

        // Peso levantado × reps atingidas → 1RM estimado.
        // Com 1 rep o RM e o proprio peso; acima disso a estimativa sobe.
        var savedTest = rmTestValues[liftKey][wi];
        var savedReps = (rmTestReps[liftKey] && rmTestReps[liftKey][wi]) || 1;

        var inp = document.createElement('input');
        inp.type = 'number'; inp.step = '0.5'; inp.min = '0';
        inp.className = 'rm-test-inline';
        inp.placeholder = 'kg';
        inp.title = 'Peso levantado (kg)';
        if (savedTest) inp.value = savedTest;

        var xEl = document.createElement('span');
        xEl.className = 'rm-test-x';
        xEl.textContent = '×';

        var repsInp = document.createElement('input');
        repsInp.type = 'number'; repsInp.step = '1'; repsInp.min = '1'; repsInp.max = '36';
        repsInp.className = 'rm-test-inline rm-test-reps';
        repsInp.placeholder = '1';
        repsInp.title = 'Reps atingidas nesse peso';
        if (savedTest && savedReps > 1) repsInp.value = savedReps;

        var projEl = document.createElement('span');
        projEl.className = 'rm-test-proj';

        var updBtn = document.createElement('button');
        updBtn.className = 'rm-update-btn' + (savedTest ? ' visible' : '');
        updBtn.innerHTML = '↑ Atualizar RM';
        updBtn.title = 'Substituir RM principal pelo RM estimado';

        // 1RM estimado a partir do que esta nos dois campos
        function _estRM() {
          var kg = parseFloat(inp.value);
          if (!(kg > 0)) return 0;
          return round05(estimate1RM(kg, parseInt(repsInp.value, 10) || 1));
        }

        // Só desenha — usado no restore, para não reescrever o ts do periodLog
        function _renderProj() {
          var r   = Math.max(1, parseInt(repsInp.value, 10) || 1);
          var est = _estRM();
          // Com 1 rep o estimado e o proprio peso — nao ha o que projetar
          projEl.textContent = (est > 0 && r > 1) ? '→ ' + est + ' kg' : '';
          updBtn.classList.toggle('visible', est > 0);
        }

        function _syncTest() {
          var kg  = parseFloat(inp.value);
          var r   = Math.max(1, parseInt(repsInp.value, 10) || 1);
          var est = _estRM();
          _renderProj();
          var rmTestCbKey = 'rmtest';
          var eIdx = periodLog.findIndex(function(e) {
            return e.liftKey === liftKey && e.weekIdx === wi && e.cbKey === rmTestCbKey;
          });
          if (est > 0) {
            rmTestValues[liftKey][wi] = kg;
            if (!rmTestReps[liftKey]) rmTestReps[liftKey] = {};
            rmTestReps[liftKey][wi] = r;
            var rmId  = { supino:'rm-supino', agacha:'rm-agacha', terra:'rm-terra' }[liftKey] || ('rm-custom-' + liftKey);
            var curRm = parseFloat((g(rmId) || {}).value) || est;
            // vol = tonelagem real do teste; pct = intensidade do peso levantado
            var entry = { liftKey: liftKey, weekIdx: wi, cbKey: rmTestCbKey, vol: kg * r, pct: kg / curRm, ts: Date.now() };
            if (eIdx === -1) periodLog.push(entry);
            else periodLog[eIdx] = entry;
          } else {
            delete rmTestValues[liftKey][wi];
            if (rmTestReps[liftKey]) delete rmTestReps[liftKey][wi];
            if (eIdx !== -1) periodLog.splice(eIdx, 1);
          }
          saveState();
        }

        if (savedTest) _renderProj();
        inp.addEventListener('input', _syncTest);
        repsInp.addEventListener('input', _syncTest);

        updBtn.addEventListener('click', function() {
          var v = _estRM();
          if (!v || v <= 0) return;
          var rmId = { supino:'rm-supino', agacha:'rm-agacha', terra:'rm-terra' }[liftKey]
            || ('rm-custom-' + liftKey);
          var rmStart = parseFloat(g(rmId).value) || 0;
          var rmEnd   = v;

          if (rmStart > 0) {
            var today  = new Date();
            var dateEnd = String(today.getDate()).padStart(2,'0') + '/'
              + String(today.getMonth()+1).padStart(2,'0') + '/' + today.getFullYear();

            var isPR     = rmEnd > rmStart;
            var prevBest = cycleHistory
              .filter(function(c) { return c.lift === liftKey; })
              .reduce(function(max, c) { return Math.max(max, c.rmEnd); }, 0);
            var isAllTime = isPR && (prevBest === 0 || rmEnd > prevBest);

            cycleHistory.push({
              lift:      liftKey,
              rmStart:   rmStart,
              rmEnd:     rmEnd,
              gain:      Math.round((rmEnd - rmStart) * 10) / 10,
              dateStart: cycleStartDates[liftKey] || null,
              dateEnd:   dateEnd,
              id:        uid(),
            });
            delete cycleStartDates[liftKey];
            renderCycleHistory();

            if (isPR) {
              var _liftColors = { supino:'#a59eff', agacha:'#2dd4bf', terra:'#fbbf24' };
              var _liftLabels = { supino:'Supino',  agacha:'Agachamento', terra:'Terra' };
              showPRBanner(
                _liftLabels[liftKey] || (LIFT_LABELS[liftKey] || liftKey),
                _liftColors[liftKey] || (LIFT_SOLID[liftKey]  || '#a59eff'),
                rmStart, rmEnd, isAllTime
              );
            }
          }

          g(rmId).value = v;
          checksState[liftKey]  = {};
          rmTestValues[liftKey] = {};
          rmTestReps[liftKey]   = {};
          var _cl = customLifts.find(function(l) { return l.id === liftKey; });
          if (_cl) {
            _cl.rm = v;
            buildWeekTable(periodBase, 'tbl-custom-' + liftKey, liftKey, v);
          } else {
            buildAllPeriod();
          }
          saveState();

          // Sugestão de descanso baseada no modelo de Banister
          if (typeof globalThis.calcRestDays === 'function') {
            var restDays = globalThis.calcRestDays();
            if (restDays > 0) {
              var _liftColorsRest = { supino:'#a59eff', agacha:'#2dd4bf', terra:'#fbbf24' };
              var _liftLabelsRest = { supino:'Supino',  agacha:'Agachamento', terra:'Terra' };
              showRestBanner(
                restDays,
                _liftLabelsRest[liftKey] || (LIFT_LABELS[liftKey] || liftKey),
                _liftColorsRest[liftKey] || (LIFT_SOLID[liftKey]  || '#14b8a6')
              );
            }
          }

          var rmEl = g(rmId);
          rmEl.style.transition = 'color .3s';
          rmEl.style.color = 'var(--green)';
          setTimeout(function() { rmEl.style.color = ''; }, 1200);
        });

        var cbWrap = makeCbEl(liftKey, wi, checkIdx, weekState, totalChecks, block, 0, 0);
        testWrap.appendChild(inp);
        testWrap.appendChild(xEl);
        testWrap.appendChild(repsInp);
        testWrap.appendChild(projEl);
        testWrap.appendChild(updBtn);
        checksWrap.appendChild(cbWrap);
        checksWrap.appendChild(testWrap);
      } else {
        for (var ci = 0; ci < numChecks; ci++) {
          checksWrap.appendChild(makeCbEl(liftKey, wi, checkIdx + ci, weekState, totalChecks, block, serVol, serPct));
        }
      }
      checkIdx += numChecks;
      row.appendChild(checksWrap);
      block.appendChild(row);

      if (s.amrap) {
        // prescribed = reps por série (ex: '2x2' → 2)
        var _prescribed = (function() { var m = s.r.match(/^(\d+)x(\d+)$/); return m ? parseInt(m[2]) : 1; })();
        var savedTotal  = (amrapReps[liftKey] && wi in amrapReps[liftKey]) ? amrapReps[liftKey][wi] : null;

        var amrapDiv = document.createElement('div');
        amrapDiv.style.cssText = 'background:rgba(201,255,58,.05);border:1px solid rgba(201,255,58,.15);border-radius:8px;padding:10px 13px;margin-top:6px;display:flex;flex-wrap:wrap;align-items:center;gap:10px;';

        var amrapLbl = document.createElement('span');
        amrapLbl.style.cssText = 'font-size:11px;color:var(--muted);flex:1;min-width:130px;';
        amrapLbl.innerHTML = 'Total de reps na última série <span style="opacity:.5;">(prescrição: ' + _prescribed + ')</span>:';

        var amrapInp = document.createElement('input');
        amrapInp.type = 'number'; amrapInp.min = '1'; amrapInp.max = '20'; amrapInp.step = '1';
        amrapInp.placeholder = String(_prescribed);
        amrapInp.value = savedTotal !== null ? String(savedTotal) : '';
        amrapInp.style.cssText = 'width:58px;font-family:var(--mono);text-align:center;padding:5px 8px;font-size:13px;';

        var amrapProj = document.createElement('span');
        amrapProj.style.cssText = 'font-size:11px;font-family:var(--mono);color:var(--muted);';

        var amrapBtn = document.createElement('button');
        amrapBtn.className = 'sec';
        amrapBtn.style.cssText = 'font-size:11px;padding:5px 11px;display:none;';
        amrapBtn.textContent = '↑ Aplicar RM';

        var _rm = rm;
        var _pct = s.p;
        var _presc = _prescribed;
        // Back-calculation: kg/pct confirma o RM atual; cada rep extra ≈ +3.3% RM
        function calcAmrapRM(totalReps) {
          var extra = Math.max(0, totalReps - _presc);
          var kg    = round05(_rm * _pct);
          return round05((kg / _pct) * (1 + 0.033 * extra));
        }

        function updateAmrap() {
          var raw = amrapInp.value;
          if (raw === '') { amrapProj.textContent = ''; amrapBtn.style.display = 'none'; return; }
          var total = Math.max(1, parseInt(raw) || 1);
          var proj  = calcAmrapRM(total);
          var diff  = round05(proj - _rm);
          var sign  = diff >= 0 ? '+' : '';
          amrapProj.textContent = '→ ' + proj + ' kg (' + sign + diff + ')';
          amrapProj.style.color = diff > 0 ? 'var(--lime)' : 'var(--muted)';
          amrapBtn.style.display = '';
          if (!amrapReps[liftKey]) amrapReps[liftKey] = {};
          amrapReps[liftKey][wi] = total;
          saveState();
        }

        if (amrapInp.value !== '') updateAmrap();
        amrapInp.addEventListener('input', updateAmrap);

        amrapBtn.addEventListener('click', function() {
          var total = Math.max(1, parseInt(amrapInp.value) || 1);
          var proj  = calcAmrapRM(total);
          if (!proj || proj <= 0) return;
          var rmId     = { supino:'rm-supino', agacha:'rm-agacha', terra:'rm-terra' }[liftKey] || ('rm-custom-' + liftKey);
          var rmStart  = parseFloat(g(rmId).value) || 0;

          if (rmStart > 0) {
            var today   = new Date();
            var dateEnd = String(today.getDate()).padStart(2,'0') + '/' + String(today.getMonth()+1).padStart(2,'0') + '/' + today.getFullYear();
            var isPR    = proj > rmStart;
            var prevBest = cycleHistory.filter(function(c) { return c.lift === liftKey; }).reduce(function(max, c) { return Math.max(max, c.rmEnd); }, 0);
            cycleHistory.push({ lift: liftKey, rmStart: rmStart, rmEnd: proj, gain: Math.round((proj - rmStart)*10)/10, dateStart: cycleStartDates[liftKey] || null, dateEnd: dateEnd, id: uid() });
            delete cycleStartDates[liftKey];
            renderCycleHistory();
            if (isPR) {
              var _lc = { supino:'#a59eff', agacha:'#2dd4bf', terra:'#fbbf24' };
              var _ll = { supino:'Supino', agacha:'Agachamento', terra:'Terra' };
              showPRBanner(_ll[liftKey] || (LIFT_LABELS[liftKey] || liftKey), _lc[liftKey] || (LIFT_SOLID[liftKey] || '#a59eff'), rmStart, proj, isPR && (prevBest === 0 || proj > prevBest));
            }
          }

          g(rmId).value = proj;
          checksState[liftKey]  = {};
          rmTestValues[liftKey] = {};
          rmTestReps[liftKey]   = {};
          amrapReps[liftKey]    = {};
          var _cl = customLifts.find(function(l) { return l.id === liftKey; });
          if (_cl) { _cl.rm = proj; buildWeekTable(periodBase, 'tbl-custom-' + liftKey, liftKey, proj); }
          else { buildAllPeriod(); }
          saveState();
          var rmEl = g(rmId);
          rmEl.style.transition = 'color .3s'; rmEl.style.color = 'var(--lime)';
          setTimeout(function() { rmEl.style.color = ''; }, 1200);
        });

        amrapDiv.appendChild(amrapLbl);
        amrapDiv.appendChild(amrapInp);
        amrapDiv.appendChild(amrapProj);
        amrapDiv.appendChild(amrapBtn);
        block.appendChild(amrapDiv);
      }
    });

    c.appendChild(block);
  });
}

function updateRestCounters() {
  var restDays = typeof globalThis.calcRestDays === 'function' ? globalThis.calcRestDays() : 0;
  ['supino','agacha','terra'].concat((customLifts||[]).map(function(l){return l.id;})).forEach(function(lk) {
    var c = g('tbl-' + lk) || g('tbl-custom-' + lk);
    if (!c) return;
    var existing = c.querySelector('.rest-day-counter');
    if (restDays > 0) {
      if (!existing) {
        existing = document.createElement('div');
        existing.className = 'rest-day-counter';
        existing.style.cssText = 'margin-top:8px;background:rgba(255,181,52,.07);border:1px solid rgba(255,181,52,.22);border-radius:9px;padding:11px 15px;display:flex;align-items:center;justify-content:space-between;gap:12px;';
        c.appendChild(existing);
      }
      existing.innerHTML =
        '<div style="display:flex;align-items:center;gap:9px;">'
          + '<span style="font-size:16px;">🛌</span>'
          + '<div>'
            + '<div style="font-family:var(--mono);font-size:9px;color:var(--amber);text-transform:uppercase;letter-spacing:.08em;margin-bottom:2px;">Descanso sugerido</div>'
            + '<div style="font-size:12px;color:var(--muted);">Fadiga acima do baseline · aguarde antes do próximo treino</div>'
          + '</div>'
        + '</div>'
        + '<div style="text-align:right;flex-shrink:0;">'
          + '<div style="font-family:var(--mono);font-size:24px;font-weight:700;color:var(--amber);line-height:1;">' + restDays + '</div>'
          + '<div style="font-family:var(--mono);font-size:9px;color:var(--muted);text-transform:uppercase;letter-spacing:.06em;">' + (restDays === 1 ? 'dia' : 'dias') + '</div>'
        + '</div>';
    } else if (existing) {
      existing.remove();
    }
  });
}
globalThis.updateRestCounters = updateRestCounters;

function makeCbEl(liftKey, wi, cbKey, weekState, totalChecks, blockEl, serVol, serPct) {
  var label = document.createElement('label');
  label.className = 'set-cb';
  label.title = 'Marcar série concluída';

  var inp = document.createElement('input');
  inp.type    = 'checkbox';
  inp.checked = !!weekState[cbKey];

  var box = document.createElement('span');
  box.className = 'set-cb-box';
  box.innerHTML = '<svg class="set-cb-check" viewBox="0 0 10 10" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M1.5 5L4 7.5L8.5 2.5" stroke="white" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  inp.addEventListener('change', function() {
    weekState[cbKey]         = inp.checked;
    checksState[liftKey][wi] = weekState;

    // Registra/remove timestamp no periodLog para cálculo de fadiga
    var eIdx = periodLog.findIndex(function(e) { return e.liftKey === liftKey && e.weekIdx === wi && e.cbKey === cbKey; });
    if (inp.checked) {
      if (eIdx === -1) periodLog.push({ liftKey: liftKey, weekIdx: wi, cbKey: cbKey, vol: serVol || 0, pct: serPct || 0, ts: Date.now() });
    } else {
      if (eIdx !== -1) periodLog.splice(eIdx, 1);
    }

    // Registra data de início do ciclo na primeira marcação
    if (inp.checked && !cycleStartDates[liftKey]) {
      var now = new Date();
      cycleStartDates[liftKey] = String(now.getDate()).padStart(2,'0') + '/'
        + String(now.getMonth()+1).padStart(2,'0') + '/' + now.getFullYear();
    }

    var done    = Object.values(weekState).filter(Boolean).length;
    var allDone = done >= totalChecks;
    var pf = document.getElementById('pf-' + liftKey + '-' + wi);
    if (pf) {
      pf.style.width = Math.round(done / totalChecks * 100) + '%';
      if (allDone) pf.classList.add('done'); else pf.classList.remove('done');
    }
    var progTxt = blockEl.querySelector('.week-prog-text');
    if (progTxt) progTxt.textContent = done + '/' + totalChecks;

    buildCycleProgress();
    if (typeof globalThis.updateFadigaBar   === 'function') globalThis.updateFadigaBar();
    if (typeof globalThis.renderVolumeBars  === 'function') globalThis.renderVolumeBars();
    updateRestCounters();
    if (allDone && !blockEl.classList.contains('completed')) {
      blockEl.classList.add('completed');
      var hdr = blockEl.querySelector('.week-header');
      if (hdr && !hdr.querySelector('.week-done-badge')) {
        var badge = document.createElement('span');
        badge.className   = 'week-done-badge';
        badge.textContent = '✓ Concluída';
        hdr.insertBefore(badge, hdr.children[1] || null);
      }
    } else if (!allDone) {
      blockEl.classList.remove('completed');
      var badge = blockEl.querySelector('.week-done-badge');
      if (badge) badge.remove();
    }
    saveState();
  });

  label.appendChild(inp);
  label.appendChild(box);
  return label;
}

function drawSparkline(canvasId, points, color) {
  var canvas = g(canvasId); if (!canvas || !canvas.getContext) return;
  var ctx = canvas.getContext('2d');
  var W = canvas.width, H = canvas.height;
  ctx.clearRect(0, 0, W, H);
  var pts = (points && points.length >= 2) ? points : null;
  var pad = 4;
  if (!pts) {
    ctx.beginPath(); ctx.moveTo(pad, H / 2); ctx.lineTo(W - pad, H / 2);
    ctx.strokeStyle = color; ctx.globalAlpha = 0.25; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.globalAlpha = 1; return;
  }
  var min = Math.min.apply(null, pts), max = Math.max.apply(null, pts), range = max - min || 1;
  function fx(i) { return pad + (i / (pts.length - 1)) * (W - pad * 2); }
  function fy(v) { return H - pad - ((v - min) / range) * (H - pad * 2); }
  var grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, color + '40'); grad.addColorStop(1, color + '00');
  ctx.beginPath();
  pts.forEach(function(p, i) { i === 0 ? ctx.moveTo(fx(i), fy(p)) : ctx.lineTo(fx(i), fy(p)); });
  ctx.lineTo(fx(pts.length - 1), H); ctx.lineTo(fx(0), H); ctx.closePath();
  ctx.fillStyle = grad; ctx.fill();
  ctx.beginPath();
  pts.forEach(function(p, i) { i === 0 ? ctx.moveTo(fx(i), fy(p)) : ctx.lineTo(fx(i), fy(p)); });
  ctx.strokeStyle = color; ctx.lineWidth = 1.5; ctx.lineJoin = 'round'; ctx.stroke();
  var lx = fx(pts.length - 1), ly = fy(pts[pts.length - 1]);
  ctx.beginPath(); ctx.arc(lx, ly, 2.5, 0, Math.PI * 2);
  ctx.fillStyle = color; ctx.fill();
}

export function buildRmDashboard() {
  var lifts = [
    { key:'supino', color:'#50e3c2' },
    { key:'agacha', color:'#c9ff3a' },
    { key:'terra',  color:'#ff4fd8' },
  ];
  lifts.forEach(function(lf) {
    var rmEl = g('rm-' + lf.key); if (!rmEl) return;
    var val = parseFloat(rmEl.value) || 0;
    var hist = rmHistory.filter(function(h) { return h.lift === lf.key; });
    hist.sort(function(a, b) { return parseRMDate(a.date) - parseRMDate(b.date); });
    var points = hist.slice(-14).map(function(h) { return h.kg; });
    if (points.length === 0) points = [val];
    drawSparkline('spark-' + lf.key, points, lf.color);
    var deltaEl = g('rm-delta-' + lf.key);
    if (deltaEl) {
      if (hist.length >= 2) {
        var latest = hist[hist.length - 1];
        var cutoff = Date.now() - 7 * 864e5;
        var ref = hist[0];
        for (var i = hist.length - 2; i >= 0; i--) {
          if (parseRMDate(hist[i].date).getTime() <= cutoff) { ref = hist[i]; break; }
        }
        var pctDelta = (latest.kg - ref.kg) / ref.kg * 100;
        var sign = pctDelta >= 0 ? '▲' : '▼';
        deltaEl.textContent = sign + ' ' + Math.abs(pctDelta).toFixed(1) + '% (Δ7d)';
        deltaEl.className = 'rm-delta ' + (pctDelta >= 0 ? 'pos' : 'neg');
      } else {
        deltaEl.textContent = '— (Δ7d)';
        deltaEl.className = 'rm-delta';
      }
    }
    // PR próx: next week's peak kg
    var proxEl = g('rm-prox-' + lf.key);
    if (proxEl) {
      var nextWeekIdx = -1;
      periodBase.forEach(function(w, wi) {
        if (nextWeekIdx !== -1) return;
        var wEff = (w.byLift && w.byLift[lf.key]) ? Object.assign({}, w, w.byLift[lf.key]) : w;
        if (wEff.skip || wEff.rest || !wEff.series) return;
        var st = weekStatus(lf.key, wi, wEff);
        if (st !== 'done' && st !== 'sealed') nextWeekIdx = wi;
      });
      if (nextWeekIdx !== -1) {
        var wEff = (periodBase[nextWeekIdx].byLift && periodBase[nextWeekIdx].byLift[lf.key])
          ? Object.assign({}, periodBase[nextWeekIdx], periodBase[nextWeekIdx].byLift[lf.key])
          : periodBase[nextWeekIdx];
        if (wEff.series && wEff.series.length) {
          var maxPct = Math.max.apply(null, wEff.series.map(function(s) { return s.p; }));
          proxEl.textContent = 'PR próx ' + round05(val * maxPct) + 'kg';
        }
      } else {
        proxEl.textContent = 'Ciclo completo';
      }
    }
  });

  // Custom lifts
  customLifts.forEach(function(lift, idx) {
    var color = getCustomColor(idx);
    var rmEl = g('rm-custom-' + lift.id); if (!rmEl) return;
    var val = parseFloat(rmEl.value) || 0;
    var hist = rmHistory.filter(function(h) { return h.lift === lift.id; });
    hist.sort(function(a, b) { return parseRMDate(a.date) - parseRMDate(b.date); });
    var pts = hist.slice(-14).map(function(h) { return h.kg; });
    if (!pts.length) pts = [val];
    drawSparkline('spark-custom-' + lift.id, pts, color);
    var deltaEl = g('rm-delta-custom-' + lift.id);
    if (deltaEl) {
      if (hist.length >= 2) {
        var latest = hist[hist.length - 1];
        var cutoff = Date.now() - 7 * 864e5;
        var ref = hist[0];
        for (var i = hist.length - 2; i >= 0; i--) {
          if (parseRMDate(hist[i].date).getTime() <= cutoff) { ref = hist[i]; break; }
        }
        var pctDelta = (latest.kg - ref.kg) / ref.kg * 100;
        var sign = pctDelta >= 0 ? '▲' : '▼';
        deltaEl.textContent = sign + ' ' + Math.abs(pctDelta).toFixed(1) + '% (Δ7d)';
        deltaEl.className = 'rm-delta ' + (pctDelta >= 0 ? 'pos' : 'neg');
      } else {
        deltaEl.textContent = '— (Δ7d)';
        deltaEl.className = 'rm-delta';
      }
    }
    var proxEl = g('rm-prox-custom-' + lift.id);
    if (proxEl) {
      var nextWeekIdx = -1;
      periodBase.forEach(function(w, wi) {
        if (nextWeekIdx !== -1) return;
        var wEff = (w.byLift && w.byLift[lift.id]) ? Object.assign({}, w, w.byLift[lift.id]) : w;
        if (wEff.skip || wEff.rest || !wEff.series) return;
        var st = weekStatus(lift.id, wi, wEff);
        if (st !== 'done' && st !== 'sealed') nextWeekIdx = wi;
      });
      if (nextWeekIdx !== -1) {
        var wEff2 = periodBase[nextWeekIdx];
        var wEff3 = (wEff2.byLift && wEff2.byLift[lift.id]) ? Object.assign({}, wEff2, wEff2.byLift[lift.id]) : wEff2;
        if (wEff3.series && wEff3.series.length) {
          var maxPct = Math.max.apply(null, wEff3.series.map(function(s) { return s.p; }));
          proxEl.textContent = 'PR próx ' + round05(val * maxPct) + 'kg';
        }
      } else {
        proxEl.textContent = 'Ciclo completo';
      }
    }
  });
}

function buildCycleProgress() {
  var el = g('cycleProgressList'); if (!el) return;
  var lifts = [
    { key:'supino', label:'Supino',      barCls:'lift-supino' },
    { key:'agacha', label:'Agachamento', barCls:'lift-agacha' },
    { key:'terra',  label:'Terra',       barCls:'lift-terra'  },
  ];
  el.innerHTML = '';
  var globalDone = 0, globalTotal = 0;
  lifts.forEach(function(lf) {
    var rmEl = g('rm-' + lf.key);
    var rmVal = rmEl ? (parseFloat(rmEl.value) || 0) : 0;
    var total = 0, done = 0, nextWeekIdx = -1;
    periodBase.forEach(function(w, wi) {
      var wEff = (w.byLift && w.byLift[lf.key]) ? Object.assign({}, w, w.byLift[lf.key]) : w;
      if (wEff.skip || wEff.rest) return;
      total++;
      var st = weekStatus(lf.key, wi, wEff);
      var weekDone = (st === 'done' || st === 'sealed');
      if (weekDone) { done++; } else if (nextWeekIdx === -1) { nextWeekIdx = wi; }
    });
    if (lf.key === 'supino') { globalDone = done; globalTotal = total; }
    var pct = total > 0 ? Math.round(done / total * 100) : 0;
    var proxText = 'completo';
    if (nextWeekIdx !== -1) {
      var wEff = (periodBase[nextWeekIdx].byLift && periodBase[nextWeekIdx].byLift[lf.key])
        ? Object.assign({}, periodBase[nextWeekIdx], periodBase[nextWeekIdx].byLift[lf.key])
        : periodBase[nextWeekIdx];
      if (wEff.series && wEff.series.length) {
        var maxPct = Math.max.apply(null, wEff.series.map(function(s) { return s.p; }));
        proxText = 'próx ' + round05(rmVal * maxPct) + 'kg';
      }
    }
    var row = document.createElement('div');
    row.className = 'cycle-row';
    row.innerHTML =
      '<span class="cycle-row-name">' + lf.label + '</span>'
      + '<div class="cycle-bar-wrap"><div class="cycle-bar-fill ' + lf.barCls + '" style="width:' + pct + '%"></div></div>'
      + '<span class="cycle-row-info"><b>S' + (done + 1) + '</b> · ' + pct + '% · <span class="prox">' + proxText + '</span></span>';
    el.appendChild(row);
  });
  var sub = g('cycleSub');
  if (sub) sub.textContent = 'S' + (globalDone + 1) + '/' + globalTotal;
}

export function buildAllPeriod() {
  var sup = parseFloat(g('rm-supino').value) || BASE_SUP;
  var aga = parseFloat(g('rm-agacha').value) || BASE_AGA;
  var ter = parseFloat(g('rm-terra').value)  || BASE_TER;
  buildWeekTable(periodBase, 'tbl-supino', 'supino', sup);
  buildWeekTable(periodBase, 'tbl-agacha', 'agacha', aga);
  buildWeekTable(periodBase, 'tbl-terra',  'terra',  ter);
  try { buildCycleProgress(); } catch(e) { console.warn('buildCycleProgress:', e); }
  try { buildRmDashboard();   } catch(e) { console.warn('buildRmDashboard:', e); }
  if (typeof globalThis.renderRatioCard === 'function') globalThis.renderRatioCard();
}

['rm-supino','rm-agacha','rm-terra'].forEach(function(id) {
  g(id).addEventListener('input', function() { buildAllPeriod(); saveState(); });
});

['supino','agacha','terra'].forEach(function(k) {
  g('psh-' + k).addEventListener('click', function() {
    var b    = g('psb-' + k);
    var open = b.classList.toggle('on');
    g('chev-' + k).textContent = open ? '▲' : '▼';
  });
});

// ── Lifts Personalizados ──────────────────────
export function renderCustomLifts() {
  var section   = g('customLiftsSection');
  var metricsEl = g('customMetrics');
  if (section) section.innerHTML = '';
  if (metricsEl) { metricsEl.innerHTML = ''; metricsEl.style.display = 'none'; }

  // Container de cards personalizados (flex horizontal com scroll)
  var rmDash = g('customRmCards');
  if (rmDash) {
    rmDash.innerHTML = '';
    rmDash.style.display = customLifts.length ? 'grid' : 'none';
  }

  customLifts.forEach(function(lift, idx) {
    var color = getCustomColor(idx);
    var rgb   = hexToRgb(color);

    if (!checksState[lift.id])  checksState[lift.id]  = {};
    if (!rmTestValues[lift.id]) rmTestValues[lift.id] = {};
    if (!rmTestReps[lift.id])   rmTestReps[lift.id]   = {};
    LIFT_LABELS[lift.id] = lift.name;
    LIFT_COLORS[lift.id] = 'rgba(' + rgb + ',.9)';
    LIFT_FILL[lift.id]   = 'rgba(' + rgb + ',.12)';
    LIFT_SOLID[lift.id]  = color;

    var pshId  = 'psh-custom-' + lift.id;
    var psbId  = 'psb-custom-' + lift.id;
    var chevId = 'chev-custom-' + lift.id;
    var tblId  = 'tbl-custom-' + lift.id;

    // ── 1. Seção colapsável (sempre renderizada primeiro) ──
    var ps = document.createElement('div');
    ps.className = 'ps';
    ps.innerHTML =
      '<div class="psh" id="' + pshId + '">'
      + '<img src="img/any_cyber.png" style="height:72px;width:auto;object-fit:contain;margin-right:4px;vertical-align:middle;mix-blend-mode:screen;">'
      + '<span class="pstitle" style="color:' + color + ';">' + esc(lift.name) + '</span>'
      + '<span class="pschev" id="' + chevId + '" style="margin-left:8px;">▼</span>'
      + '</div>'
      + '<div class="psb" id="' + psbId + '"><div id="' + tblId + '"></div></div>';
    if (section) section.appendChild(ps);
    ps.querySelector('.psh').addEventListener('click', function() {
      var open = g(psbId).classList.toggle('on');
      g(chevId).textContent = open ? '▲' : '▼';
    });
    buildWeekTable(periodBase, tblId, lift.id, lift.rm);

    // ── 2. Card no RM Dashboard (opcional, dentro de try-catch) ──
    if (rmDash) {
      try {
        var sparkId = 'spark-custom-' + lift.id;
        var deltaId = 'rm-delta-custom-' + lift.id;
        var proxId  = 'rm-prox-custom-' + lift.id;
        var inputId = 'rm-custom-' + lift.id;
        var card = document.createElement('div');
        card.className = 'rm-card rm-card-custom';
        card.style.cssText = 'border-color:rgba(' + rgb + ',.25);';
        card.innerHTML =
          '<img src="img/any_cyber.png" class="rm-img" alt="" style="mix-blend-mode:screen;">'
          + '<div class="rm-top">'
          + '<div class="rm-label">' + esc(lift.name.toUpperCase()) + ' <em>· 1RM</em></div>'
          + '<canvas id="' + sparkId + '" class="rm-spark" width="80" height="36"></canvas>'
          + '</div>'
          + '<div class="rm-val-row">'
          + '<input class="rminput rm-inp" id="' + inputId + '" type="number" value="' + lift.rm + '" step="0.5" min="0" style="color:' + color + ';">'
          + '<span class="rm-unit">kg</span>'
          + '</div>'
          + '<div class="rm-foot">'
          + '<span class="rm-delta" id="' + deltaId + '">— (Δ7d)</span>'
          + '<span class="rm-prox-badge" id="' + proxId + '" style="border-color:rgba(' + rgb + ',.3);color:' + color + ';">PR próx</span>'
          + '</div>'
          + '<button class="rm-custom-del" title="Remover levantamento">×</button>';
        rmDash.appendChild(card);
        card.querySelector('input').addEventListener('input', function() {
          lift.rm = parseFloat(this.value) || 0;
          buildWeekTable(periodBase, 'tbl-custom-' + lift.id, lift.id, lift.rm);
          saveState();
        });
        card.querySelector('.rm-custom-del').addEventListener('click', function() {
          deleteCustomLift(lift.id);
        });
        var hist = rmHistory.filter(function(h) { return h.lift === lift.id; });
        hist.sort(function(a, b) { return parseRMDate(a.date) - parseRMDate(b.date); });
        var pts = hist.slice(-14).map(function(h) { return h.kg; });
        if (!pts.length) pts = [lift.rm];
        drawSparkline(sparkId, pts, color);
      } catch(e) { console.warn('renderCustomLifts card:', e); }
    }
  });

  if (typeof globalThis.populateRMLiftSelect === 'function') globalThis.populateRMLiftSelect();
}

function deleteCustomLift(id) {
  var newCustomLifts = customLifts.filter(function(l) { return l.id !== id; });
  // Mutate in-place to avoid ES module rebinding issues
  customLifts.length = 0;
  newCustomLifts.forEach(function(l) { customLifts.push(l); });
  delete checksState[id];
  delete rmTestValues[id];
  delete rmTestReps[id];
  delete cycleStartDates[id];
  delete LIFT_LABELS[id];
  delete LIFT_COLORS[id];
  delete LIFT_FILL[id];
  delete LIFT_SOLID[id];
  renderCustomLifts();
  saveState();
}

g('btnAddCustomLift').addEventListener('click', function() {
  g('mLiftName').value = '';
  g('mLiftRM').value   = '';
  g('mAddLift').classList.add('on');
  setTimeout(function() { g('mLiftName').focus(); }, 80);
});
g('btnCancelLift').addEventListener('click', function() { g('mAddLift').classList.remove('on'); });
g('btnConfirmLift').addEventListener('click', function() {
  var name = g('mLiftName').value.trim();
  if (!name) return;
  var rm = parseFloat(g('mLiftRM').value) || 0;
  customLifts.push({ id:uid(), name:name, rm:rm });
  g('mAddLift').classList.remove('on');
  renderCustomLifts();
  saveState();
});

// ── Resetar Ciclo ────────────────────────────
// liftKey opcional: se fornecido reseta só aquele lift; se omitido reseta todos
export function resetCycle(liftKey) {
  var liftKeys = liftKey
    ? [liftKey]
    : ['supino', 'agacha', 'terra'].concat(customLifts.map(function(l) { return l.id; }));
  liftKeys.forEach(function(k) {
    checksState[k]  = {};
    rmTestValues[k] = {};
    rmTestReps[k]   = {};
    amrapReps[k]    = {};
    delete cycleStartDates[k];
  });
  for (var i = periodLog.length - 1; i >= 0; i--) {
    if (liftKeys.indexOf(periodLog[i].liftKey) !== -1) periodLog.splice(i, 1);
  }
  buildAllPeriod();
  if (typeof globalThis.updateFadigaBar  === 'function') globalThis.updateFadigaBar();
  if (typeof globalThis.renderVolumeBars === 'function') globalThis.renderVolumeBars();
  saveState();
}

// ── Histórico de Ciclos ───────────────────────
var cycleChartInst = null;

export function parseCycleDate(dStr) {
  var p = dStr.split('/');
  return new Date(parseInt(p[2]), parseInt(p[1]) - 1, parseInt(p[0]));
}

function deleteCycle(id) {
  var idx   = cycleHistory.findIndex(function(c) { return c.id === id; });
  if (idx === -1) return;
  var saved = JSON.parse(JSON.stringify(cycleHistory[idx]));
  cycleHistory.splice(idx, 1);
  renderCycleHistory();
  var label = (LIFT_LABELS[saved.lift] || saved.lift) + ' (' + saved.rmEnd + 'kg)';
  showUndo('Ciclo ' + label + ' removido', function() {
    cycleHistory.splice(idx, 0, saved);
    renderCycleHistory();
    saveState();
  }, saveState);
}

export function renderCycleHistory() {
  var section = g('cycleHistorySection');
  var list    = g('cycleList');
  if (!cycleHistory.length) { section.style.display = 'none'; return; }
  section.style.display = 'block';

  if (cycleChartInst) { cycleChartInst.destroy(); cycleChartInst = null; }

  var lifts    = ['supino','agacha','terra'].concat(customLifts.map(function(l) { return l.id; }));
  var allDates = [...new Set(cycleHistory.map(function(c) { return c.dateEnd; }))].sort(function(a,b) {
    return parseCycleDate(a) - parseCycleDate(b);
  });

  var datasets = lifts.map(function(lk) {
    var pts = allDates.map(function(d) {
      var entries = cycleHistory.filter(function(c) { return c.lift === lk && c.dateEnd === d; });
      return entries.length ? entries[entries.length - 1].rmEnd : null;
    });
    if (pts.every(function(p) { return p === null; })) return null;
    return {
      label:              LIFT_LABELS[lk] || lk,
      data:               pts,
      borderColor:        LIFT_COLORS[lk] || 'rgba(200,200,200,.9)',
      backgroundColor:    LIFT_FILL[lk]   || 'rgba(200,200,200,.12)',
      borderWidth:        2.5,
      pointRadius:        6,
      pointHoverRadius:   9,
      pointBackgroundColor: LIFT_SOLID[lk] || '#ccc',
      pointBorderColor:   '#0c0c0f',
      pointBorderWidth:   2,
      fill:               true,
      tension:            0.4,
      spanGaps:           true,
    };
  }).filter(Boolean);

  var ctx = g('cycleChart').getContext('2d');
  cycleChartInst = new Chart(ctx, {
    type: 'line',
    data: { labels: allDates, datasets: datasets },
    options: {
      responsive: true, maintainAspectRatio: false,
      animation: { duration:900, easing:'easeInOutQuart' },
      transitions: { active:{ animation:{ duration:200 } } },
      interaction: { mode:'index', intersect:false },
      plugins: {
        legend: { display:true, labels:{ color:'#8a8898', font:{size:11}, boxWidth:12, padding:16 } },
        tooltip: {
          backgroundColor:'rgba(30,30,40,.95)', borderColor:'rgba(255,255,255,.1)', borderWidth:1,
          titleColor:'#f0eee8', bodyColor:'#8a8898', padding:10,
          callbacks: { label:function(ctx) { var v=ctx.parsed.y; return v===null?null:' '+(LIFT_LABELS[ctx.dataset.label]||ctx.dataset.label)+': '+v+' kg'; } }
        }
      },
      scales: {
        x: { ticks:{color:'#8a8898',font:{size:10}}, grid:{color:'rgba(255,255,255,.04)'} },
        y: { ticks:{color:'#8a8898',font:{size:10},callback:function(v){return v+' kg';}}, grid:{color:'rgba(255,255,255,.05)'}, beginAtZero:false }
      }
    }
  });

  list.innerHTML = '';
  cycleHistory.slice().reverse().forEach(function(c) {
    var gained    = c.gain >= 0;
    var gainColor = gained ? 'var(--green)' : 'var(--red)';
    var gainSign  = c.gain > 0 ? '+' : '';
    var liftColor = LIFT_SOLID[c.lift] || '#aaa';
    var dot = '<span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:' + liftColor + ';margin-right:6px;vertical-align:middle;"></span>';
    var card = document.createElement('div');
    card.style.cssText = 'background:var(--bg3);border:1px solid var(--border);border-radius:10px;padding:12px 14px;display:grid;grid-template-columns:1fr auto auto;align-items:center;gap:12px;transition:border-color .15s;';
    card.onmouseenter = function() { this.style.borderColor = 'rgba(255,255,255,.15)'; };
    card.onmouseleave = function() { this.style.borderColor = ''; };
    card.innerHTML =
      '<div>'
      + '<div style="font-size:12px;font-weight:600;margin-bottom:3px;">' + dot + (LIFT_LABELS[c.lift] || c.lift) + '</div>'
      + '<div style="font-size:11px;color:var(--muted);">'
      + (c.dateStart ? c.dateStart + ' → ' + c.dateEnd : c.dateEnd)
      + (c.rmStart ? ' &nbsp;·&nbsp; <span style="font-family:var(--mono);">' + c.rmStart + ' → ' + c.rmEnd + ' kg</span>' : '')
      + '</div>'
      + '</div>'
      + '<div style="text-align:right;"><div style="font-family:var(--mono);font-size:14px;font-weight:700;color:' + gainColor + ';">' + gainSign + c.gain + ' kg</div></div>'
      + '<button data-cycleid="' + c.id + '" class="cycle-del-btn" style="background:transparent;border:none;color:var(--muted);font-size:16px;padding:0 2px;cursor:pointer;line-height:1;transition:color .15s;" title="Remover">×</button>';
    card.querySelector('.cycle-del-btn').addEventListener('click', function() {
      deleteCycle(this.dataset.cycleid);
    });
    list.appendChild(card);
  });
}

// ── Rest Banner ───────────────────────────────
var _restDismissTimer = null;

function showRestBanner(days, liftLabel, liftColor) {
  var banner = document.getElementById('rest-banner');
  if (!banner) {
    banner = document.createElement('div');
    banner.id = 'rest-banner';
    document.body.appendChild(banner);
  }
  banner.innerHTML =
    '<span class="rest-icon">🛌</span>'
    + '<div class="rest-title">Descanso Recomendado</div>'
    + '<div class="rest-lift" style="color:' + liftColor + ';">' + liftLabel + '</div>'
    + '<div class="rest-body"><span class="rest-days">' + days + '</span>'
    + '<span class="rest-sub"> dia' + (days !== 1 ? 's' : '') + ' até retornar ao treino pesado</span></div>'
    + '<span class="rest-dismiss">toque para fechar</span>';
  if (_restDismissTimer) clearTimeout(_restDismissTimer);
  banner.classList.add('show');
  _restDismissTimer = setTimeout(function() { banner.classList.remove('show'); }, 6000);
  banner.onclick = function() { clearTimeout(_restDismissTimer); banner.classList.remove('show'); };
}

// ── PR Banner ─────────────────────────────────
var _prDismissTimer = null;

function showPRBanner(liftLabel, liftColor, rmStart, rmEnd, isAllTime) {
  var gain   = Math.round((rmEnd - rmStart) * 10) / 10;
  var banner = document.getElementById('pr-banner');
  if (!banner) {
    banner = document.createElement('div');
    banner.id = 'pr-banner';
    document.body.appendChild(banner);
  }
  banner.innerHTML =
    '<span class="pr-icon">' + (isAllTime ? '🏆' : '📈') + '</span>'
    + '<div class="pr-title">' + (isAllTime ? 'Novo Recorde Pessoal!' : 'Evolução no Ciclo!') + '</div>'
    + '<div class="pr-lift" style="color:' + liftColor + ';">' + liftLabel + '</div>'
    + '<div class="pr-numbers">' + rmStart + ' kg &rarr; <span class="pr-gain">' + rmEnd + ' kg</span>'
    + ' &nbsp;&middot;&nbsp; <span class="pr-gain">+' + gain + ' kg</span></div>'
    + '<span class="pr-dismiss">toque para fechar</span>';

  if (_prDismissTimer) clearTimeout(_prDismissTimer);
  banner.classList.add('show');
  _prDismissTimer = setTimeout(function() { banner.classList.remove('show'); }, 5500);
  banner.onclick = function() { clearTimeout(_prDismissTimer); banner.classList.remove('show'); };
}
