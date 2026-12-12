/**
 * Testes — fadiga.js (modelo híbrido EWMA sistêmico + fadiga local por músculo)
 *
 * O módulo lê estado vivo de workoutlog/rpe/state/cardio e o DOM dos RMs.
 * Cada cenário monta esse estado do zero e zera os memos com resetFadigaCaches().
 */

import {
  getFatigaRaw, calcFadiga, checkDeload, checkOverreaching, calcRestDays,
  calcTSBProjection, effortFactor, intensityFromSet, estimateSetRIR, rirFatigueFactor,
  _patternKeyOf, resetFadigaCaches, NEURAL_KNEE, OTHER_INT_CAP,
} from '../js/fadiga.js';
import { setWorkoutLog } from '../js/workoutlog.js';
import { setRpeBlocks } from '../js/rpe.js';
import { setPeriodLog, customLifts } from '../js/state.js';
import { setCardioExtra } from '../js/cardio.js';

const DAY = 86400000;

function installLiftKeys() {
  globalThis.liftKeyForExerciseName = function(name) {
    const n = String(name || '').toLowerCase();
    if (n.includes('supino')) return 'supino';
    if (n.includes('agacha')) return 'agacha';
    if (n.includes('terra'))  return 'terra';
    return null;
  };
}

function session(startedAt, exercises) {
  return { id: 's' + startedAt, date: '01/01/2026', dayIdx: 0, dayLabel: 'Segunda',
    startedAt, finishedAt: startedAt + 3600000, exercises };
}
function ex(name, sets, extra) {
  return Object.assign({ name, group: '', sets }, extra || {});
}
function sets(n, kg, reps, extra) {
  return Array.from({ length: n }, () => Object.assign({ kg, reps, completedAt: 0 }, extra || {}));
}

function reset() {
  setWorkoutLog([]);
  setRpeBlocks([]);
  setPeriodLog([]);
  setCardioExtra([]);
  customLifts.length = 0;
  document.getElementById('user-age').value = '28';
  document.getElementById('user-exp').value = '3';
  document.getElementById('rm-supino').value = '100';
  document.getElementById('rm-agacha').value = '140';
  document.getElementById('rm-terra').value  = '180';
  resetFadigaCaches();
}

beforeEach(() => { installLiftKeys(); reset(); });

// ─────────────────────────────────────────────────────────────────────────────
// effortFactor / intensityFromSet / estimateSetRIR / rirFatigueFactor
// ─────────────────────────────────────────────────────────────────────────────

describe('effortFactor()', () => {
  test('vale 1.0 na intensidade de referência (65% 1RM)', () => {
    expect(effortFactor(0.65)).toBeCloseTo(1.0, 10);
  });

  test('é contínua na junção dos dois ramos (55%)', () => {
    const left  = effortFactor(0.55 - 1e-9);
    const right = effortFactor(0.55 + 1e-9);
    expect(Math.abs(left - right)).toBeLessThan(1e-6);
  });

  test('cresce monotonicamente com a intensidade', () => {
    let prev = -1;
    for (let i = 0; i <= 1.0; i += 0.05) {
      const cur = effortFactor(i);
      expect(cur).toBeGreaterThan(prev);
      prev = cur;
    }
  });

  test('intensidade zero não custa nada', () => {
    expect(effortFactor(0)).toBe(0);
  });

  test('aquecimento leve custa bem menos que carga de trabalho', () => {
    expect(effortFactor(0.3)).toBeLessThan(effortFactor(0.65) * 0.35);
  });
});

describe('intensityFromSet()', () => {
  test('single no 1RM dá intensidade 1.0', () => {
    expect(intensityFromSet(100, 1, 100)).toBeCloseTo(1.0, 6);
  });

  test('mais reps no mesmo peso = intensidade efetiva maior', () => {
    expect(intensityFromSet(80, 8, 100)).toBeGreaterThan(intensityFromSet(80, 3, 100));
  });

  test('nunca passa de 1.0 mesmo acima do RM declarado', () => {
    expect(intensityFromSet(200, 10, 100)).toBe(1.0);
  });
});

