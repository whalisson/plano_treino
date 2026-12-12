// ── GORILA GYM — fadiga.js ────────────────────
// Modelo Híbrido em 2 Camadas:
//   Camada 1 (Sistêmica): EWMA diário (ATL τ=7d, CTL τ=42d, TSB, ACWR) em SFU/dia
//   Camada 2 (Local):     Fadiga periférica por grupo muscular com decaimento próprio
//
// Características fisiológicas:
//   1. RIR/RPE desacoplado de %1RM (proximidade da falha ≠ estresse mecânico/SNC)
//   2. SFU (Stimulus/Fatigue Units) independente de kg bruto (sem viés de máquina)
//   3. Componente neural/axial apenas acima de 85% 1RM
//   4. Deduplicação periodLog vs. workoutLog/rpeBlocks no mesmo dia e lift
//   5. Stacking intra-dia (+15%) apenas para sessões separadas por >= 3 horas
//   6. Integração com cardioExtra (carga sistêmica + leve carga em pernas)
//   7. Perfil de recuperação individual (idade, anos de treino) com invalidação imediata

import {
  g, BASE_SUP, BASE_AGA, BASE_TER, customLifts, periodLog, saveState,
  liftKeyForExerciseName as _defaultLiftKey,
} from './state.js';
import { RPE_ROWS, RPE_TABLE } from './constants.js';
import { workoutLog } from './workoutlog.js';
import { rpeBlocks } from './rpe.js';
import { cardioExtra, parseCardioDate } from './cardio.js';
import { periodBase } from './periodizacao.js';

const DAY_MS              = 86400000;
const SESSION_GAP_MS      = 3 * 3600 * 1000; // >= 3h entre treinos para contar stacking
const CTL_FLOOR           = 2.5;             // piso de CTL em SFU/dia
const DELOAD_THRESHOLD    = 1.30;            // ACWR >= 1.30 (130%)
const DELOAD_MIN_DAYS     = 3;
const DELOAD_SUGGESTED_PCT = 45;
const OVERREACH_THRESHOLD = -0.30;           // TSB <= -30%
const REST_TARGET_PCT     = 0.90;            // alvo de ATL/CTL para "descansado"
const TAU_ATL_BASE_DAYS   = 7;
const TAU_CTL_DAYS        = 42;
const TAU_ATL_FALLBACK_DAYS = 7;

export const NEURAL_KNEE   = 0.85;
export const OTHER_INT_CAP = 0.95;

// Mapeia nome de exercício para lift key; respeita override global nos testes
function _lkOf(name) {
  if (typeof globalThis.liftKeyForExerciseName === 'function') {
    return globalThis.liftKeyForExerciseName(name || '') || '_other';
  }
  return _defaultLiftKey(name || '') || '_other';
}

