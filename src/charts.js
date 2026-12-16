import { bytes, finite, percent } from './komari.js';

const colors = ['#914c26', '#2a6d67'];
const probeColors = ['#2e68aa', '#ad4c1f', '#22835d', '#864aa3', '#b13258', '#877120', '#00828e', '#685eae'];
const percentage = value => value.toFixed(1) + '%';
const integer = value => Math.round(value).toLocaleString('zh-CN');
const milliseconds = value => value.toFixed(0) + ' ms';
const resource = (used, total, fallback) => (record, hardware) =>
  percent(record[used], record[total] || hardware[fallback]);

export const resourceCharts = [
  ['CPU', [['占用', record => record.cpu]], percentage, 100],
  ['内存与交换', [['内存', resource('ram', 'ram_total', 'mem_total')], ['交换', resource('swap', 'swap_total', 'swap_total')]], percentage, 100],
  ['磁盘', [['占用', resource('disk', 'disk_total', 'disk_total')]], percentage, 100],
  ['GPU', [['占用', record => record.gpu]], percentage, 100],
  ['系统负载', [['1 分钟', record => record.load]], value => value.toFixed(2)],
  ['实时网速', [['下行', record => record.net_in], ['上行', record => record.net_out]], value => bytes(value, true)],
  ['连接数', [['TCP', record => finite(record.connections) ? Math.max(0, record.connections - (record.connections_udp || 0)) : null], ['UDP', record => record.connections_udp]], integer],
  ['进程数', [['进程', record => record.process]], integer],
];

export function chartRows(records) {
  return Array.isArray(records)
    ? records.map(record => ({ ...record, timestamp: Date.parse(record.time) }))
      .filter(record => Number.isFinite(record.timestamp)).sort((a, b) => a.timestamp - b.timestamp)
    : [];
}

const clock = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const dateClock = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const available = point => finite(point?.value) && point.value >= 0;

function element(tag, className, label) {
  const node = document.createElement(tag);
  node.className = className;
  if (label) node.textContent = label;
  return node;
}

export function createChart(definition, rows, hardware) {
  const [title, lines, format, ceiling = 0] = definition;
  const series = lines.map(([label, extract], i) => ({
    label, color: colors[i], points: rows.map(row => ({ timestamp: row.timestamp, value: extract(row, hardware) })),
  })).filter(line => line.points.some(available));
  return plotChart(title, series, format, ceiling);
}

export function createPingChart(tasks, records) {
  const pointsByTask = new Map(tasks.map(task => [String(task.id), []]));
  for (const row of chartRows(records)) {
    pointsByTask.get(String(row.task_id))?.push(row);
  }
  const series = tasks.map((task, i) => ({
    label: task.name,
    color: task.color ?? probeColor(i),
    points: pointsByTask.get(String(task.id)),
    interval: task.interval,
  }));
  return plotChart('探测延迟', series, milliseconds, 0);
}

export function probeColor(index) {
  return probeColors[index] ?? 'hsl(' + Math.round(index * 137.508 % 360) + ' 65% 36%)';
}

function plotChart(title, series, format, ceiling) {
  if (!series.some(line => line.points.some(available))) return null;
  for (const line of series) {
    const distances = line.points.slice(1).map((point, i) => point.timestamp - line.points[i].timestamp)
      .filter(distance => distance > 0).sort((a, b) => a - b);
    const median = distances[Math.floor(distances.length / 2)];
    const cadence = line.interval > 0 ? Math.max((median ?? 0), line.interval * 1000) : median;
    line.maxGap = cadence ? cadence * 3 : Infinity;
    line.latest = line.points.findLast(available);
  }

  const figure = element('figure', 'chart');
  const heading = element('figcaption', 'chart-heading', title);
  const canvas = element('canvas', 'chart-plot');
  const footer = element('p', 'chart-legend');
  canvas.width = 720;
  canvas.height = 198;
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', title + '趋势图');
  figure.append(heading, canvas, footer);

  const ink = getComputedStyle(document.documentElement).getPropertyValue('--paper-muted').trim();
  const context = canvas.getContext('2d');
  const left = 92, top = 12, right = 704, bottom = 166;
  const nonempty = series.filter(line => line.points.length);
  const first = Math.min(...nonempty.map(line => line.points[0].timestamp));
  const last = Math.max(...nonempty.map(line => line.points.at(-1).timestamp));
  const span = Math.max(1, last - first);
  const timeLabel = span >= 86400000 ? dateClock : clock;
  const x = timestamp => left + (timestamp - first) * (right - left) / span;
  const max = series.reduce((highest, line) => line.points.reduce(
    (value, point) => available(point) ? Math.max(value, point.value) : value, highest,
  ), Math.max(1, ceiling));
  const y = value => bottom - value * (bottom - top) / max;

  function closestPoint(line, timestamp) {
    if (timestamp === null) return line.latest;
    const closest = line.points.reduce((best, point) =>
      !best || Math.abs(point.timestamp - timestamp) < Math.abs(best.timestamp - timestamp) ? point : best, null);
    return closest && Math.abs(closest.timestamp - timestamp) <= line.maxGap ? closest : null;
  }

  function draw(active = null) {
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.font = '15px "IBM Plex Mono", monospace';
    context.fillStyle = ink;
    context.textAlign = 'right';
    for (const step of [0, .5, 1]) {
      const lineY = y(max * step);
      context.strokeStyle = '#92745546';
      context.beginPath();
      context.moveTo(left, lineY);
      context.lineTo(right, lineY);
      context.stroke();
      context.fillText(format(max * step), left - 8, lineY + 4);
    }
    context.textAlign = 'left';
    context.fillText(timeLabel.format(first), left, 191);
    context.textAlign = 'right';
    context.fillText(timeLabel.format(last), right, 191);
    if (active !== null) {
      context.strokeStyle = '#92745599';
      context.beginPath();
      context.moveTo(x(active), top);
      context.lineTo(x(active), bottom);
      context.stroke();
    }
    for (const line of series) {
      context.strokeStyle = line.color;
      context.fillStyle = line.color;
      context.lineWidth = 2.3;
      context.beginPath();
      let previous = null;
      for (const point of line.points) {
        if (!available(point)) {
          previous = null;
          continue;
        }
        if (previous !== null && point.timestamp - previous <= line.maxGap) {
          context.lineTo(x(point.timestamp), y(point.value));
        } else {
          context.moveTo(x(point.timestamp), y(point.value));
        }
        previous = point.timestamp;
      }
      context.stroke();
      const highlight = closestPoint(line, active);
      if (available(highlight)) {
        context.beginPath();
        context.arc(x(highlight.timestamp), y(highlight.value), 3.6, 0, Math.PI * 2);
        context.fill();
      }
    }
    footer.replaceChildren(...series.map(line => {
      const point = closestPoint(line, active);
      const label = element('span', 'chart-key', line.label + ' ' + (available(point) ? format(point.value) : '—'));
      label.style.setProperty('--series', line.color);
      return label;
    }));
    if (active !== null) footer.prepend(element('time', 'chart-time', timeLabel.format(active)));
  }

  draw();
  canvas.addEventListener('pointermove', event => {
    const bounds = canvas.getBoundingClientRect();
    const cursor = (event.clientX - bounds.left) * canvas.width / bounds.width;
    const progress = Math.max(0, Math.min(1, (cursor - left) / (right - left)));
    draw(first + progress * span);
  });
  canvas.addEventListener('pointerleave', () => draw());
  return figure;
}
