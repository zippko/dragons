// The enlarged drawing: the card opens it, then it can be zoomed and dragged.
const MAX_ZOOM = 4; // the photo of the drawing has no more detail than this
const TAP_ZOOM = 2.5;

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

export function setUpDrawing() {
  const card = document.getElementById('card');
  const dialog = document.getElementById('sketch');
  const picture = card.querySelector('img').cloneNode(); // the HTML holds one copy of it
  picture.draggable = false;
  dialog.prepend(picture);

  let zoom = 1;
  let x = 0; // how far the middle of the picture is from the middle of the sheet
  let y = 0;
  const pointers = new Map(); // fingers or mouse buttons that are down
  let start = null;
  let dragged = false;

  // The size of the picture at zoom 1.
  const shown = () => {
    const fit = Math.min(picture.clientWidth / picture.naturalWidth, picture.clientHeight / picture.naturalHeight);
    return { width: picture.naturalWidth * fit, height: picture.naturalHeight * fit };
  };

  // Also keeps the picture from being dragged off the sheet.
  const draw = () => {
    const { width, height } = shown();
    const roomX = Math.max(0, (width * zoom - picture.clientWidth) / 2);
    const roomY = Math.max(0, (height * zoom - picture.clientHeight) / 2);
    x = clamp(x, -roomX, roomX);
    y = clamp(y, -roomY, roomY);
    picture.style.transform = `translate(${x}px, ${y}px) scale(${zoom})`;
    dialog.classList.toggle('zoomed', zoom > 1);
  };

  // Zooms so that the spot under the pointer stays where it is.
  const zoomTo = (next, point) => {
    next = clamp(next, 1, MAX_ZOOM);
    x = point.x - ((point.x - x) * next) / zoom;
    y = point.y - ((point.y - y) * next) / zoom;
    zoom = next;
    draw();
  };

  // Measured from the middle of the sheet.
  const where = (event) => {
    const box = dialog.getBoundingClientRect();
    return { x: event.clientX - box.left - box.width / 2, y: event.clientY - box.top - box.height / 2 };
  };

  card.addEventListener('click', () => {
    zoom = 1;
    x = y = 0;
    pointers.clear();
    dialog.showModal();
    draw();
  });
  window.addEventListener('resize', () => { if (dialog.open) draw(); });

  dialog.addEventListener('wheel', (e) => {
    e.preventDefault();
    // A trackpad pinch arrives as a wheel with Ctrl held, in much smaller steps.
    const turn = e.deltaY * (e.deltaMode === 1 ? 20 : 1) * (e.ctrlKey ? 0.01 : 0.0015);
    zoomTo(zoom * Math.exp(-turn), where(e));
  }, { passive: false });

  dialog.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('button')) return;
    dialog.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, where(e));
    start = where(e);
    dragged = pointers.size > 1;
  });

  dialog.addEventListener('pointermove', (e) => {
    const before = pointers.get(e.pointerId);
    if (!before) return;
    const now = where(e);
    pointers.set(e.pointerId, now);
    if (Math.hypot(now.x - start.x, now.y - start.y) > 6) dragged = true;
    const other = [...pointers].find(([id]) => id !== e.pointerId)?.[1];
    if (!other) {
      x += now.x - before.x;
      y += now.y - before.y;
      draw();
      return;
    }
    // Two fingers: spread them to zoom, move them together to drag.
    const middle = (point) => ({ x: (point.x + other.x) / 2, y: (point.y + other.y) / 2 });
    const spread = (point) => Math.hypot(point.x - other.x, point.y - other.y);
    x += middle(now).x - middle(before).x;
    y += middle(now).y - middle(before).y;
    zoomTo((zoom * spread(now)) / (spread(before) || 1), middle(now));
  });

  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    dialog.addEventListener(type, (e) => pointers.delete(e.pointerId));
  }

  // A press that did not move: on the picture it zooms in or out, beside it it closes.
  dialog.addEventListener('click', (e) => {
    if (dragged || e.target.closest('button')) return;
    const point = where(e);
    const { width, height } = shown();
    const beside = Math.abs(point.x - x) > (width * zoom) / 2 || Math.abs(point.y - y) > (height * zoom) / 2;
    if (beside) dialog.close();
    else zoomTo(zoom > 1 ? 1 : TAP_ZOOM, point);
  });
}
