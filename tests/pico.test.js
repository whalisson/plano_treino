/**
 * Testes — pico.js
 */

import { renderPico, picoSetDate, picoOpenLogModal, picoConfirmLog } from '../js/pico.js';
import { setBoard, board } from '../js/logbook.js';

beforeEach(() => {
  setBoard([[], [], [], [], [], [], []]);
  document.getElementById('rm-supino').value = '100';
  document.getElementById('rm-agacha').value = '140';
  document.getElementById('rm-terra').value  = '180';
});

describe('pico.js', () => {
  test('renderPico renderiza protocolo de 6 semanas e tentativas', () => {
    const future = new Date(Date.now() + 21 * 86400000).toISOString().slice(0, 10);
    picoSetDate(future);
    renderPico();
    const html = document.getElementById('pg-pico').innerHTML;
    expect(html).toContain('Calculadora de Pico');
    expect(html).toContain('S-6');
    expect(html).toContain('Tentativas na Competição');
  });

  test('picoOpenLogModal + picoConfirmLog adiciona os 3 lifts no dia escolhido do board', () => {
    picoOpenLogModal(0);
    expect(document.getElementById('mPicoLog').classList.contains('on')).toBe(true);
    document.getElementById('picoLogDay').value = '0';
    picoConfirmLog();
    expect(board[0]).toHaveLength(3);
    expect(board[0][0].name).toContain('Pico S-6');
  });
});
