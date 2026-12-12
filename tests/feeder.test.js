/**
 * Testes — feeder.js
 */

import { renderFeeder } from '../js/feeder.js';
import { setBoard } from '../js/logbook.js';
import { setWorkoutLog } from '../js/workoutlog.js';

beforeEach(() => {
  setWorkoutLog([]);
  setBoard([
    [{ id: '1', name: 'Supino Reto', kg: 100, reps: '3x5' }],
    [], [], [], [], [], [],
  ]);
  document.getElementById('rm-supino').value = '100';
});

describe('renderFeeder()', () => {
  test('usa último log quando disponível para calcular 40%/60%/80%', () => {
    setWorkoutLog([{
      id: 'w1', startedAt: Date.now(), finishedAt: Date.now(),
      exercises: [{ name: 'Supino Reto', sets: [{ kg: 100, reps: 5 }] }],
    }]);
    renderFeeder();
    const setsHtml = document.getElementById('feederSets').innerHTML;
    expect(setsHtml).toContain('40');
    expect(setsHtml).toContain('60');
    expect(setsHtml).toContain('80');
  });

  test('escapa nomes com caracteres especiais no DOM', () => {
    setBoard([[{ id: '1', name: 'Supino <Reto>', kg: 100, reps: '3x5' }], [], [], [], [], [], []]);
    setWorkoutLog([{
      id: 'w1', startedAt: Date.now(), finishedAt: Date.now(),
      exercises: [{ name: 'Supino <Reto>', sets: [{ kg: 100, reps: 5 }] }],
    }]);
    renderFeeder();
    expect(document.getElementById('feederDetailTitle').innerHTML).toContain('&lt;Reto&gt;');
  });
});
