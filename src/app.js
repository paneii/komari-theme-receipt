import { getKomariData, normalizeNodes } from './komari.js';
import { createDetails } from './details.js';

const root = document.documentElement;
const dialog = document.querySelector('#details');
const grid = document.querySelector('#nodes');
const filters = document.querySelector('.filters');
const themeButton = document.querySelector('.theme');
const ticketTemplate = document.querySelector('#ticket-template');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const feedState = document.querySelector('#feed-state');
const cards = new Map();
let nodes = [];
let visibleCards = [];
let groupButtons = [];
let activeGroup = null;
let openingTicket = null;
let detailId = null;
const details = createDetails(dialog, metricHtml, networkHtml);

document.addEventListener('pointerdown', () => root.setAttribute('data-ticket-pointer', ''), true);
document.addEventListener('keydown', event => {
  if (event.key === 'Tab') root.removeAttribute('data-ticket-pointer');
}, true);

function randomSource(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function line(context, ...points) {
  context.beginPath();
  context.moveTo(...points[0]);
  for (const point of points.slice(1)) context.lineTo(...point);
  context.stroke();
}

function drawBarcode(canvas) {
  const context = canvas.getContext('2d');
  const seed = Number(canvas.dataset.seed);
  const random = randomSource(seed * 3119);
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = getComputedStyle(root).getPropertyValue('--paper-ink').trim();
  for (let x = 0; x < canvas.width; ) {
    const width = 2 + 2 * Math.floor(random() * 4);
    context.fillRect(x, 1, Math.min(width, canvas.width - x), canvas.height - 2);
    x += width + 2 + 2 * Math.floor(random() * 3);
  }
}

let nextPaperFilter = 0;

function warpPaper(ticket, map) {
  const namespace = 'http://www.w3.org/2000/svg';
  function svgElement(name, attributes) {
    const element = document.createElementNS(namespace, name);
    for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
    return element;
  }
  const region = { x: '-.06', y: '-.06', width: '1.12', height: '1.12' };
  const id = 'receipt-paper-' + nextPaperFilter++;
  const svg = svgElement('svg', { class: 'paper-filter', 'aria-hidden': 'true' });
  const filter = svgElement('filter', {
    ...region, id, primitiveUnits: 'objectBoundingBox', 'color-interpolation-filters': 'sRGB',
  });
  filter.append(
    svgElement('feImage', { ...region, href: map.toDataURL(), preserveAspectRatio: 'none', result: 'fold-map' }),
    svgElement('feDisplacementMap', {
      ...region, in: 'SourceGraphic', in2: 'fold-map', scale: '.04', xChannelSelector: 'R', yChannelSelector: 'G',
    }),
  );
  svg.append(filter);
  ticket.append(svg);
  ticket.querySelector('.stock').style.filter = 'url(#' + id + ')';
}

function drawPaperCreases(ticket, nodeId) {
  let seed = 2166136261;
  for (const char of nodeId) {
    seed = Math.imul(seed ^ char.codePointAt(0), 16777619);
  }
  const random = randomSource(seed);
  const shadow = ticket.querySelector('.paper-crease-shadow');
  const light = ticket.querySelector('.paper-crease-light');
  const { width, height } = shadow;
  const shadowContext = shadow.getContext('2d');
  const lightContext = light.getContext('2d');
  const count = 1 + Math.floor(random() * 2);
  const folds = [];
  const strip = document.createElement('canvas');
  const surface = strip.getContext('2d');
  const profile = (offset, radius) => Math.exp(-((offset / radius) ** 2));
  const curve = (fold, along) => Math.sin(Math.PI * along) * fold.curl;

  function edgeDistance(x, y, dx, dy) {
    const side = dx < 0 ? -x : width - x;
    const end = dy < 0 ? -y : height - y;
    return Math.min(dx ? side / dx : Infinity, dy ? end / dy : Infinity);
  }

  function composite(context, image, fold) {
    surface.putImageData(image, 0, 0);
    context.save();
    context.translate(fold.x, fold.y);
    context.rotate(fold.angle);
    context.drawImage(strip, -fold.before, -strip.height / 2);
    context.restore();
  }

  function pressIntoPaper(fold) {
    strip.width = Math.ceil(fold.before + fold.after);
    strip.height = 96;
    const { width: columns, height: rows } = strip;
    const shadows = surface.createImageData(columns, rows);
    const highlights = surface.createImageData(columns, rows);
    const phase = random() * Math.PI * 2;
    const grooveWidth = 1.15 + random() * 1.25;
    const incidentLight = Math.cos(fold.angle - .64);
    const lightSide = incidentLight < 0 ? -1 : 1;
    const randomFiber = randomSource(Math.floor(random() * 0xffffffff));

    for (let col = 0; col < columns; col++) {
      const along = col / (columns - 1);
      const pressure = (.56 + .44 * profile(along - fold.pressurePoint, .32)) *
        (1 + .13 * Math.sin(along * 38 + phase) + .06 * Math.sin(along * 97 + phase));
      const center = rows / 2 + curve(fold, along) + .85 * Math.sin(along * 27 + phase);
      const trench = grooveWidth * (.78 + pressure * .7);
      const shoulder = 17 + pressure * 15;

      for (let row = 0; row < rows; row++) {
        const cross = (row - center) * lightSide;
        const cut = profile(cross, trench);
        const softShadow = profile(cross - shoulder * .75, shoulder * .86);
        const narrowRidge = profile(cross + trench * 1.22, 1.08);
        const raisedPaper = profile(cross + shoulder * .42, shoulder * .52);
        const fiber = (randomFiber() - .5) * (.10 * cut + .035 * narrowRidge);
        const strength = fold.depth * pressure;
        const shade = strength * (.13 * cut + .128 * softShadow + fiber);
        const shine = strength * ((.46 + .15 * Math.abs(incidentLight)) * narrowRidge + .09 * raisedPaper);
        const pixel = (row * columns + col) * 4;
        const shadowAlpha = Math.round(shade * 255);
        const lightAlpha = Math.round(shine * 255);
        if (shadowAlpha > 0) {
          shadows.data[pixel] = 79;
          shadows.data[pixel + 1] = 65;
          shadows.data[pixel + 2] = 54;
          shadows.data[pixel + 3] = shadowAlpha;
        }
        if (lightAlpha > 0) {
          highlights.data[pixel] = 255;
          highlights.data[pixel + 1] = 253;
          highlights.data[pixel + 2] = 247;
          highlights.data[pixel + 3] = lightAlpha;
        }
      }
    }
    composite(shadowContext, shadows, fold);
    composite(lightContext, highlights, fold);
  }

  for (let index = 0; index < count; index++) {
    const x = width * (.43 + random() * .14);
    const y = height * (index === 0 ? .28 + random() * .22 : .66 + random() * .14);
    const angle = (random() - .5) * Math.PI * (index === 0 ? .50 : .84);
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    const fold = {
      x, y, angle, dx, dy,
      before: edgeDistance(x, y, -dx, -dy) + 45,
      after: edgeDistance(x, y, dx, dy) + 45,
      depth: .68 + random() * .22,
      curl: (random() - .5) * 26,
      pressurePoint: .28 + random() * .44,
    };
    folds.push(fold);
    pressIntoPaper(fold);
  }

  const corners = [[1, 1], [-1, 1], [1, -1], [-1, -1]];
  const scratches = 1 + Math.floor(random() * 2);
  shadowContext.lineCap = 'round';
  for (let index = 0; index < scratches; index++) {
    const [[sx, sy]] = corners.splice(Math.floor(random() * corners.length), 1);
    const x = (sx < 0 ? width : 0) + sx * (16 + random() * 17);
    const y = (sy < 0 ? height : 0) + sy * (19 + random() * 15);
    const end = [x + sx * (12 + random() * 19), y + sy * (4 + random() * 10)];
    const scratch = shadowContext.createLinearGradient(x, y, ...end);
    scratch.addColorStop(0, '#544d4300');
    scratch.addColorStop(.37, '#544d4346');
    scratch.addColorStop(1, '#544d4300');
    shadowContext.strokeStyle = scratch;
    shadowContext.lineWidth = 1.05;
    line(shadowContext, [x, y], end);
  }

  const map = document.createElement('canvas');
  map.width = 90;
  map.height = 174;
  const mapContext = map.getContext('2d');
  const offsets = mapContext.createImageData(map.width, map.height);
  // Displace the rendered paper and ink together, including the serrated edges.
  for (let row = 0; row < map.height; row++) {
    const y = height * ((row + .5) / map.height * 1.12 - .06);
    for (let col = 0; col < map.width; col++) {
      const x = width * ((col + .5) / map.width * 1.12 - .06);
      let offsetX = 0;
      let offsetY = 0;
      for (const fold of folds) {
        const rx = x - fold.x;
        const ry = y - fold.y;
        const along = (rx * fold.dx + ry * fold.dy + fold.before) / (fold.before + fold.after);
        const normal = ry * fold.dx - rx * fold.dy - curve(fold, along);
        const lip = profile(normal, 16);
        const lift = fold.depth * (7 * Math.tanh(normal / 14) * profile(normal, 69) + 3.5 * lip);
        offsetX += lift * -fold.dy - (x / width - .5) * 10 * lip * fold.depth;
        offsetY += lift * fold.dx - (y / height - .5) * 10 * lip * fold.depth;
      }
      const pixel = (row * map.width + col) * 4;
      offsets.data[pixel] = Math.round(127.5 + 255 * offsetX / (.04 * width));
      offsets.data[pixel + 1] = Math.round(127.5 + 255 * offsetY / (.04 * height));
      offsets.data[pixel + 3] = 255;
    }
  }
  mapContext.putImageData(offsets, 0, 0);
  warpPaper(ticket, map);
}

function drawIcons() {
  const mark = document.querySelector('#mark').getContext('2d');
  mark.clearRect(0, 0, 48, 48);
  mark.strokeStyle = '#fff2db';
  mark.lineWidth = 2.2;
  mark.beginPath();
  mark.roundRect(7, 11, 34, 26, 4);
  mark.stroke();
  mark.setLineDash([1.5, 2.5]);
  line(mark, [30, 12], [30, 36]);
  mark.setLineDash([]);
  line(mark, [12, 27], [16, 23], [19, 26], [24, 19]);
  line(mark, [34, 19], [37, 19]);
  line(mark, [34, 24], [37, 24]);
  line(mark, [34, 29], [37, 29]);

  const context = document.querySelector('#theme-icon').getContext('2d');
  context.clearRect(0, 0, 40, 40);
  context.strokeStyle = getComputedStyle(root).getPropertyValue('--ink').trim();
  context.lineWidth = 2.2;
  context.lineCap = 'round';
  context.beginPath();
  if (root.dataset.theme === 'dark') {
    context.arc(20, 20, 6.3, 0, 2 * Math.PI);
    context.stroke();
    for (let index = 0; index < 8; index++) {
      const angle = Math.PI * index / 4;
      line(context, [20 + 10 * Math.cos(angle), 20 + 10 * Math.sin(angle)],
        [20 + 14 * Math.cos(angle), 20 + 14 * Math.sin(angle)]);
    }
  } else {
    context.arc(19, 20, 12, -.52, 4.29);
    context.bezierCurveTo(14, 20, 20, 27, 29.4, 14);
    context.stroke();
  }
}

function metricHtml(usage, labels = ['CPU', '内存', '硬盘']) {
  const cells = 10;
  return labels.map((label, index) => {
    const percent = usage?.[index];
    const display = percent == null ? '—' : percent.toFixed(2) + '%';
    const filled = percent > 0 ? Math.min(cells, Math.ceil(percent / 10)) : 0;
    const bar = '<i class="bar-cell filled"></i>'.repeat(filled) + '<i class="bar-cell"></i>'.repeat(cells - filled);
    return '<span class="resource-row"><span>' + label + '</span>'
      + '<span class="print-bar" aria-hidden="true"><span>[</span>' + bar + '<span>]</span></span>'
      + '<span class="resource-value">' + display + '</span></span>';
  }).join('');
}

function networkHtml(node) {
  const headers = '<span></span><span class="network-heading">↓ 下行</span><span class="network-heading">↑ 上行</span>';
  const rows = [['实时网速', node.rate], ['累计流量', node.traffic]];
  return headers + rows.map(([label, values]) => {
    const cells = values.map(value => {
      const [amount, unit] = value?.split(' ') ?? ['—', ''];
      return '<span class="network-value">' + amount
        + (unit ? ' <span class="network-unit">' + unit + '</span>' : '') + '</span>';
    });
    return '<span class="network-label">' + label + '</span>' + cells.join('');
  }).join('');
}

function stateLabel(node) {
  return node.online === null ? '状态未知' : node.online ? '在线' : '离线';
}

function showDetails(node) {
  detailId = node.id;
  details.open(node);
}

function clipAtCrease(corners, distance, exposed) {
  const polygon = [];
  const side = exposed ? -1 : 1;
  corners.forEach((corner, index) => {
    const next = corners[(index + 1) % corners.length];
    const start = distance(corner) * side;
    const end = distance(next) * side;
    if (start >= 0) polygon.push(corner);
    if ((start >= 0) === (end >= 0)) return;

    const ratio = start / (start - end);
    polygon.push([
      corner[0] + (next[0] - corner[0]) * ratio,
      corner[1] + (next[1] - corner[1]) * ratio,
    ]);
  });
  return polygon.length >= 3
    ? 'polygon(' + polygon.map(([x, y]) => x.toFixed(1) + 'px ' + y.toFixed(1) + 'px').join(', ') + ')'
    : 'polygon(0 0, 0 0, 0 0)';
}

function connectTicket(ticket, currentNode) {
  const visual = ticket.querySelector('.ticket-visual');
  const front = ticket.querySelector('.stock');
  const back = ticket.querySelector('.paper-back');
  let gesture = null;
  let progress = 0;
  let frame = 0;
  let skipClick = false;

  function resetLight() {
    ticket.classList.remove('is-lit');
    for (const field of ['--pitch', '--yaw', '--light-x', '--light-y']) {
      visual.style.removeProperty(field);
    }
  }

  function trackLight(event) {
    const { left, top, width, height } = ticket.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (event.clientX - left) / width));
    const y = Math.max(0, Math.min(1, (event.clientY - top) / height));
    visual.style.setProperty('--pitch', (0.5 - y) * 20 + 'deg');
    visual.style.setProperty('--yaw', (x - 0.5) * 42 + 'deg');
    visual.style.setProperty('--light-x', x * 100 + '%');
    visual.style.setProperty('--light-y', y * 100 + '%');
    ticket.classList.add('is-lit');
  }

  function paintPeel(value) {
    progress = value;
    ticket.classList.toggle('is-peeling', value > 0);
    if (value <= 0) {
      front.style.removeProperty('clip-path');
      back.style.removeProperty('opacity');
      return;
    }

    const width = visual.offsetWidth;
    const height = visual.offsetHeight;
    const corners = [[0, 0], [width, 0], [width, height], [0, height]];
    const travelX = -width * 2.22;
    const travelY = height * 2.22;
    const length = Math.hypot(travelX, travelY);
    const nx = travelX / length;
    const ny = travelY / length;
    const crease = nx * width + length * value / 2;
    const distance = ([x, y]) => nx * x + ny * y - crease;
    front.style.clipPath = clipAtCrease(corners, distance, false);
    back.style.clipPath = clipAtCrease(corners, distance, true);
    back.style.opacity = Math.min(1, (1 - value) / .27);
    // Reflect the exposed corner across the crease so the paper back follows the fold.
    back.style.transform = 'matrix(' + [
      1 - 2 * nx * nx, -2 * nx * ny, -2 * nx * ny, 1 - 2 * ny * ny,
      2 * crease * nx, 2 * crease * ny,
    ].join(',') + ')';
  }

  function animatePeel(target, duration, complete) {
    cancelAnimationFrame(frame);
    const initial = progress;
    const start = performance.now();
    function tick(now) {
      const elapsed = Math.min(1, Math.max(0, (now - start) / duration));
      const eased = target === 1 ? elapsed * elapsed * (3 - 2 * elapsed) : 1 - (1 - elapsed) ** 3;
      paintPeel(initial + (target - initial) * eased);
      if (elapsed < 1) {
        frame = requestAnimationFrame(tick);
      } else {
        frame = 0;
        complete?.();
      }
    }
    frame = requestAnimationFrame(tick);
  }

  function open() {
    if (openingTicket || dialog.open || !ticket.isConnected) return;
    resetLight();
    if (reducedMotion.matches) {
      showDetails(currentNode());
      return;
    }

    openingTicket = ticket;
    ticket.classList.add('is-opening');
    paintPeel(Math.max(progress, .12));
    animatePeel(1, Math.max(330, 680 - progress * 300), () => {
      openingTicket = null;
      if (ticket.isConnected) showDetails(currentNode());
      paintPeel(0);
      ticket.classList.remove('is-opening');
    });
  }

  function beginDrag(event) {
    if (event.button !== 0 || event.pointerType === 'touch' || reducedMotion.matches || openingTicket) return;
    skipClick = false;
    gesture = { id: event.pointerId, x: event.clientX, y: event.clientY, dragged: false };
    ticket.setPointerCapture(event.pointerId);
  }

  function movePointer(event) {
    if (!gesture && !openingTicket && !reducedMotion.matches && event.pointerType === 'mouse' && matchMedia('(hover: hover)').matches) {
      trackLight(event);
    }
    if (!gesture || gesture.id !== event.pointerId || reducedMotion.matches || openingTicket) return;

    const dx = event.clientX - gesture.x;
    const dy = event.clientY - gesture.y;
    if (!gesture.dragged && Math.hypot(dx, dy) < 12) return;
    resetLight();
    gesture.dragged = true;
    ticket.classList.add('is-dragging');
    const dxTowardFold = -dx / ticket.offsetWidth;
    const dyTowardFold = dy / ticket.offsetHeight;
    cancelAnimationFrame(frame);
    paintPeel(Math.max(0, Math.min(.79, (dxTowardFold + dyTowardFold) * .65)));
  }

  function endDrag(event) {
    if (!gesture || gesture.id !== event.pointerId) return;
    skipClick = gesture.dragged;
    gesture = null;
    ticket.classList.remove('is-dragging');
    if (skipClick && progress > .28 && event.type === 'pointerup') {
      open();
    } else if (progress > 0) {
      animatePeel(0, 220);
    }
  }

  ticket.addEventListener('pointerdown', beginDrag);
  ticket.addEventListener('pointermove', movePointer);
  ticket.addEventListener('pointerleave', resetLight);
  ticket.addEventListener('pointerup', endDrag);
  ticket.addEventListener('pointercancel', endDrag);
  ticket.addEventListener('lostpointercapture', endDrag);
  ticket.addEventListener('click', event => {
    if (!skipClick || event.detail === 0 || event.pointerType === 'touch') open();
  });
}

