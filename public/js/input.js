// Player input from keyboard and touch. Both write into the same shape, so the
// game does not care which one is used:
//   input.read() -> { moveX, moveY, climb }          (held state, every frame)
//   input.drain() -> ['action', 'pause', 'mute', 'swap', {throttle: 0.75}]   (one-off presses)

const THROTTLES = { Digit1: 0.25, Digit2: 0.5, Digit3: 0.75, Digit4: 1 };

export function createInput({ stage, stick, knob, climbUp, climbDown, actionBtn, throttleBtns }) {
  const keys = new Set();
  const queue = [];
  let stickX = 0;
  let stickY = 0;
  let touchClimb = 0;
  let usedTouch = matchMedia('(pointer: coarse)').matches;

  // ---- keyboard ----
  addEventListener('keydown', (e) => {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    keys.add(e.code);
    if (e.code === 'Space' || e.code === 'Enter') queue.push('action');
    else if (e.code === 'Escape' || e.code === 'KeyP') queue.push('pause');
    else if (e.code === 'KeyM') queue.push('mute');
    else if (e.code === 'KeyR') queue.push('swap');
    else if (e.code in THROTTLES) queue.push({ throttle: THROTTLES[e.code] });
  });
  addEventListener('keyup', (e) => keys.delete(e.code));
  addEventListener('blur', () => keys.clear());

  // ---- touch: virtual stick ----
  let stickPointer = null;
  const stickRadius = () => stick.getBoundingClientRect().width / 2;
  const moveStick = (e) => {
    const r = stick.getBoundingClientRect();
    const dx = e.clientX - (r.left + r.width / 2);
    const dy = e.clientY - (r.top + r.height / 2);
    const len = Math.hypot(dx, dy);
    const k = len > stickRadius() ? stickRadius() / len : 1;
    stickX = (dx * k) / stickRadius();
    stickY = (dy * k) / stickRadius();
    knob.style.transform = `translate(${stickX * stickRadius() * 0.6}px, ${stickY * stickRadius() * 0.6}px)`;
  };
  const releaseStick = () => {
    stickPointer = null;
    stickX = stickY = 0;
    knob.style.transform = 'translate(0, 0)';
  };
  stick.addEventListener('pointerdown', (e) => {
    stickPointer = e.pointerId;
    usedTouch = true;
    stick.setPointerCapture(e.pointerId);
    moveStick(e);
  });
  stick.addEventListener('pointermove', (e) => { if (e.pointerId === stickPointer) moveStick(e); });
  stick.addEventListener('pointerup', releaseStick);
  stick.addEventListener('pointercancel', releaseStick);

  // ---- touch: hold buttons and taps ----
  const holdButton = (button, onDown, onUp) => {
    button.addEventListener('pointerdown', (e) => { usedTouch = true; button.setPointerCapture(e.pointerId); onDown(); });
    for (const ev of ['pointerup', 'pointercancel']) button.addEventListener(ev, onUp);
  };
  holdButton(climbUp, () => { touchClimb = 1; }, () => { touchClimb = 0; });
  holdButton(climbDown, () => { touchClimb = -1; }, () => { touchClimb = 0; });
  actionBtn.addEventListener('pointerdown', () => { usedTouch = true; queue.push('action'); });
  for (const btn of throttleBtns) btn.addEventListener('click', () => queue.push({ throttle: Number(btn.dataset.throttle) }));

  const down = (...codes) => codes.some((c) => keys.has(c));

  return {
    read() {
      let moveX = (down('KeyD', 'ArrowRight') ? 1 : 0) - (down('KeyA', 'ArrowLeft') ? 1 : 0);
      let moveY = (down('KeyS', 'ArrowDown') ? 1 : 0) - (down('KeyW', 'ArrowUp') ? 1 : 0);
      if (stickX || stickY) { moveX = stickX; moveY = stickY; }
      const keyClimb = (down('KeyE', 'PageUp') ? 1 : 0) - (down('KeyQ', 'PageDown') ? 1 : 0);
      return { moveX, moveY, climb: touchClimb || keyClimb };
    },
    drain: () => queue.splice(0, queue.length),
    clear() { queue.length = 0; keys.clear(); releaseStick(); touchClimb = 0; },
    get touch() { return usedTouch; },
  };
}
