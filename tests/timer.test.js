/**
 * Testes — timer.js (cronômetro de descanso)
 */

import {
  startRestTimer, stopRestTimer, adjustRestTimer,
  getRestTimerState, setTimerAutoStart, isTimerAutoStart, initRestTimerUI,
} from '../js/timer.js';

beforeEach(() => {
  vi.useFakeTimers();
  stopRestTimer();
  initRestTimerUI();
});

afterEach(() => {
  stopRestTimer();
  vi.useRealTimers();
});

describe('timer.js', () => {
  test('startRestTimer inicia contagem regressiva e atualiza o DOM', () => {
    startRestTimer(60);
    expect(getRestTimerState().running).toBe(true);
    expect(getRestTimerState().remaining).toBe(60);
    expect(document.getElementById('restTimerBar').classList.contains('on')).toBe(true);

    vi.advanceTimersByTime(10000);
    expect(getRestTimerState().remaining).toBe(50);
  });

  test('adjustRestTimer adiciona e subtrai segundos sem baixar de 1s', () => {
    startRestTimer(30);
    adjustRestTimer(30);
    expect(getRestTimerState().remaining).toBe(60);

    adjustRestTimer(-100);
    expect(getRestTimerState().remaining).toBe(1);
  });

  test('ao chegar a zero marca como concluído e oculta após 5s', () => {
    startRestTimer(5);
    vi.advanceTimersByTime(5000);
    expect(getRestTimerState().running).toBe(false);
    expect(getRestTimerState().finished).toBe(true);
    expect(document.getElementById('restTimerBar').classList.contains('done')).toBe(true);

    vi.advanceTimersByTime(5000);
    expect(getRestTimerState().finished).toBe(false);
    expect(document.getElementById('restTimerBar').classList.contains('on')).toBe(false);
  });

  test('stopRestTimer interrompe e limpa o estado', () => {
    startRestTimer(90);
    stopRestTimer();
    expect(getRestTimerState().running).toBe(false);
    expect(getRestTimerState().remaining).toBe(0);
  });

  test('setTimerAutoStart persiste preferência', () => {
    setTimerAutoStart(false);
    expect(isTimerAutoStart()).toBe(false);
    setTimerAutoStart(true);
    expect(isTimerAutoStart()).toBe(true);
  });
});