function compactPair(values) {
  return values.map(value => value?.replace(/ ([KMGTP])?i?B(?:\/s)?$/, (_, unit) => unit ?? 'B') ?? '—').join(' / ');
}

const regionNames = new Intl.DisplayNames(['zh-CN'], { type: 'region', fallback: 'none' });

function updateTicket(entry, node) {
  const ticket = entry.ticket;
  const select = selector => ticket.querySelector(selector);
  entry.node = node;
  ticket.setAttribute('aria-label', '查看 ' + node.name + ' 详情，' + stateLabel(node) + '，' + node.system + '，' + node.code);
  select('.underlay-name').textContent = node.name;
  select('.node-name').textContent = node.name;
  const translatedRegion = /^[A-Z]{2}$/.test(node.code) ? regionNames.of(node.code) : null;
  select('.region-code').textContent = translatedRegion ? node.code + ' (' + translatedRegion + ')' : node.code || '—';
  const system = select('.system-name');
  system.textContent = node.systemLabel;
  system.title = node.system;
  select('.uptime').textContent = node.uptime ? '| UPTIME: ' + node.uptime.replace(' ', '') : '';
  select('.load-value').textContent = node.loadAverage ?? '—';
  select('.speed-value').textContent = compactPair(node.rate);
  select('.traffic-value').textContent = compactPair(node.traffic);
  const status = select('.state');
  status.textContent = node.online === null ? 'UNKNOWN' : node.online ? 'ONLINE' : 'OFFLINE';
  status.classList.toggle('live', node.online === true);
  status.classList.toggle('down', node.online === false);
  select('.metrics').innerHTML = metricHtml(node.usage, ['CPU', 'MEM', 'DISK']);
  select('.barcode-id').textContent = node.ticketCode;
}

