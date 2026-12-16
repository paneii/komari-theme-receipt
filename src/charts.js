import { bytes, finite, percent } from './komari.js';

const colors = ['#914c26', '#2a6d67'];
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
export const pingChart = ['探测延迟', [['延迟', record => record.value]], milliseconds];

export function chartRows(records) {
  return Array.isArray(records)
    ? records.map(record => ({ ...record, timestamp: Date.parse(record.time) }))
      .filter(record => Number.isFinite(record.timestamp)).sort((a, b) => a.timestamp - b.timestamp)
    : [];
}

const clock = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const dateClock = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const valueAt = (series, index) => series.values[index];

function element(tag, className, label) {
  const node = document.createElement(tag);
  node.className = className;
  if (label) node.textContent = label;
  return node;
}

export function createChart(definition, rows, hardware) {
  const [title, lines, format, ceiling = 0] = definition;
  const series = lines.map(([label, extract], i) => ({
    label, color: colors[i], values: rows.map(row => extract(row, hardware)),
  })).filter(line => line.values.some(value => finite(value) && value >= 0));
  if (!series.length) return null;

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
  const first = rows[0].timestamp;
  const span = Math.max(1, rows.at(-1).timestamp - first);
  const timeLabel = span >= 86400000 ? dateClock : clock;
  const x = row => left + (row.timestamp - first) * (right - left) / span;
  const max = Math.max(1, ceiling, ...series.flatMap(line => line.values.filter(finite)));
  const y = value => bottom - value * (bottom - top) / max;
  const distances = rows.slice(1).map((row, i) => row.timestamp - rows[i].timestamp)
    .filter(distance => distance > 0).sort((a, b) => a - b);
  const maxGap = distances.length ? distances[Math.floor(distances.length / 2)] * 3 : Infinity;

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
    context.fillText(timeLabel.format(rows.at(-1).timestamp), right, 191);
    for (const line of series) {
      context.strokeStyle = line.color;
      context.fillStyle = line.color;
      context.lineWidth = 2.3;
      context.beginPath();
      let previous = null;
      rows.forEach((row, i) => {
        const value = valueAt(line, i);
        if (!finite(value) || value < 0) {
          previous = null;
          return;
        }
        if (previous !== null && row.timestamp - previous <= maxGap) context.lineTo(x(row), y(value));
        else context.moveTo(x(row), y(value));
        previous = row.timestamp;
      });
      context.stroke();
      const highlight = active ?? line.values.findLastIndex(value => finite(value) && value >= 0);
      const value = valueAt(line, highlight);
      if (finite(value) && value >= 0) {
        context.beginPath();
        context.arc(x(rows[highlight]), y(value), 3.6, 0, Math.PI * 2);
        context.fill();
      }
    }
    footer.replaceChildren(...series.map(line => {
      const index = active ?? line.values.findLastIndex(value => finite(value) && value >= 0);
      const value = valueAt(line, index);
      const label = element('span', 'chart-key', line.label + ' ' + (finite(value) && value >= 0 ? format(value) : '—'));
      label.style.setProperty('--series', line.color);
      return label;
    }));
    if (active !== null) footer.prepend(element('time', 'chart-time', timeLabel.format(rows[active].timestamp)));
  }

  draw();
  canvas.addEventListener('pointermove', event => {
    const bounds = canvas.getBoundingClientRect();
    const cursor = (event.clientX - bounds.left) * canvas.width / bounds.width;
    const closest = rows.reduce((best, row, i) => Math.abs(x(row) - cursor) < Math.abs(x(rows[best]) - cursor) ? i : best, 0);
    draw(closest);
  });
  canvas.addEventListener('pointerleave', () => draw());
  return figure;
}
