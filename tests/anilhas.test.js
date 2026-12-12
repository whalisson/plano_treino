/**
 * Testes — anilhas.js
 */

import { renderAnilhas } from '../js/anilhas.js';
import { setChecksState, customLifts } from '../js/state.js';

beforeEach(() => {
  setChecksState({ supino: {}, agacha: {}, terra: {} });
  customLifts.length = 0;
  document.getElementById('rm-supino').value = '100';
  document.getElementById('rm-agacha').value = '140';
  document.getElementById('rm-terra').value  = '180';
});

describe('renderAnilhas()', () => {
  test('renderiza cards dos levantamentos e breakdown da primeira série pendente', () => {
    renderAnilhas();
    expect(document.getElementById('anilhasLifts').children.length).toBeGreaterThanOrEqual(3);
    expect(document.getElementById('anilhasDetail').style.display).toBe('block');
    expect(document.getElementById('anilhasSVG').innerHTML).toContain('<svg');
  });

  test('alternar modo total/sembarra atualiza o cálculo por lado', () => {
    renderAnilhas();
    const semBarraBtn = document.querySelector('.anilha-mode-btn[data-mode="sembarra"]');
    expect(semBarraBtn).not.toBeNull();
    semBarraBtn.click();
    expect(document.getElementById('anilhasSideKg').textContent).toContain('Cada lado:');
  });
});