function renderCards() {
  const visible = [];
  const ids = new Set(nodes.map(node => node.id));
  for (const id of cards.keys()) {
    if (!ids.has(id)) cards.delete(id);
  }
  nodes.forEach((node, index) => {
    if (activeGroup !== null && activeGroup !== node.group) return;
    let entry = cards.get(node.id);
    if (!entry) {
      const ticket = ticketTemplate.content.firstElementChild.cloneNode(true);
      entry = { ticket, node: null };
      cards.set(node.id, entry);
      ticket.querySelector('.barcode').dataset.seed = index + 1;
      drawPaperCreases(ticket, node.id);
      connectTicket(ticket, () => entry.node);
      drawBarcode(ticket.querySelector('.barcode'));
    }
    updateTicket(entry, node);
    visible.push(entry.ticket);
  });
  if (visible.length !== visibleCards.length || visible.some((card, index) => card !== visibleCards[index])) {
    grid.replaceChildren(...visible);
    visibleCards = visible;
  }
}

function buildFilters() {
  const counts = new Map([[null, nodes.length]]);
  for (const { group } of nodes) counts.set(group, (counts.get(group) ?? 0) + 1);
  if (!counts.has(activeGroup)) activeGroup = null;
  if (groupButtons.length !== counts.size || groupButtons.some(({ group }) => !counts.has(group))) {
    groupButtons = Array.from(counts.keys(), group => {
      const button = document.createElement('button');
      button.className = 'filter';
      button.type = 'button';
      const count = document.createElement('span');
      button.append(document.createTextNode(group ?? '全部'), count);
      button.addEventListener('click', () => {
        activeGroup = group;
        buildFilters();
        renderCards();
      });
      return { group, button, count };
    });
    filters.replaceChildren(...groupButtons.map(({ button }) => button));
  }
  for (const { group, button, count } of groupButtons) {
    count.textContent = counts.get(group);
    button.setAttribute('aria-pressed', String(group === activeGroup));
  }
  filters.hidden = nodes.length === 0;
}

