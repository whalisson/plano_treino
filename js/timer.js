// ── GORILA GYM — timer.js ─────────────────────
// Cronômetro de descanso integrado ao Logbook

let _intervalId = null;
let _hideTimer  = null;
let _running    = false;
let _finished   = false;
let _remaining  = 0;
let _total      = 90;

function _readAutoStart() {
  try {
    const v = localStorage.getItem('gorila_timer_autostart');
    return v === null ? true : v === '1';
  } catch (_e) {
    return true;
  }
}

function _readDefaultSec() {
  try {
    const v = parseInt(localStorage.getItem('gorila_timer_sec'), 10);
    return (v >= 15 && v <= 600) ? v : 90;
  } catch (_e) {
    return 90;
  }
}

let _autoStart  = _readAutoStart();
let _defaultSec = _readDefaultSec();

function _formatTime(sec) {
  const s  = Math.max(0, Math.round(sec));
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return mm + ':' + ss;
}

function _notifyComplete() {
  try {
    if (typeof navigator !== 'undefined' && navigator.vibrate) {
      navigator.vibrate([120, 60, 120]);
    }
  } catch (_e) {}
  try {
    const AC = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
    if (!AC) return;
    const ctx = new AC();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 880;
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.25);
  } catch (_e) {}
}

function _render() {
  if (typeof document === 'undefined') return;
  const bar = document.getElementById('restTimerBar');
  if (!bar) return;

  if (!_running && !_finished) {
    bar.classList.remove('on', 'done');
    bar.innerHTML = '';
    return;
  }

  const pct = _total > 0 ? Math.max(0, Math.min(100, (_remaining / _total) * 100)) : 0;
  bar.classList.add('on');
  bar.classList.toggle('done', _finished);

  const presets = [60, 90, 120, 180].map(function(p) {
    const active = _defaultSec === p ? ' active' : '';
    return '<button type="button" class="rt-preset' + active + '" data-rt-preset="' + p + '">' + p + 's</button>';
  }).join('');

  bar.innerHTML =
    '<div class="rt-progress" style="width:' + pct.toFixed(1) + '%;"></div>'
    + '<div class="rt-inner">'
      + '<div class="rt-left">'
        + '<span class="rt-lbl">' + (_finished ? '✓ DESCANSO OK' : 'DESCANSO') + '</span>'
        + '<span class="rt-time">' + (_finished ? '00:00' : _formatTime(_remaining)) + '</span>'
      + '</div>'
      + '<div class="rt-presets">' + presets + '</div>'
      + '<div class="rt-controls">'
        + '<button type="button" class="rt-btn" data-rt-adj="-15">−15s</button>'
        + '<button type="button" class="rt-btn" data-rt-adj="30">+30s</button>'
        + '<button type="button" class="rt-btn rt-auto' + (_autoStart ? ' active' : '') + '" data-rt-toggle-auto="1" title="Iniciar automaticamente ao adicionar série">Auto</button>'
        + '<button type="button" class="rt-btn rt-close" data-rt-stop="1" title="Fechar cronômetro">×</button>'
      + '</div>'
    + '</div>';
}

function _tick() {
  if (!_running) return;
  _remaining = Math.max(0, _remaining - 1);
  if (_remaining <= 0) {
    clearInterval(_intervalId);
    _intervalId = null;
    _running    = false;
    _finished   = true;
    _render();
    _notifyComplete();
    clearTimeout(_hideTimer);
    _hideTimer = setTimeout(function() {
      _finished = false;
      _render();
    }, 5000);
    return;
  }
  _render();
}

export function startRestTimer(seconds) {
  const sec = (seconds != null && +seconds > 0) ? Math.round(+seconds) : _defaultSec;
  clearInterval(_intervalId);
  clearTimeout(_hideTimer);
  _defaultSec = sec;
  try { localStorage.setItem('gorila_timer_sec', String(sec)); } catch (_e) {}
  _remaining = sec;
  _total     = sec;
  _running   = true;
  _finished  = false;
  _render();
  _intervalId = setInterval(_tick, 1000);
}

export function stopRestTimer() {
  clearInterval(_intervalId);
  clearTimeout(_hideTimer);
  _intervalId = null;
  _hideTimer  = null;
  _running    = false;
  _finished   = false;
  _remaining  = 0;
  _render();
}

export function adjustRestTimer(deltaSec) {
  if (!_running && !_finished) return;
  if (_finished) {
    startRestTimer(Math.max(15, deltaSec));
    return;
  }
  _remaining = Math.max(1, _remaining + Math.round(+deltaSec || 0));
  _total     = Math.max(_total, _remaining);
  _render();
}

export function isTimerAutoStart() { return _autoStart; }

export function setTimerAutoStart(enabled) {
  _autoStart = !!enabled;
  try { localStorage.setItem('gorila_timer_autostart', _autoStart ? '1' : '0'); } catch (_e) {}
  _render();
}

export function getRestTimerState() {
  return {
    running:    _running,
    finished:   _finished,
    remaining:  _remaining,
    total:      _total,
    autoStart:  _autoStart,
    defaultSec: _defaultSec,
  };
}

let _uiBound = false;
export function initRestTimerUI() {
  if (typeof document === 'undefined' || _uiBound) return;
  const bar = document.getElementById('restTimerBar');
  if (!bar) return;
  _uiBound = true;
  bar.addEventListener('click', function(e) {
    const presetBtn = e.target.closest('[data-rt-preset]');
    if (presetBtn) {
      startRestTimer(parseInt(presetBtn.getAttribute('data-rt-preset'), 10));
      return;
    }
    const adjBtn = e.target.closest('[data-rt-adj]');
    if (adjBtn) {
      adjustRestTimer(parseInt(adjBtn.getAttribute('data-rt-adj'), 10));
      return;
    }
    if (e.target.closest('[data-rt-toggle-auto]')) {
      setTimerAutoStart(!_autoStart);
      return;
    }
    if (e.target.closest('[data-rt-stop]')) {
      stopRestTimer();
    }
  });
}