function _localDayStart(ts) {
  const d = new Date(ts);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

// ── Fatores biomecânicos e axiais ─────────────
const _ECCENTRIC    = { agacha: 1.20, supino: 1.05, terra: 1.00 };
const _AXIAL_FACTOR = { terra: 1.50, agacha: 1.35, supino: 0.90 };

const _MUSCLE_OVERLAP = {
  terra:  { eretores: 1.0, gluteos: 0.8, isquio: 0.7, dorsais: 0.5 },
  agacha: { eretores: 0.6, gluteos: 0.9, isquio: 0.5, quadriceps: 1.0 },
  supino: { peitoral: 1.0, triceps: 0.8, deltoides: 0.6 },
};

const MOVEMENT_PATTERNS = {
  legs: {
    eccentric: 1.15, tlScale: 1.0, axial: 1.15,
    muscles: { gluteos: 0.8, quadriceps: 0.9, isquio: 0.7, eretores: 0.5 },
  },
  pull: {
    eccentric: 1.05, tlScale: 1.0, axial: 1.00,
    muscles: { dorsais: 1.0, biceps: 0.8, deltoides: 0.5 },
  },
  push: {
    eccentric: 1.05, tlScale: 1.0, axial: 0.90,
    muscles: { peitoral: 1.0, triceps: 0.8, deltoides: 0.6 },
  },
  core: {
    eccentric: 1.00, tlScale: 0.5, axial: 0.50,
    muscles: { core: 1.0, eretores: 0.4 },
  },
  iso_biceps: {
    eccentric: 1.00, tlScale: 0.45, axial: 0.35,
    muscles: { biceps: 1.0 },
  },
  iso_triceps: {
    eccentric: 1.00, tlScale: 0.45, axial: 0.35,
    muscles: { triceps: 1.0 },
  },
  iso_delts: {
    eccentric: 1.00, tlScale: 0.45, axial: 0.35,
    muscles: { deltoides: 1.0 },
  },
  iso_chest: {
    eccentric: 1.10, tlScale: 0.45, axial: 0.35,
    muscles: { peitoral: 1.0, deltoides: 0.4 },
  },
  isolation: {
    eccentric: 1.00, tlScale: 0.45, axial: 0.35,
    muscles: {},
  },
  cardio: {
    eccentric: 1.00, tlScale: 0.50, axial: 0.50,
    muscles: {},
  },
};

const _MUSCLE_META = {
  quadriceps: { label: 'Quadríceps', tauDays: 3.5, cap: 8.0 },
  gluteos:    { label: 'Glúteos',    tauDays: 3.5, cap: 8.0 },
  isquio:     { label: 'Isquios',    tauDays: 3.5, cap: 7.0 },
  eretores:   { label: 'Lombar',     tauDays: 4.0, cap: 7.0 },
  peitoral:   { label: 'Peitoral',   tauDays: 3.0, cap: 7.5 },
  dorsais:    { label: 'Dorsais',    tauDays: 3.0, cap: 8.0 },
  triceps:    { label: 'Tríceps',    tauDays: 2.0, cap: 6.5 },
  biceps:     { label: 'Bíceps',     tauDays: 2.0, cap: 6.0 },
  deltoides:  { label: 'Ombros',     tauDays: 2.0, cap: 6.5 },
  core:       { label: 'Core',       tauDays: 1.5, cap: 6.0 },
};

const _CANON_MUSCLE = {
  deltoid_ant:  'deltoides',
  deltoid_lat:  'deltoides',
  deltoid_post: 'deltoides',
  trapezio:     'dorsais',
};

const GROUP_TO_PATTERN = { push: 'push', pull: 'pull', legs: 'legs', core: 'core' };

const PATTERN_KEYWORDS = [
  ['agachamento','legs'],['squat','legs'],['leg press','legs'],['legpress','legs'],
  ['cadeira','legs'],['extensao','legs'],['flexora','legs'],['leg curl','legs'],
  ['stiff','legs'],['rdl','legs'],['avanco','legs'],['lunge','legs'],
  ['hack','legs'],['bulgaro','legs'],['hip thrust','legs'],['hipthrust','legs'],
  ['gluteo','legs'],['abdutora','legs'],['adutora','legs'],['panturrilha','legs'],
  ['calf','legs'],
  ['remada','pull'],['row','pull'],['puxada','pull'],['pulldown','pull'],
  ['pull up','pull'],['pullup','pull'],['barra fixa','pull'],['chin','pull'],
  ['facepull','pull'],['encolhimento','pull'],['shrug','pull'],
  ['terra','pull'],['deadlift','pull'],['trapezio','pull'],
  ['rosca','iso_biceps'],['curl','iso_biceps'],
  ['elevacao lateral','iso_delts'],['lateral raise','iso_delts'],
  ['elevacao frontal','iso_delts'],['front raise','iso_delts'],
  ['crucifixo','iso_chest'],['fly','iso_chest'],['voador','iso_chest'],
  ['crossover','iso_chest'],
  ['triceps','iso_triceps'],['tricep','iso_triceps'],
  ['supino','push'],['bench','push'],['desenvolvimento','push'],['overhead','push'],
  ['ohp','push'],['press','push'],['mergulho','push'],['dip','push'],
  ['prancha','core'],['plank','core'],['abdominal','core'],['crunch','core'],
  ['esteira','cardio'],['bike','cardio'],['spinning','cardio'],['eliptico','cardio'],
];

Object.keys(MOVEMENT_PATTERNS).forEach(function(p) {
  _MUSCLE_OVERLAP['_other:' + p] = MOVEMENT_PATTERNS[p].muscles;
});

function _normalizeStr(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
}

let _patternCache = {};
function _resolvePattern(name, group) {
  const fromGroup = GROUP_TO_PATTERN[group];
  const ck = fromGroup ? 'g:' + fromGroup : 'n:' + _normalizeStr(name);
  if (_patternCache[ck]) return _patternCache[ck];
  let pkey = fromGroup;
  if (!pkey) {
    const nk    = _normalizeStr(name);
    const found = PATTERN_KEYWORDS.find(function(pair) { return nk.includes(pair[0]); });
    pkey = found ? found[1] : 'isolation';
  }
  const entry = { key: pkey, pat: MOVEMENT_PATTERNS[pkey] };
  _patternCache[ck] = entry;
  return entry;
}
export function _patternOf(name, group)    { return _resolvePattern(name, group).pat; }
export function _patternKeyOf(name, group) { return _resolvePattern(name, group).key; }

function _lkFull(lk, name, group) {
  return lk !== '_other' ? lk : '_other:' + _patternKeyOf(name, group);
}

function _patOfLkf(lkf) {
  if (lkf.indexOf('_other:') === 0) return MOVEMENT_PATTERNS[lkf.slice(7)] || MOVEMENT_PATTERNS.isolation;
  const cl = customLifts.find(function(c) { return c.id === lkf; });
  return cl ? _patternOf(cl.name) : null;
}

function _eccentricOf(lkf) {
  if (_ECCENTRIC[lkf]) return _ECCENTRIC[lkf];
  const pat = _patOfLkf(lkf);
  return (pat && pat.eccentric) || 1.0;
}

function _tlScaleOf(lkf) {
  if (lkf.indexOf('_other:') !== 0) return 1.0;
  return _patOfLkf(lkf).tlScale || 1.0;
}

function _axialFactorOf(lkf) {
  if (_AXIAL_FACTOR[lkf]) return _AXIAL_FACTOR[lkf];
  const pat = _patOfLkf(lkf);
  return (pat && pat.axial) || 1.0;
}

let _customOverlapLen = -1;
function _ensureCustomOverlap() {
  if (_customOverlapLen === customLifts.length) return;
  _customOverlapLen = customLifts.length;
  _fatigaCacheVer++;
  customLifts.forEach(function(cl) {
    if (!_MUSCLE_OVERLAP[cl.id]) {
      const pat = _patternKeyOf(cl.name);
      _MUSCLE_OVERLAP[cl.id] = (MOVEMENT_PATTERNS[pat] || MOVEMENT_PATTERNS.isolation).muscles;
    }
  });
}

// ── Cache de pseudo-1RM & dados ───────────────
let _pseudoRM       = {};
let _pseudoRMKey    = '';
let _pseudoDataHash = NaN;
let _fatigaCacheVer = 0;
const _fatigaCache  = new Map();

function _pseudoRMHash() {
  let h = 2166136261;
  function mix(v) {
    h = Math.imul(h ^ ((v | 0) & 0xffff), 16777619);
    h = Math.imul(h ^ (((v | 0) >>> 16) & 0xffff), 16777619);
  }
  function mixSets(sets) {
    (sets || []).forEach(function(st) {
      mix(Math.round((+st.kg || 0) * 10));
      mix(Math.round(+st.reps || 0));
      const rpeVal = st.realRpe != null ? +st.realRpe : (st.rpe != null ? +st.rpe : -1);
      mix(Math.round(rpeVal * 10));
    });
  }
  workoutLog.forEach(function(s) {
    mix(Math.round((s.startedAt || 0) / 1000));
    (s.exercises || []).forEach(function(ex) { mixSets(ex.sets); });
  });
  rpeBlocks.forEach(function(blk) {
    (blk.execHistory || []).forEach(function(exec) {
      mix(Math.round((exec.date || 0) / 1000));
      (exec.exercises || []).forEach(function(ex) { mixSets(ex.sets); });
    });
  });
  periodLog.forEach(function(e) {
    mix(Math.round((e.ts || 0) / 1000));
    mix(Math.round((+e.vol || 0) * 10));
    mix(Math.round((+e.pct || 0) * 1000));
  });
  if (Array.isArray(cardioExtra)) {
    cardioExtra.forEach(function(c) {
      mix(Math.round(+c.t || 0));
      const d = c.d ? String(c.d) : '';
      for (let i = 0; i < d.length; i++) mix(d.charCodeAt(i));
    });
  }
  return h >>> 0;
}

function _ensurePseudoRM(refTime) {
  const evalNow  = refTime !== undefined ? refTime : Date.now();
  const dataHash = _pseudoRMHash();
  if (dataHash !== _pseudoDataHash) {
    _pseudoDataHash = dataHash;
    _fatigaCacheVer++;
  }
  const key = dataHash + '|' + _localDayStart(evalNow);
  if (key === _pseudoRMKey) return;
  _pseudoRMKey = key;
  _pseudoRM = {};

  function _updatePseudo(name, kg, reps, ts) {
    if (!kg || !reps || _lkOf(name) !== '_other') return;
    if (ts && ts > evalNow) return;
    const est    = kg * (1 + reps / 30);
    const age    = Math.max(0, evalNow - (ts || evalNow));
    const weight = Math.exp(-age / (90 * DAY_MS));
    if (!_pseudoRM[name] || est * weight > _pseudoRM[name].val * _pseudoRM[name].w) {
      _pseudoRM[name] = { val: est, w: weight };
    }
  }
  workoutLog.forEach(function(s) {
    (s.exercises || []).forEach(function(ex) {
      if (!ex || !ex.sets) return;
      ex.sets.forEach(function(set) { _updatePseudo(ex.name, +set.kg, +set.reps, s.startedAt); });
    });
  });
  rpeBlocks.forEach(function(blk) {
    (blk.execHistory || []).forEach(function(exec) {
      (exec.exercises || []).forEach(function(ex) {
        if (!ex || !ex.sets) return;
        ex.sets.forEach(function(set) { _updatePseudo(ex.name, +set.kg, +set.reps, exec.date); });
      });
    });
  });
}

// ── Perfil de recuperação ──────────────────────
const _recoveryProfile = { age: 28, trainingYears: 3 };
globalThis.recoveryProfile = _recoveryProfile;

let _recovMultVal = null, _recovMultStamp = 0;
export function invalidateRecoveryCache() {
  _recovMultVal   = null;
  _recovMultStamp = 0;
  _fatigaCacheVer++;
}

function _recoveryMult() {
  const now = Date.now();
  if (_recovMultVal !== null && now - _recovMultStamp < 60000) return _recovMultVal;
  const ageRaw = parseFloat((g('user-age') || {}).value);
  const expRaw = parseFloat((g('user-exp') || {}).value);
  const age = isNaN(ageRaw) || ageRaw <= 0 ? (_recoveryProfile.age || 28) : ageRaw;
  const exp = isNaN(expRaw)               ? (_recoveryProfile.trainingYears || 3) : expRaw;
  const next = (age < 30 ? 1.0 : age < 40 ? 1.10 : 1.20) * (exp > 5 ? 0.90 : 1.0);
  if (_recovMultVal !== null && next !== _recovMultVal) _fatigaCacheVer++;
  _recovMultVal   = next;
  _recovMultStamp = now;
  return _recovMultVal;
}

export function resetFadigaCaches() {
  _pseudoRM        = {};
  _pseudoRMKey     = '';
  _pseudoDataHash  = NaN;
  _fatigaCache.clear();
  _fatigaCacheVer++;
  _recovMultVal    = null;
  _recovMultStamp  = 0;
  _patternCache    = {};
  _customOverlapLen = -1;
}

// ── Métricas de esforço / RIR ─────────────────
const _EF_JOIN = Math.exp(-0.2);
export function effortFactor(intensity) {
  if (intensity <= 0) return 0;
  if (intensity < 0.55) return Math.pow(intensity / 0.55, 2) * _EF_JOIN;
  return Math.exp(2 * (intensity - 0.65));
}

export function intensityFromSet(kg, reps, rm) {
  if (!kg || !reps || !rm) return 0;
  const est1RM = kg * (1 + reps / 30);
  return Math.min(est1RM / rm, 1.0);
}

/**
 * Estima RIR (0..10) a partir do RPE real informado ou da tabela RPE × %1RM.
 */
export function estimateSetRIR(kg, reps, rm, realRpe) {
  if (realRpe != null && realRpe !== '' && isFinite(+realRpe) && +realRpe >= 1 && +realRpe <= 10) {
    return Math.max(0, 10 - (+realRpe));
  }
  if (!(rm > 0 && kg > 0 && reps > 0)) return 2.5;
  const pct1RM = kg / rm;
  const col    = Math.min(Math.max(Math.round(reps), 1), 15) - 1;

  if (pct1RM >= RPE_TABLE[10][col]) return 0;

  for (let i = 0; i < RPE_ROWS.length - 1; i++) {
    const hiRpe = RPE_ROWS[i];
    const loRpe = RPE_ROWS[i + 1];
    const hiPct = RPE_TABLE[hiRpe][col];
    const loPct = RPE_TABLE[loRpe][col];
    if (pct1RM >= loPct) {
      const span = hiPct - loPct;
      const frac = span > 0 ? (pct1RM - loPct) / span : 0;
      const estRpe = loRpe + frac * (hiRpe - loRpe);
      return Math.max(0, 10 - estRpe);
    }
  }
  const minPct = RPE_TABLE[3][col];
  return Math.min(10, 7 + (minPct - pct1RM) / 0.03);
}

const _RIR_CURVE = [
  [0, 1.15], [1, 0.95], [2, 0.80], [3, 0.65],
  [4, 0.48], [5, 0.30], [7, 0.12], [10, 0.08],
];

/**
 * Custo de fadiga não-linear pela proximidade da falha (RIR 0..10).
 */
export function rirFatigueFactor(rir) {
  const x = Math.max(0, Math.min(10, +rir || 0));
  for (let i = 0; i < _RIR_CURVE.length - 1; i++) {
    const x0 = _RIR_CURVE[i][0], y0 = _RIR_CURVE[i][1];
    const x1 = _RIR_CURVE[i + 1][0], y1 = _RIR_CURVE[i + 1][1];
    if (x <= x1) {
      return y0 + ((x - x0) / (x1 - x0)) * (y1 - y0);
    }
  }
  return _RIR_CURVE[_RIR_CURVE.length - 1][1];
}

function _setStress(lk, lkf, kg, reps, rm, realRpe, name, bilateral, sdMult) {
  let pct1RM, rir;
  if (lk !== '_other') {
    pct1RM = rm > 0 ? kg / rm : 0.75;
    rir    = estimateSetRIR(kg, reps, rm, realRpe);
  } else {
    const stored = _pseudoRM[name];
    const hasRpe = realRpe != null && realRpe !== '' && isFinite(+realRpe) && +realRpe >= 1 && +realRpe <= 10;
    if (stored && stored.val > 0) {
      pct1RM = Math.min(kg / stored.val, OTHER_INT_CAP);
      if (hasRpe) {
        rir = Math.max(0, 10 - (+realRpe));
      } else {
        rir = Math.max(0.5, estimateSetRIR(pct1RM * stored.val, reps, stored.val, null));
      }
    } else {
      rir    = hasRpe ? Math.max(0, 10 - (+realRpe)) : 2.5;
      pct1RM = Math.min(OTHER_INT_CAP, 1 / (1 + (reps + rir) / 30));
    }
  }

  const localLoad = rirFatigueFactor(rir) * _eccentricOf(lkf) * _tlScaleOf(lkf) * (bilateral ? 2 : 1);
  if (!isFinite(localLoad) || localLoad <= 0) return null;

  const neuralMult = pct1RM > NEURAL_KNEE
    ? 1 + 0.65 * Math.pow((Math.min(pct1RM, 1.05) - NEURAL_KNEE) / (1.0 - NEURAL_KNEE), 2)
    : 1.0;

  const sysLoad = localLoad * _axialFactorOf(lkf) * neuralMult * sdMult;
  return { localLoad, sysLoad };
}

function _recoverPeriodReps(entry) {
  if (entry.reps && +entry.reps > 0) return +entry.reps;
  const wk = periodBase && periodBase[entry.weekIdx];
  if (wk && wk.series && entry.cbKey != null) {
    let idx = 0;
    for (let si = 0; si < wk.series.length; si++) {
      const s = wk.series[si];
      const m = String(s.r || '').match(/^(\d+)x(\d+)$/);
      const cnt = m ? parseInt(m[1], 10) : 1;
      const reps = m ? parseInt(m[2], 10) : (parseInt(s.r, 10) || 5);
      if (entry.cbKey >= idx && entry.cbKey < idx + cnt) return reps;
      idx += cnt;
    }
  }
  return 5;
}

// ── Núcleo: EWMA sistêmico + fadiga local por músculo ──
export function getFatigaRaw(refTime) {
  const t = refTime !== undefined ? refTime : Date.now();
  _ensurePseudoRM(t);

  if (refTime !== undefined) {
    const cacheKey = _localDayStart(t) + ':' + _fatigaCacheVer;
    if (_fatigaCache.has(cacheKey)) return _fatigaCache.get(cacheKey);
    const result = _computeFatiga(t);
    _fatigaCache.set(cacheKey, result);
    if (_fatigaCache.size > 30) _fatigaCache.delete(_fatigaCache.keys().next().value);
    return result;
  }
  return _computeFatiga(t);
}

function _computeFatiga(t) {
  _ensureCustomOverlap();

  const oneRMs = {
    supino: parseFloat((g('rm-supino') || {}).value) || BASE_SUP,
    agacha: parseFloat((g('rm-agacha') || {}).value) || BASE_AGA,
    terra:  parseFloat((g('rm-terra')  || {}).value) || BASE_TER,
  };
  customLifts.forEach(function(cl) { oneRMs[cl.id] = cl.rm || 1; });
  function rmFor(lk) { return oneRMs[lk] || 100; }

  // ── 1. Mapeia sessões reais para stacking (>= 3h) e deduplicação do periodLog ──
  const realSessionsByDay = {};
  const loggedDayLift     = new Set();

  function _registerSession(ts, exercises) {
    if (!ts || ts > t) return;
    const ds = _localDayStart(ts);
    (realSessionsByDay[ds] = realSessionsByDay[ds] || []).push(ts);
    (exercises || []).forEach(function(ex) {
      if (!ex || !ex.sets || !ex.sets.length) return;
      const lk = _lkOf(ex.name);
      if (lk !== '_other') loggedDayLift.add(ds + '|' + lk);
    });
  }

  workoutLog.forEach(function(s) { _registerSession(s.startedAt, s.exercises); });
  rpeBlocks.forEach(function(blk) {
    (blk.execHistory || []).forEach(function(exec) { _registerSession(exec.date, exec.exercises); });
  });

  Object.keys(realSessionsByDay).forEach(function(ds) {
    realSessionsByDay[ds].sort(function(a, b) { return a - b; });
  });

  function _sdMultFor(ts) {
    const ds  = _localDayStart(ts);
    const arr = realSessionsByDay[ds];
    if (!arr || arr.length < 2) return 1.0;
    return (ts - arr[0] >= SESSION_GAP_MS) ? 1.15 : 1.0;
  }

  // ── 2. Acumula carga sistêmica por dia e fadiga muscular local decaída ──
  const daySysLoad   = {};
  const muscleRaw    = {};
  Object.keys(_MUSCLE_META).forEach(function(m) { muscleRaw[m] = 0; });

  const recovMult    = _recoveryMult();
  const refDay       = _localDayStart(t);
  let earliestDay    = refDay;
  const trainingDays42 = new Set();
  const win42Start   = refDay - 41 * DAY_MS;

  function _addMuscleLoad(lkf, localLoad, elapsedMs) {
    if (elapsedMs < 0) return;
    const mMap = _MUSCLE_OVERLAP[lkf];
    if (!mMap) return;
    const canonWeights = {};
    Object.keys(mMap).forEach(function(m) {
      const cm = _CANON_MUSCLE[m] || m;
      if (!_MUSCLE_META[cm]) return;
      const w = mMap[m];
      if (!canonWeights[cm] || w > canonWeights[cm]) canonWeights[cm] = w;
    });
    Object.keys(canonWeights).forEach(function(cm) {
      const meta   = _MUSCLE_META[cm];
      const tauMs  = meta.tauDays * DAY_MS * recovMult;
      const decay  = Math.exp(-elapsedMs / tauMs);
      if (decay >= 0.005) {
        muscleRaw[cm] += localLoad * canonWeights[cm] * decay;
      }
    });
  }

  function _recordDayLoad(ts, sysLoad) {
    const ds = _localDayStart(ts);
    daySysLoad[ds] = (daySysLoad[ds] || 0) + sysLoad;
    if (ds < earliestDay) earliestDay = ds;
    if (ds >= win42Start && ds <= refDay) trainingDays42.add(ds);
  }

  // Fonte A: workoutLog
  workoutLog.forEach(function(s) {
    if (!s.startedAt || s.startedAt > t || !s.exercises) return;
    const elapsed = t - s.startedAt;
    const sdMult  = _sdMultFor(s.startedAt);
    s.exercises.forEach(function(ex) {
      if (!ex || !ex.sets) return;
      const lk  = _lkOf(ex.name);
      const lkf = _lkFull(lk, ex.name, ex.group);
      const rm  = rmFor(lk);
      ex.sets.forEach(function(set) {
        const kg = +set.kg || 0, reps = +set.reps || 0;
        if (!kg || !reps) return;
        const rpe = set.realRpe != null ? set.realRpe : set.rpe;
        const st  = _setStress(lk, lkf, kg, reps, rm, rpe, ex.name, ex.bilateral, sdMult);
        if (!st) return;
        _recordDayLoad(s.startedAt, st.sysLoad);
        _addMuscleLoad(lkf, st.localLoad, elapsed);
      });
    });
  });

  // Fonte B: rpeBlocks.execHistory
  rpeBlocks.forEach(function(blk) {
    (blk.execHistory || []).forEach(function(exec) {
      if (!exec.date || exec.date > t || !exec.exercises) return;
      const elapsed = t - exec.date;
      const sdMult  = _sdMultFor(exec.date);
      exec.exercises.forEach(function(ex) {
        if (!ex || !ex.sets) return;
        const lk  = _lkOf(ex.name);
        const lkf = _lkFull(lk, ex.name, ex.group);
        const rm  = +ex.rmAfter || +ex.rmBefore || rmFor(lk);
        ex.sets.forEach(function(set) {
          const kg = +set.kg || 0, reps = +set.reps || 0;
          if (!kg || !reps) return;
          const rpe = set.realRpe != null ? set.realRpe : set.targetRpe;
          const st  = _setStress(lk, lkf, kg, reps, rm, rpe, ex.name, ex.bilateral, sdMult);
          if (!st) return;
          _recordDayLoad(exec.date, st.sysLoad);
          _addMuscleLoad(lkf, st.localLoad, elapsed);
        });
      });
    });
  });

  // Fonte C: periodLog (deduplicado quando já há treino real para o mesmo lift no dia)
  periodLog.forEach(function(e) {
    if (!e.ts || e.ts > t || !e.vol || !e.liftKey) return;
    const ds = _localDayStart(e.ts);
    if (loggedDayLift.has(ds + '|' + e.liftKey)) return;
    const lk   = e.liftKey;
    const rm   = rmFor(lk);
    const pct  = +e.pct || 0.75;
    const reps = _recoverPeriodReps(e);
    const kg   = pct * rm;
    const st   = _setStress(lk, lk, kg, reps, rm, null, lk, false, 1.0);
    if (!st) return;
    _recordDayLoad(e.ts, st.sysLoad);
    _addMuscleLoad(lk, st.localLoad, t - e.ts);
  });

  // Fonte D: cardioExtra (sistêmico + leve componente local em pernas para corrida/bike/elíptico)
  if (Array.isArray(cardioExtra)) {
    cardioExtra.forEach(function(c) {
      if (!c || !c.d || !(c.t > 0)) return;
      const dt = parseCardioDate(c.d);
      if (!(dt instanceof Date) || isNaN(dt.getTime())) return;
      const ts = dt.getTime();
      if (ts > t) return;
      const mins    = Math.min(Math.max(+c.t || 0, 0), 180);
      const sysLoad = mins * 0.04;
      _recordDayLoad(ts, sysLoad);
      if (c.type === 'corrida' || c.type === 'bike' || c.type === 'eliptico') {
        _addMuscleLoad('_other:legs', sysLoad * 0.25, t - ts);
      }
    });
  }

  // ── 3. Recorrência EWMA diária até refDay ──
  // Ganho e decaimento usam o mesmo τ (EWMA normalizado): com carga constante
  // ATL → CTL para qualquer perfil. O perfil de recuperação só alonga o τ, ou
  // seja, a fadiga aguda demora mais a dissipar após blocos pesados.
  const tauAtlDays = TAU_ATL_BASE_DAYS * recovMult;
  const dA         = Math.exp(-1 / tauAtlDays);
  const alphaA     = 1 - dA;
  const dC         = Math.exp(-1 / TAU_CTL_DAYS);
  const alphaC     = 1 - dC;

  const minStart   = refDay - 365 * DAY_MS;
  const startDay   = Math.max(minStart, Math.min(earliestDay, refDay - 180 * DAY_MS));
  const win90Start = refDay - 90 * DAY_MS;

  let atl = 0, ctl = 0, peakCtl90d = 0;
  for (let d = startDay; d <= refDay; d += DAY_MS) {
    const load = daySysLoad[d] || 0;
    atl = atl * dA + load * alphaA;
    ctl = ctl * dC + load * alphaC;
    if (d >= win90Start && ctl > peakCtl90d) peakCtl90d = ctl;
  }

  const ss    = Math.max(ctl, CTL_FLOOR);
  const ssCtl = Math.max(peakCtl90d, CTL_FLOOR);

  const muscleFatigue = {};
  Object.keys(_MUSCLE_META).forEach(function(cm) {
    const pct = Math.round((muscleRaw[cm] / _MUSCLE_META[cm].cap) * 100);
    muscleFatigue[cm] = Math.max(0, Math.min(100, pct));
  });

  const weeklyFreq = trainingDays42.size > 0
    ? Math.max(1, Math.min(7, trainingDays42.size / 6))
    : 4;

  return {
    fatigue:        atl,
    ctl:            ctl,
    acwr:           atl / ss,
    tsbPct:         ((ctl - atl) / ss) * 100,
    steadyState:    ss,
    steadyStateCTL: ssCtl,
    tauAtlDays:     tauAtlDays,
    weeklyFreq:     weeklyFreq,
    muscleFatigue:  muscleFatigue,
  };
}

export function calcFadiga() {
  const r = getFatigaRaw();
  return Math.round((r.fatigue / r.steadyState) * 100);
}

// Verifica se ACWR (ATL/CTL) esteve >= 130% por >= 3 dias consecutivos
export function checkDeload() {
  const now = Date.now();
  let days  = 0;
  for (let d = 0; d < 7; d++) {
    const r = getFatigaRaw(now - d * DAY_MS);
    if (r.fatigue >= DELOAD_THRESHOLD * r.steadyState) days++;
    else break;
  }
  const cur = getFatigaRaw();
  return {
    needed:       days >= DELOAD_MIN_DAYS,
    days:         days,
    atlPct:       Math.round((cur.fatigue / cur.steadyState) * 100),
    suggestedPct: DELOAD_SUGGESTED_PCT,
  };
}

// Verifica se TSB esteve abaixo de -30% por >= 3 dias consecutivos
export function checkOverreaching() {
  const now = Date.now();
  let days  = 0;
  for (let d = 0; d < 14; d++) {
    const r = getFatigaRaw(now - d * DAY_MS);
    if (r.tsbPct / 100 < OVERREACH_THRESHOLD) days++;
    else break;
  }
  const cur = getFatigaRaw();
  return { needed: days >= DELOAD_MIN_DAYS, days: days, tsbPct: Math.round(cur.tsbPct) };
}

// Simula decaimento puro diário para estimar dias de descanso até ATL <= 90% CTL
export function calcRestDays() {
  const base = getFatigaRaw();
  if (base.fatigue <= REST_TARGET_PCT * base.steadyState) return 0;

  const tauA = Math.max(1, +base.tauAtlDays || TAU_ATL_FALLBACK_DAYS);
  const dA   = Math.exp(-1 / tauA);
  const dC   = Math.exp(-1 / TAU_CTL_DAYS);

  let atl = base.fatigue;
  let ctl = base.ctl;
  for (let day = 1; day <= 60; day++) {
    atl *= dA;
    ctl *= dC;
    const ss = Math.max(ctl, CTL_FLOOR);
    if (atl <= REST_TARGET_PCT * ss) return day;
  }
  return 60;
}
globalThis.calcRestDays = calcRestDays;

function _renderMusclePanel(muscleFatigue) {
  const panel = document.getElementById('ftgMusclePanel');
  if (!panel || !muscleFatigue) return;
  const entries = Object.keys(_MUSCLE_META)
    .map(function(k) { return { key: k, label: _MUSCLE_META[k].label, pct: muscleFatigue[k] || 0 }; })
    .filter(function(e) { return e.pct > 0; })
    .sort(function(a, b) { return b.pct - a.pct; });

  if (!entries.length) {
    panel.innerHTML = '<div class="ftg-m-title">Fadiga Local</div>'
      + '<div class="ftg-m-empty">Todos os grupos musculares recuperados</div>';
    return;
  }
  panel.innerHTML = '<div class="ftg-m-title">Fadiga Local por Músculo</div>'
    + entries.slice(0, 6).map(function(e) {
      const col = e.pct >= 75 ? '#ff5555' : e.pct >= 45 ? '#ffb534' : '#c9ff3a';
      return '<div class="ftg-m-row">'
        + '<span class="ftg-m-lbl">' + e.label + '</span>'
        + '<div class="ftg-m-track"><div class="ftg-m-fill" style="width:' + e.pct + '%;background:' + col + ';"></div></div>'
        + '<span class="ftg-m-val" style="color:' + col + ';">' + e.pct + '%</span>'
        + '</div>';
    }).join('');
}

export function updateFadigaBar() {
  let r;
  try {
    r = getFatigaRaw();
  } catch (e) {
    console.error('[Fadiga] getFatigaRaw():', e);
    const ev = document.getElementById('ftgAtlVal');
    if (ev) { ev.textContent = 'ERR'; ev.style.color = '#ff5555'; }
    return;
  }

  const ss_atl = r.steadyState;
  const ss_ctl = r.steadyStateCTL || r.steadyState;
  const atl = isFinite(r.fatigue / ss_atl) ? Math.round(r.fatigue / ss_atl * 100) : 0;
  const ctl = isFinite(r.ctl     / ss_ctl) ? Math.round(r.ctl     / ss_ctl * 100) : 0;
  const tsb = Math.round(r.tsbPct);

  const atlBar = document.getElementById('ftgAtlBar');
  const atlVal = document.getElementById('ftgAtlVal');
  const ctlBar = document.getElementById('ftgCtlBar');
  const ctlVal = document.getElementById('ftgCtlVal');
  const tsbBar = document.getElementById('ftgTsbBar');
  const tsbVal = document.getElementById('ftgTsbVal');

  if (atlBar) {
    atlBar.style.width      = Math.min(100, atl) + '%';
    atlBar.style.background = atl < 105 ? '#c9ff3a' : atl < 130 ? '#ffb534' : '#ff5555';
  }
  if (atlVal) {
    atlVal.textContent = atl + '%';
    atlVal.style.color = atl < 105 ? '' : atl < 130 ? '#ffb534' : '#ff5555';
  }
  if (ctlBar) ctlBar.style.width = Math.min(100, ctl) + '%';
  if (ctlVal) { ctlVal.textContent = ctl + '%'; ctlVal.style.color = ''; }
  if (tsbBar) {
    tsbBar.style.width      = Math.min(100, Math.abs(tsb)) + '%';
    tsbBar.style.background = tsb >= 0 ? '#c9ff3a' : '#ff5555';
  }
  if (tsbVal) {
    tsbVal.textContent = (tsb >= 0 ? '+' : '') + tsb + '%';
    tsbVal.style.color = tsb > 10 ? '#c9ff3a' : tsb < -10 ? '#ffb534' : '';
  }

  _renderMusclePanel(r.muscleFatigue);
}
globalThis.updateFadigaBar = updateFadigaBar;

// ── Projeção de forma: TSB futuro ─────────────────────────────────────────────
// Definição única de TSB% (mesma de getFatigaRaw().tsbPct): (CTL − ATL) / max(CTL, piso)
function _tsbPctOf(ctl, atl) {
  return ((ctl - atl) / Math.max(ctl, CTL_FLOOR)) * 100;
}

export function calcTSBProjection(curState, weeklyFreq, loadPct, horizonDays) {
  horizonDays = horizonDays || 60;
  weeklyFreq  = Math.max(0, Math.min(7, weeklyFreq != null ? +weeklyFreq : 4));
  loadPct     = Math.max(0, loadPct != null ? +loadPct : 1.0);

  const cur     = curState;
  const ss      = cur.steadyState    || 1;
  const ssCtl   = cur.steadyStateCTL || 1;
  const tauA    = Math.max(1, +cur.tauAtlDays || TAU_ATL_FALLBACK_DAYS);
  const dA      = Math.exp(-1 / tauA);
  const dC      = Math.exp(-1 / TAU_CTL_DAYS);
  const refFreq = Math.max(1, Math.min(7, +cur.weeklyFreq || 4));

  // Cada sessão injeta carga escalada por 7/refFreq para que manter a frequência
  // habitual a 100% de carga sustente o steady-state sem queda artificial de 4/7.
  // A mesma carga alimenta ATL e CTL — é a mesma série diária do modelo real.
  const sessionLoad = ss * (7 / refFreq) * loadPct;

  let atlRaw = cur.fatigue;
  let ctlRaw = cur.ctl;
  const out  = [];
  for (let d = 1; d <= horizonDays; d++) {
    const isTrainDay = Math.floor(d * weeklyFreq / 7) > Math.floor((d - 1) * weeklyFreq / 7);
    const add = isTrainDay ? sessionLoad : 0;
    atlRaw = atlRaw * dA + add * (1 - dA);
    ctlRaw = ctlRaw * dC + add * (1 - dC);
    out.push({
      day:  d,
      date: new Date(Date.now() + d * DAY_MS),
      tsb:  _tsbPctOf(ctlRaw, atlRaw),
      atl:  (atlRaw / ss)    * 100,
      ctl:  (ctlRaw / ssCtl) * 100,
    });
  }
  return out;
}

export function renderTSBChart(canvas, curState, weeklyFreq, loadPct, compDate) {
  if (!canvas || !curState) return null;
  const rect = canvas.getBoundingClientRect();
  const W  = Math.max(rect.width || (canvas.offsetWidth || 280), 200);
  const H  = 130;
  canvas.width  = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) { console.error('[TSBChart] getContext retornou null'); return null; }

  const data    = calcTSBProjection(curState, weeklyFreq, loadPct, 60);
  const TSB_LO  = 5, TSB_HI = 25;
  const PL = 28, PR = 6, PT = 10, PB = 18;
  const cW = W - PL - PR, cH = H - PT - PB;

  const curTsb = isFinite(curState.tsbPct) ? curState.tsbPct
    : (isFinite(curState.ctl) && isFinite(curState.fatigue) ? _tsbPctOf(curState.ctl, curState.fatigue) : 0);

  const vals = data.map(function(p) { return p.tsb; });
  const minV = Math.min(curTsb - 3, -5, Math.min.apply(null, vals));
  const maxV = Math.max(curTsb + 3, 30, Math.max.apply(null, vals));
  const rng  = maxV - minV || 1;

  function xOf(day) { return PL + (day / 60) * cW; }
  function yOf(v)   { return PT + (1 - (v - minV) / rng) * cH; }

  ctx.clearRect(0, 0, W, H);

  const yHi = yOf(TSB_HI), yLo = yOf(TSB_LO);
  ctx.fillStyle = 'rgba(201,255,58,0.09)';
  ctx.fillRect(PL, yHi, cW, yLo - yHi);
  ctx.strokeStyle = 'rgba(201,255,58,0.20)';
  ctx.lineWidth = 1;
  ctx.setLineDash([3, 4]);
  ctx.beginPath(); ctx.moveTo(PL, yHi); ctx.lineTo(PL + cW, yHi); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(PL, yLo); ctx.lineTo(PL + cW, yLo); ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = 'rgba(201,255,58,0.35)';
  ctx.font = '8px monospace';
  ctx.textAlign = 'left';
  ctx.fillText('forma', PL + 3, yHi + 9);

  if (0 >= minV && 0 <= maxV) {
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 1;
    ctx.setLineDash([2, 4]);
    ctx.beginPath(); ctx.moveTo(PL, yOf(0)); ctx.lineTo(PL + cW, yOf(0)); ctx.stroke();
    ctx.setLineDash([]);
  }

  if (compDate) {
    var dComp = Math.round((new Date(compDate) - Date.now()) / DAY_MS);
    if (dComp >= 1 && dComp <= 60) {
      var xC = xOf(dComp);
      ctx.strokeStyle = 'rgba(108,99,255,0.65)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 3]);
      ctx.beginPath(); ctx.moveTo(xC, PT); ctx.lineTo(xC, PT + cH); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(108,99,255,0.85)';
      ctx.font = '8px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('prova', xC, PT + 8);
    }
  }

  ctx.lineWidth = 2;
  var prevPt = { day: 0, tsb: curTsb };
  data.forEach(function(pt) {
    ctx.strokeStyle = (pt.tsb >= TSB_LO && pt.tsb <= TSB_HI) ? '#c9ff3a'
      : pt.tsb > TSB_HI ? '#ffb534' : '#ff5555';
    ctx.beginPath();
    ctx.moveTo(xOf(prevPt.day), yOf(prevPt.tsb));
    ctx.lineTo(xOf(pt.day), yOf(pt.tsb));
    ctx.stroke();
    prevPt = pt;
  });

  ctx.fillStyle = (curTsb >= TSB_LO && curTsb <= TSB_HI) ? '#c9ff3a'
    : curTsb > TSB_HI ? '#ffb534' : '#ff5555';
  ctx.beginPath();
  ctx.arc(xOf(0), yOf(curTsb), 3.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = 'rgba(255,255,255,0.28)';
  ctx.font = '8px monospace';
  ctx.textAlign = 'right';
  [-10, 0, 10, 20, 30].forEach(function(v) {
    if (v >= minV && v <= maxV) ctx.fillText((v > 0 ? '+' : '') + v, PL - 3, yOf(v) + 3);
  });

  ctx.textAlign = 'center';
  [7, 14, 21, 30, 45, 60].forEach(function(d) {
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    ctx.fillText(d + 'd', xOf(d), H - 4);
  });

  for (var i = 0; i < data.length; i++) {
    if (data[i].tsb >= TSB_LO && data[i].tsb <= TSB_HI) return data[i];
  }
  return null;
}

// Listeners de perfil de recuperação (idade / experiência)
if (typeof document !== 'undefined') {
  function _onProfileInput() {
    invalidateRecoveryCache();
    saveState();
    updateFadigaBar();
    if (typeof globalThis.updateDeloadBanner === 'function') globalThis.updateDeloadBanner();
    if (typeof globalThis.updateOverreachingBanner === 'function') globalThis.updateOverreachingBanner();
  }
  const ageEl = document.getElementById('user-age');
  const expEl = document.getElementById('user-exp');
  if (ageEl) ageEl.addEventListener('input', _onProfileInput);
  if (expEl) expEl.addEventListener('input', _onProfileInput);
}

// Popover ATL/CTL/TSB
(function () {
  if (typeof document === 'undefined') return;
  const btn = document.getElementById('fadigaHelpBtn');
  const pop = document.getElementById('fadigaHelpPop');
  if (!btn || !pop) return;
  btn.addEventListener('click', function (e) {
    e.stopPropagation();
    if (pop.classList.contains('on')) { pop.classList.remove('on'); return; }
    try { updateFadigaBar(); } catch (_err) {}
    const rc   = btn.getBoundingClientRect();
    const left = Math.min(rc.right - 280, window.innerWidth - 292);
    pop.style.top  = (rc.bottom + 8) + 'px';
    pop.style.left = Math.max(8, left) + 'px';
    pop.classList.add('on');
  });
  document.addEventListener('click', function () { pop.classList.remove('on'); });
  pop.addEventListener('click', function (e) { e.stopPropagation(); });
}());

// Popover MEV/MAV/MRV — fecha ao clicar fora
(function () {
  if (typeof document === 'undefined') return;
  const pop = document.getElementById('vmrvHelpPop');
  if (!pop) return;
  document.addEventListener('click', function () { pop.classList.remove('on'); });
  pop.addEventListener('click', function (e) { e.stopPropagation(); });
}());

// Popover projeção TSB — abre ao clicar na linha TSB da navbar
(function () {
  if (typeof document === 'undefined') return;
  const row = document.getElementById('ftgTsbRow');
  const pop = document.getElementById('tsbProjPop');
  if (!row || !pop) return;

  function _updateTsbProj() {
    const freqEl = document.getElementById('tsbProjFreqSlider');
    const loadEl = document.getElementById('tsbProjLoadSlider');
    const freqV  = document.getElementById('tsbProjFreqVal');
    const loadV  = document.getElementById('tsbProjLoadVal');
    const label  = document.getElementById('tsbProjLabel');
    const canvas = document.getElementById('tsbProjCanvas');
    if (!freqEl || !canvas) return;

    const freq = parseInt(freqEl.value, 10) || 4;
    const load = parseFloat(loadEl.value) / 100 || 1.0;
    if (freqV) freqV.textContent = freq;
    if (loadV) loadV.textContent = Math.round(load * 100);

    let cur;
    try { cur = getFatigaRaw(); } catch (e) { console.error('[TSBProj] getFatigaRaw:', e); return; }

    let first;
    try {
      first = renderTSBChart(canvas, cur, freq, load, null);
    } catch (e) {
      console.error('[TSBProj] renderTSBChart:', e);
      if (label) { label.textContent = 'Erro: ' + e.message; label.style.color = 'var(--red)'; }
      return;
    }

    if (!label) return;
    if (first) {
      const d = first.date;
      label.textContent = 'Forma ótima em ~' + first.day + 'd (' + d.getDate() + '/' + (d.getMonth() + 1) + ')';
      label.style.color = 'var(--lime)';
    } else {
      label.textContent = 'Reduza a carga ou descanse para atingir a zona ótima';
      label.style.color = 'var(--amber)';
    }
  }

  row.addEventListener('click', function (e) {
    e.stopPropagation();
    if (pop.classList.contains('on')) { pop.classList.remove('on'); return; }
    const rc   = row.getBoundingClientRect();
    const left = Math.min(rc.left, window.innerWidth - 340);
    pop.style.top  = (rc.bottom + 8) + 'px';
    pop.style.left = Math.max(8, left) + 'px';
    pop.classList.add('on');
    requestAnimationFrame(function() { requestAnimationFrame(_updateTsbProj); });
  });

  pop.addEventListener('click', function (e) { e.stopPropagation(); });
  document.addEventListener('click', function () { pop.classList.remove('on'); });
  pop.addEventListener('input', _updateTsbProj);
}());
