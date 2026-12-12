/**
 * Testes — volume.js (MEV / MAV / MRV semanal)
 */

import { calcWeeklySets, renderVolumeBars } from '../js/volume.js';
import { setWorkoutLog } from '../js/workoutlog.js';
import { setRpeBlocks } from '../js/rpe.js';
import { setPeriodLog, customLifts } from '../js/state.js';
import { setBoard } from '../js/logbook.js';

const DAY = 86400000;

beforeEach(() => {
  setWorkoutLog([]);
  setRpeBlocks([]);
  setPeriodLog([]);
  customLifts.length = 0;
  setBoard([[], [], [], [], [], [], []]);
});

describe('calcWeeklySets()', () => {
  test('sem registros reais faz fallback para o volume planejado no board', () => {
    setBoard([
      [{ id: '1', name: 'Supino Reto', group: 'push', kg: 80, reps: '4x8' }],
      [{ id: '2', name: 'Remada Curvada', group: 'pull', kg: 70, reps: '3x10' }],
      [], [], [], [], [],
    ]);
    const res = calcWeeklySets();
    expect(res.source).toBe('plan');
    expect(res.sets.push).toBe(4);
    expect(res.sets.pull).toBe(3);
  });

  test('conta séries reais do workoutLog nos últimos 7 dias', () => {
    const now = Date.now();
    setWorkoutLog([{
      id: 'w1', startedAt: now - DAY, finishedAt: now - DAY + 1000,
      exercises: [
        { name: 'Supino Reto', group: 'push', sets: [{ kg: 80, reps: 8 }, { kg: 80, reps: 8 }, { kg: 80, reps: 8 }] },
        { name: 'Agachamento Livre', group: 'legs', sets: [{ kg: 100, reps: 5 }, { kg: 100, reps: 5 }] },
      ],
    }]);
    const res = calcWeeklySets();
    expect(res.source).toBe('real');
    expect(res.sets.push).toBe(3);
    expect(res.sets.legs).toBe(2);
  });

  test('inclui séries executadas de rpeBlocks.execHistory nos últimos 7 dias', () => {
    const now = Date.now();
    setRpeBlocks([{
      id: 'blk1', name: 'Força', exercises: [],
      execHistory: [{
        date: now - DAY,
        exercises: [{
          name: 'Supino Reto',
          sets: [
            { kg: 90, reps: 3, targetRpe: 8, realRpe: 8 },
            { kg: 90, reps: 3, targetRpe: 8, realRpe: 8.5 },
          ],
        }],
      }],
    }]);
    const res = calcWeeklySets();
    expect(res.source).toBe('real');
    expect(res.sets.push).toBe(2);
  });

  test('deduplica periodLog quando o mesmo lift foi registrado no workoutLog no mesmo dia', () => {
    const now = Date.now();
    const ts = now - DAY;
    setWorkoutLog([{
      id: 'w1', startedAt: ts, finishedAt: ts + 1000,
      exercises: [{ name: 'Supino Reto', group: 'push', sets: [{ kg: 80, reps: 5 }, { kg: 80, reps: 5 }] }],
    }]);
    setPeriodLog([
      { liftKey: 'supino', weekIdx: 0, cbKey: 0, vol: 400, pct: 0.75, ts: ts + 5000 },
      { liftKey: 'supino', weekIdx: 0, cbKey: 1, vol: 400, pct: 0.75, ts: ts + 10000 },
    ]);
    const res = calcWeeklySets();
    expect(res.sets.push).toBe(2);
  });

  test('renderVolumeBars renderiza no DOM sem erros', () => {
    expect(() => renderVolumeBars()).not.toThrow();
    expect(document.getElementById('volumeZonesCard').innerHTML).toContain('VOLUME SEMANAL');
  });
});