function renderSummary() {
  const online = nodes.filter(node => node.online === true).length;
  const offline = nodes.filter(node => node.online === false).length;
  document.querySelector('#summary').hidden = nodes.length === 0;
  document.querySelector('#summary').innerHTML =
    '<div class="summary-item"><span class="summary-label">在线节点</span><span class="summary-value live">'
    + '<span class="dot"></span>' + String(online).padStart(2, '0') + ' <small>/ '
    + String(nodes.length).padStart(2, '0') + '</small></span></div>'
    + '<div class="summary-item"><span class="summary-label">离线节点</span><span class="summary-value down">'
    + '<span class="dot"></span>' + String(offline).padStart(2, '0') + '</span></div>';
}

function updateTheme() {
  themeButton.setAttribute('aria-pressed', String(root.dataset.theme === 'dark'));
  drawIcons();
  for (const { ticket } of cards.values()) drawBarcode(ticket.querySelector('.barcode'));
}

themeButton.addEventListener('click', () => {
  root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
  try {
    localStorage.setItem('node-atlas-receipt-theme', root.dataset.theme);
  } catch {
    // The visible theme can still change when storage is unavailable.
  }
  updateTheme();
});

function updateFeed(clients, latest) {
  nodes = normalizeNodes(clients, latest);
  buildFilters();
  renderCards();
  renderSummary();
  if (dialog.open) {
    const current = nodes.find(node => node.id === detailId);
    if (current) details.update(current);
    else dialog.close();
  }
}