describe('estimateSetRIR() e rirFatigueFactor()', () => {
  test('RPE real informado tem precedência sobre estimativa por %1RM', () => {
    expect(estimateSetRIR(80, 5, 100, 9)).toBeCloseTo(1, 5);
    expect(estimateSetRIR(80, 5, 100, 7)).toBeCloseTo(3, 5);
  });

  test('menor RIR (mais próximo da falha) gera maior custo de fadiga', () => {
    expect(rirFatigueFactor(0)).toBeGreaterThan(rirFatigueFactor(2));
    expect(rirFatigueFactor(2)).toBeGreaterThan(rirFatigueFactor(5));
  });
});

describe('rampa neural — invariante de alcance', () => {
  test('o cap de _other fica ACIMA do joelho neural', () => {
    expect(OTHER_INT_CAP).toBeGreaterThan(NEURAL_KNEE);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// _patternKeyOf — resolução de padrão
// ─────────────────────────────────────────────────────────────────────────────

describe('_patternKeyOf() — resolução de padrão', () => {
  test('o group gravado vence as keywords do nome', () => {
    expect(_patternKeyOf('Exercício Sem Nome Conhecido', 'legs')).toBe('legs');
    expect(_patternKeyOf('Exercício Sem Nome Conhecido', 'pull')).toBe('pull');
    expect(_patternKeyOf('Exercício Sem Nome Conhecido', 'push')).toBe('push');
  });

  test('group vazio cai nas keywords do nome', () => {
    expect(_patternKeyOf('Leg Press 45', '')).toBe('legs');
    expect(_patternKeyOf('Remada Curvada', '')).toBe('pull');
  });

  test('nome desconhecido e sem group vira isolation', () => {
    expect(_patternKeyOf('Zzzz Qualquer Coisa', '')).toBe('isolation');
  });

  test('isolados reconhecidos ganham padrão específico', () => {
    expect(_patternKeyOf('Rosca Direta', '')).toBe('iso_biceps');
    expect(_patternKeyOf('Tríceps Pulley', '')).toBe('iso_triceps');
    expect(_patternKeyOf('Elevação Lateral', '')).toBe('iso_delts');
    expect(_patternKeyOf('Crucifixo Inclinado', '')).toBe('iso_chest');
  });

  test('core não é classificado como cardio', () => {
    expect(_patternKeyOf('Prancha Isométrica', '')).toBe('core');
    expect(_patternKeyOf('Abdominal Infra', '')).toBe('core');
  });

  test('cardio de verdade continua cardio', () => {
    expect(_patternKeyOf('Esteira 20min', '')).toBe('cardio');
    expect(_patternKeyOf('Bike Ergométrica', '')).toBe('cardio');
  });

  test('acentos não atrapalham o casamento', () => {
    expect(_patternKeyOf('Agachamento Búlgaro', '')).toBe('legs');
    expect(_patternKeyOf('Elevação Frontal', '')).toBe('iso_delts');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// getFatigaRaw — contrato e monotonicidade
// ─────────────────────────────────────────────────────────────────────────────

describe('getFatigaRaw() — contrato', () => {
  test('histórico vazio não lança e devolve denominadores positivos', () => {
    const r = getFatigaRaw();
    expect(r.fatigue).toBe(0);
    expect(r.ctl).toBe(0);
    expect(r.steadyState).toBeGreaterThan(0);
    expect(r.steadyStateCTL).toBeGreaterThan(0);
    expect(r.muscleFatigue).toBeDefined();
  });

  test('devolve tauAtlDays utilizável', () => {
    const now = Date.now();
    setWorkoutLog([session(now - DAY, [ex('Supino Reto', sets(3, 80, 5))])]);
    resetFadigaCaches();
    const r = getFatigaRaw();
    expect(r.tauAtlDays).toBeGreaterThan(0);
    expect(Number.isFinite(r.tauAtlDays)).toBe(true);
  });

  test('mais volume gera mais fadiga', () => {
    const now = Date.now();
    setWorkoutLog([session(now - DAY, [ex('Supino Reto', sets(3, 80, 5))])]);
    resetFadigaCaches();
    const leve = getFatigaRaw().fatigue;

    setWorkoutLog([session(now - DAY, [ex('Supino Reto', sets(9, 80, 5))])]);
    resetFadigaCaches();
    expect(getFatigaRaw().fatigue).toBeGreaterThan(leve);
  });

  test('fadiga decai com o tempo decorrido', () => {
    const now = Date.now();
    setWorkoutLog([session(now - DAY, [ex('Supino Reto', sets(5, 85, 5))])]);
    resetFadigaCaches();
    const recente = getFatigaRaw().fatigue;

    setWorkoutLog([session(now - 20 * DAY, [ex('Supino Reto', sets(5, 85, 5))])]);
    resetFadigaCaches();
    expect(getFatigaRaw().fatigue).toBeLessThan(recente);
  });

  test('sessões no futuro não contam para o agora', () => {
    const now = Date.now();
    setWorkoutLog([session(now + 5 * DAY, [ex('Supino Reto', sets(5, 85, 5))])]);
    resetFadigaCaches();
    expect(getFatigaRaw(now).fatigue).toBe(0);
  });

  test('dados malformados não derrubam o cálculo', () => {
    const now = Date.now();
    setWorkoutLog([
      { id: 'a', startedAt: now - DAY, exercises: null },
      { id: 'b', startedAt: now - DAY, exercises: [{ name: 'X', sets: null }] },
      { id: 'c', startedAt: null, exercises: [ex('Y', sets(2, 10, 10))] },
      session(now - DAY, [ex('Supino Reto', [{ kg: NaN, reps: 5 }, { kg: 80, reps: 0 }])]),
    ]);
    resetFadigaCaches();
    expect(() => getFatigaRaw()).not.toThrow();
    expect(Number.isFinite(getFatigaRaw().fatigue)).toBe(true);
  });
});

describe('ex.group alimenta o modelo', () => {
  test('nome desconhecido com group legs pesa mais que sem group', () => {
    const now = Date.now();
    const nome = 'Maquina Importada XYZ';

    setWorkoutLog([session(now - DAY, [ex(nome, sets(4, 120, 8), { group: '' })])]);
    resetFadigaCaches();
    const semGrupo = getFatigaRaw().fatigue;

    setWorkoutLog([session(now - DAY, [ex(nome, sets(4, 120, 8), { group: 'legs' })])]);
    resetFadigaCaches();
    const comGrupo = getFatigaRaw().fatigue;

    expect(comGrupo).toBeGreaterThan(semGrupo * 2);
  });

  test('group core usa o padrão core sem quebrar', () => {
    const now = Date.now();
    setWorkoutLog([session(now - DAY, [ex('Coisa Estranha', sets(3, 20, 15), { group: 'core' })])]);
    resetFadigaCaches();
    expect(getFatigaRaw().fatigue).toBeGreaterThan(0);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Fadiga local por músculo e cross-fatigue real
// ─────────────────────────────────────────────────────────────────────────────

describe('fadiga local por músculo (muscleFatigue)', () => {
  test('Terra eleva lombar/glúteos/isquios mantendo peitoral zerado', () => {
    const now = Date.now();
    setWorkoutLog([session(now - DAY, [ex('Levantamento Terra', sets(5, 160, 3))])]);
    resetFadigaCaches();
    const mf = getFatigaRaw(now).muscleFatigue;
    expect(mf.eretores).toBeGreaterThan(0);
    expect(mf.gluteos).toBeGreaterThan(0);
    expect(mf.isquio).toBeGreaterThan(0);
    expect(mf.peitoral).toBe(0);
  });

  test('Supino eleva peitoral/tríceps mantendo quadríceps zerado', () => {
    const now = Date.now();
    setWorkoutLog([session(now - DAY, [ex('Supino Reto', sets(5, 85, 5))])]);
    resetFadigaCaches();
    const mf = getFatigaRaw(now).muscleFatigue;
    expect(mf.peitoral).toBeGreaterThan(0);
    expect(mf.triceps).toBeGreaterThan(0);
    expect(mf.quadriceps).toBe(0);
  });

  test('Rosca e Remada compartilham fadiga local no bíceps', () => {
    const now = Date.now();
    setWorkoutLog([session(now - DAY, [ex('Remada Curvada', sets(4, 70, 10))])]);
    resetFadigaCaches();
    const soRemada = getFatigaRaw(now).muscleFatigue.biceps;

    setWorkoutLog([session(now - DAY, [
      ex('Remada Curvada', sets(4, 70, 10)),
      ex('Rosca Direta', sets(4, 30, 10)),
    ])]);
    resetFadigaCaches();
    const juntos = getFatigaRaw(now).muscleFatigue.biceps;

    expect(juntos).toBeGreaterThan(soRemada);
  });

  test('cardio adiciona fadiga sistêmica sem fatigar peitoral', () => {
    const now = Date.now();
    const d = new Date(now - DAY);
    const dStr = String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0') + '/' + d.getFullYear();
    setCardioExtra([{ d: dStr, t: 60, type: 'corrida' }]);
    resetFadigaCaches();
    const r = getFatigaRaw(now);
    expect(r.fatigue).toBeGreaterThan(0);
    expect(r.muscleFatigue.peitoral).toBe(0);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Regressões do modelo EWMA (novos testes de correção)
// ─────────────────────────────────────────────────────────────────────────────

describe('regressões fisiológicas do modelo EWMA', () => {
  test('regime estável a 90% 1RM por 42d não dispara falso positivo de deload nem overreaching', () => {
    const now = Date.now();
    const log = [];
    for (let d = 56; d >= 1; d -= 2) {
      log.push(session(now - d * DAY, [
        ex('Supino Reto', sets(3, 90, 2)),
        ex('Agachamento Livre', sets(3, 126, 2)),
      ]));
    }
    setWorkoutLog(log);
    resetFadigaCaches();
    const r = getFatigaRaw(now);
    expect(r.acwr).toBeGreaterThan(0.8);
    expect(r.acwr).toBeLessThan(1.25);
    expect(Math.abs(r.tsbPct)).toBeLessThan(20);
    expect(checkDeload().needed).toBe(false);
    expect(checkOverreaching().needed).toBe(false);
  });

  test('15 reps @ 65% 1RM não dispara fadiga neural desproporcional frente a 3 reps @ 95% 1RM', () => {
    const now = Date.now();
    setWorkoutLog([session(now - DAY, [ex('Agachamento Livre', sets(1, 91, 15))])]); // 65% de 140
    resetFadigaCaches();
    const leveAltasReps = getFatigaRaw(now).fatigue;

    setWorkoutLog([session(now - DAY, [ex('Agachamento Livre', sets(1, 133, 3))])]); // 95% de 140
    resetFadigaCaches();
    const pesadoNeural = getFatigaRaw(now).fatigue;

    expect(pesadoNeural).toBeGreaterThan(leveAltasReps);
  });

  test('RPE real informado (workoutLog e rpeBlocks) modula a fadiga diretamente', () => {
    const now = Date.now();
    setWorkoutLog([session(now - DAY, [ex('Supino Reto', sets(4, 80, 5, { rpe: 6 }))])]);
    resetFadigaCaches();
    const fRpe6 = getFatigaRaw(now).fatigue;

    setWorkoutLog([session(now - DAY, [ex('Supino Reto', sets(4, 80, 5, { rpe: 10 }))])]);
    resetFadigaCaches();
    const fRpe10 = getFatigaRaw(now).fatigue;
    expect(fRpe10).toBeGreaterThan(fRpe6);

    setWorkoutLog([]);
    setRpeBlocks([{
      id: 'blk', name: 'Teste', exercises: [],
      execHistory: [{
        date: now - DAY,
        exercises: [{ name: 'Supino', rmAfter: 100, sets: [{ kg: 80, reps: 5, targetRpe: 8, realRpe: 9.5 }] }],
      }],
    }]);
    resetFadigaCaches();
    const fBlkHigh = getFatigaRaw(now).fatigue;

    setRpeBlocks([{
      id: 'blk', name: 'Teste', exercises: [],
      execHistory: [{
        date: now - DAY,
        exercises: [{ name: 'Supino', rmAfter: 100, sets: [{ kg: 80, reps: 5, targetRpe: 8, realRpe: 6 }] }],
      }],
    }]);
    resetFadigaCaches();
    const fBlkLow = getFatigaRaw(now).fatigue;
    expect(fBlkHigh).toBeGreaterThan(fBlkLow);
  });

  test('periodLog e workoutLog no mesmo dia/lift são deduplicados (sem dupla contagem)', () => {
    const now = Date.now();
    const ts = now - DAY;
    setWorkoutLog([session(ts, [ex('Supino Reto', sets(3, 80, 5))])]);
    resetFadigaCaches();
    const apenasLog = getFatigaRaw(now).fatigue;

    setPeriodLog([
      { liftKey: 'supino', weekIdx: 0, cbKey: 0, vol: 400, pct: 0.80, ts: ts + 60000 },
      { liftKey: 'supino', weekIdx: 0, cbKey: 1, vol: 400, pct: 0.80, ts: ts + 120000 },
    ]);
    resetFadigaCaches();
    const comPeriodMesmoDia = getFatigaRaw(now).fatigue;

    expect(comPeriodMesmoDia).toBeCloseTo(apenasLog, 6);
  });

  test('stacking intra-dia só aplica para sessões separadas por >= 3 horas', () => {
    const now = Date.now();
    const base = new Date(now - DAY);
    base.setHours(9, 0, 0, 0);
    const t1 = base.getTime();

    // Duas sessões com 30 min de diferença (mesmo treino dividido)
    setWorkoutLog([
      session(t1, [ex('Supino Reto', sets(3, 80, 5))]),
      session(t1 + 30 * 60000, [ex('Agachamento Livre', sets(3, 110, 5))]),
    ]);
    resetFadigaCaches();
    const mesmoTreino = getFatigaRaw(now).fatigue;

    // Duas sessões com 6 horas de diferença (treino duplo no dia)
    setWorkoutLog([
      session(t1, [ex('Supino Reto', sets(3, 80, 5))]),
      session(t1 + 6 * 3600000, [ex('Agachamento Livre', sets(3, 110, 5))]),
    ]);
    resetFadigaCaches();
    const treinoDuplo = getFatigaRaw(now).fatigue;

    expect(treinoDuplo).toBeGreaterThan(mesmoTreino);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Caches — invalidação e isolamento temporal
// ─────────────────────────────────────────────────────────────────────────────

describe('caches', () => {
  test('consulta histórica não enxerga séries posteriores a ela', () => {
    const now  = Date.now();
    const past = now - 10 * DAY;

    setWorkoutLog([session(now - 30 * DAY, [ex('Leg Press 45', sets(4, 100, 8))])]);
    resetFadigaCaches();
    const antes = getFatigaRaw(past).fatigue;

    setWorkoutLog([
      session(now - 30 * DAY, [ex('Leg Press 45', sets(4, 100, 8))]),
      session(now - 2 * DAY,  [ex('Leg Press 45', sets(10, 200, 8))]),
    ]);
    resetFadigaCaches();
    const depois = getFatigaRaw(past).fatigue;

    expect(depois).toBeCloseTo(antes, 6);
  });

  test('mudança nos dados invalida o memo por dia', () => {
    const now = Date.now();
    setWorkoutLog([session(now - DAY, [ex('Supino Reto', sets(3, 80, 5))])]);
    const a = getFatigaRaw(now).fatigue;

    setWorkoutLog([session(now - DAY, [ex('Supino Reto', sets(12, 95, 5))])]);
    const b = getFatigaRaw(now).fatigue;

    expect(b).toBeGreaterThan(a);
  });

  test('trocar kg e reps entre si muda o resultado (hash não colide)', () => {
    const now = Date.now();
    setWorkoutLog([session(now - DAY, [ex('Leg Press 45', [{ kg: 100, reps: 5 }])])]);
    const a = getFatigaRaw(now).fatigue;

    setWorkoutLog([session(now - DAY, [ex('Leg Press 45', [{ kg: 5, reps: 100 }])])]);
    const b = getFatigaRaw(now).fatigue;

    expect(a).not.toBeCloseTo(b, 6);
  });

  test('alterar o perfil de recuperação invalida o cache (mais velho dissipa fadiga mais devagar)', () => {
    const now = Date.now();
    const bloco = [];
    for (let d = 10; d < 24; d++) bloco.push(session(now - d * DAY, [ex('Supino Reto', sets(5, 85, 5))]));
    setWorkoutLog(bloco);
    resetFadigaCaches();
    const jovem = getFatigaRaw(now);

    document.getElementById('user-age').value = '50';
    resetFadigaCaches();
    const maisVelho = getFatigaRaw(now);

    expect(maisVelho.tauAtlDays).toBeGreaterThan(jovem.tauAtlDays);
    expect(maisVelho.fatigue).toBeGreaterThan(jovem.fatigue);
  });

  test.each([['28', '3'], ['35', '3'], ['50', '3'], ['25', '8']])(
    'carga constante leva ATL/CTL a ~1 para qualquer perfil (idade %s, exp %s)', (age, exp) => {
      const now = Date.now();
      const log = [];
      for (let d = 0; d < 240; d++) log.push(session(now - d * DAY, [ex('Supino Reto', sets(4, 80, 5))]));
      setWorkoutLog(log);
      document.getElementById('user-age').value = age;
      document.getElementById('user-exp').value = exp;
      resetFadigaCaches();
      const r = getFatigaRaw(now);
      expect(r.acwr).toBeGreaterThan(0.97);
      expect(r.acwr).toBeLessThan(1.03);
    });

  test('mesma consulta repetida é estável', () => {
    const now = Date.now();
    setWorkoutLog([session(now - DAY, [ex('Supino Reto', sets(4, 80, 5))])]);
    resetFadigaCaches();
    expect(getFatigaRaw(now).fatigue).toBe(getFatigaRaw(now).fatigue);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// calcFadiga / checkDeload / checkOverreaching / calcRestDays
// ─────────────────────────────────────────────────────────────────────────────

describe('indicadores derivados', () => {
  test('calcFadiga devolve percentual inteiro e finito', () => {
    const now = Date.now();
    setWorkoutLog([session(now - DAY, [ex('Supino Reto', sets(5, 85, 5))])]);
    resetFadigaCaches();
    const v = calcFadiga();
    expect(Number.isInteger(v)).toBe(true);
    expect(v).toBeGreaterThanOrEqual(0);
  });

  test('sem histórico não pede deload nem acusa overreaching', () => {
    expect(checkDeload().needed).toBe(false);
    expect(checkOverreaching().needed).toBe(false);
  });

  test('checkDeload expõe o contrato completo', () => {
    const d = checkDeload();
    expect(d).toHaveProperty('needed');
    expect(d).toHaveProperty('days');
    expect(d).toHaveProperty('atlPct');
    expect(d).toHaveProperty('suggestedPct');
    expect(d.suggestedPct).toBeGreaterThan(0);
    expect(d.suggestedPct).toBeLessThan(100);
  });

  test('sem fadiga acumulada não há dias de descanso a cumprir', () => {
    expect(calcRestDays()).toBe(0);
  });

  test('calcRestDays devolve inteiro dentro do horizonte da busca', () => {
    const now = Date.now();
    const heavy = [];
    for (let d = 0; d < 14; d++) {
      heavy.push(session(now - d * DAY, [
        ex('Agachamento Livre', sets(8, 130, 5)),
        ex('Levantamento Terra', sets(6, 170, 3)),
      ]));
    }
    setWorkoutLog(heavy);
    resetFadigaCaches();
    const r = calcRestDays();
    expect(Number.isInteger(r)).toBe(true);
    expect(r).toBeGreaterThanOrEqual(1);
    expect(r).toBeLessThanOrEqual(60);
  });

  test('bloco pesado recente eleva o ATL acima do leve', () => {
    const now = Date.now();
    setWorkoutLog([session(now - DAY, [ex('Supino Reto', sets(2, 60, 5))])]);
    resetFadigaCaches();
    const leve = calcFadiga();

    const heavy = [];
    for (let d = 0; d < 10; d++) {
      heavy.push(session(now - d * DAY, [ex('Supino Reto', sets(8, 95, 3))]));
    }
    setWorkoutLog(heavy);
    resetFadigaCaches();
    expect(calcFadiga()).toBeGreaterThan(leve);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// calcTSBProjection
// ─────────────────────────────────────────────────────────────────────────────

describe('calcTSBProjection()', () => {
  const baseState = () => ({
    fatigue: 5000, ctl: 4000, steadyState: 5000, steadyStateCTL: 5000, tauAtlDays: 10, weeklyFreq: 4,
  });

  test('devolve um ponto por dia do horizonte', () => {
    expect(calcTSBProjection(baseState(), 4, 1.0, 30)).toHaveLength(30);
    expect(calcTSBProjection(baseState(), 4, 1.0, 60)).toHaveLength(60);
  });

  test('cada ponto traz day, date, tsb, atl e ctl', () => {
    const p = calcTSBProjection(baseState(), 4, 1.0, 10)[0];
    expect(p.day).toBe(1);
    expect(p.date instanceof Date).toBe(true);
    expect(Number.isFinite(p.tsb)).toBe(true);
    expect(Number.isFinite(p.atl)).toBe(true);
    expect(Number.isFinite(p.ctl)).toBe(true);
  });

  test('manter frequência habitual e 100% de carga sustenta steady-state com TSB médio próximo de 0', () => {
    const steady = { fatigue: 10, ctl: 10, steadyState: 10, steadyStateCTL: 10, tauAtlDays: 7, weeklyFreq: 4 };
    const out = calcTSBProjection(steady, 4, 1.0, 28);
    const lastWeekAvgTsb = out.slice(-7).reduce((s, p) => s + p.tsb, 0) / 7;
    expect(Math.abs(lastWeekAvgTsb)).toBeLessThan(4);
  });

  test('descanso total faz o ATL cair monotonicamente', () => {
    const out = calcTSBProjection(baseState(), 0, 1.0, 20);
    for (let i = 1; i < out.length; i++) {
      expect(out[i].atl).toBeLessThan(out[i - 1].atl);
    }
  });

  test('descanso total leva o TSB para cima', () => {
    const out = calcTSBProjection(baseState(), 0, 1.0, 30);
    expect(out[29].tsb).toBeGreaterThan(out[0].tsb);
  });

  test('mais frequência retém mais ATL', () => {
    const pouco = calcTSBProjection(baseState(), 2, 1.0, 30)[29].atl;
    const muito = calcTSBProjection(baseState(), 6, 1.0, 30)[29].atl;
    expect(muito).toBeGreaterThan(pouco);
  });

  test('τ mais longo retém mais fadiga ao descansar', () => {
    const curto = Object.assign(baseState(), { tauAtlDays: 3 });
    const longo = Object.assign(baseState(), { tauAtlDays: 18 });
    const a = calcTSBProjection(curto, 0, 1.0, 14)[13].atl;
    const b = calcTSBProjection(longo, 0, 1.0, 14)[13].atl;
    expect(b).toBeGreaterThan(a);
  });

  test('tauAtlDays ausente ou inválido usa o fallback sem quebrar', () => {
    const semTau = { fatigue: 5000, ctl: 4000, steadyState: 5000, steadyStateCTL: 5000 };
    const out = calcTSBProjection(semTau, 4, 1.0, 10);
    expect(out).toHaveLength(10);
    out.forEach(p => expect(Number.isFinite(p.atl)).toBe(true));
  });

  test('frequência é limitada ao intervalo 0..7', () => {
    expect(() => calcTSBProjection(baseState(), 99, 1.0, 5)).not.toThrow();
    expect(() => calcTSBProjection(baseState(), -5, 1.0, 5)).not.toThrow();
  });

  test('TSB projetado usa a mesma definição do modelo real (descanso de 1 dia)', () => {
    const now = Date.now();
    const log = [];
    for (let d = 1; d < 30; d++) log.push(session(now - d * DAY, [ex('Supino Reto', sets(5, 85, 5))]));
    setWorkoutLog(log);
    resetFadigaCaches();
    const hoje    = getFatigaRaw(now);
    const amanha  = getFatigaRaw(now + DAY);
    const proj    = calcTSBProjection(hoje, 0, 1.0, 1)[0];
    expect(proj.tsb).toBeCloseTo(amanha.tsbPct, 6);
  });

  test('CTL abaixo do pico não desloca o TSB inicial da projeção', () => {
    const st = { fatigue: 8, ctl: 10, steadyState: 10, steadyStateCTL: 20, tauAtlDays: 7, weeklyFreq: 4, tsbPct: 20 };
    const out = calcTSBProjection(st, 0, 1.0, 1);
    // sem treino: ATL e CTL só decaem; TSB parte de +20% e sobe, não de −30%
    expect(out[0].tsb).toBeGreaterThan(20);
  });

  test('carga zero equivale a descanso total', () => {
    const semCarga  = calcTSBProjection(baseState(), 5, 0, 20)[19].atl;
    const semTreino = calcTSBProjection(baseState(), 0, 1.0, 20)[19].atl;
    expect(semCarga).toBeCloseTo(semTreino, 6);
  });
});