function showFeedState(message, error = false) {
  feedState.textContent = message;
  feedState.hidden = !message;
  feedState.classList.toggle('is-error', error);
}

async function refresh() {
  const [info, status] = await Promise.allSettled([
    getKomariData('/api/nodes'),
    getKomariData('/api/rpc2', 'common:getNodesLatestStatus'),
  ]);
  const requiresLogin = [info, status].some(result =>
    result.status === 'rejected' && result.reason?.requiresLogin);
  if (requiresLogin) {
    updateFeed([], null);
    showFeedState('请通过右上角「管理」登录 Komari 后查看节点。', true);
  } else if (info.status === 'fulfilled' && Array.isArray(info.value)) {
    const available = status.status === 'fulfilled' && typeof status.value === 'object' && !Array.isArray(status.value);
    updateFeed(info.value, available ? status.value : null);
    if (info.value.length === 0) showFeedState('暂无可见节点。');
    else showFeedState(available ? '' : '实时状态暂不可用，正在重试。', !available);
  } else {
    showFeedState('暂时无法读取节点，正在重试。', true);
  }
  window.setTimeout(refresh, 5000);
}

async function loadSiteName() {
  try {
    const { sitename } = await getKomariData('/api/public');
    if (typeof sitename === 'string' && sitename.trim()) {
      document.querySelector('.wordmark').textContent = sitename;
      document.title = sitename;
    }
  } catch {
    // 主标题可独立于监控接口读取，连接恢复后仍能正常展示节点。
  }
}

updateTheme();
void loadSiteName();
void refresh();
