import { bytes, finite, getNodeHistory } from './komari.js';
import { chartRows, createChart, pingChart, resourceCharts } from './charts.js';

const logos = {
  debian: 'os-debian.svg', ubuntu: 'os-ubuntu.svg', alpine: 'os-alpine.webp',
  arch: 'os-arch.svg', centos: 'os-centos.svg', fedora: 'os-fedora.svg',
  'red hat': 'os-redhat.svg', windows: 'os-windows.svg', rocky: 'os-rocky.svg',
  almalinux: 'os-alma.svg', freebsd: 'os-freebsd.svg', macos: 'os-macos.svg',
  opensuse: 'os-openSUSE.svg', mint: 'os-mint.svg', nixos: 'os-nix.svg',
  openwrt: 'os-openwrt.svg', armbian: 'os-armbian.svg', kali: 'os-kail.svg',
  linux: 'linux.svg',
};
const missing = '—';
const time = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'medium' });
const loadRanges = [[0, '实时'], [1, '1 小时'], [6, '6 小时'], [24, '24 小时'], [72, '3 天'], [168, '7 天'], [720, '30 天']];
const statusLabel = value => value === null ? '状态未知' : value ? '在线' : '离线';
const number = value => finite(value) && value >= 0 ? value.toLocaleString('zh-CN') : missing;
const load = value => finite(value) && value >= 0 ? value.toFixed(2) : missing;
const latency = value => finite(value) && value >= 0 ? value.toFixed(0) + ' ms' : missing;
const toggleClass = (node, name, condition) => node.classList.toggle(name, condition);

function osIcon(system) {
  const basename = Object.entries(logos).find(([name]) => new RegExp('\\b' + name + '\\b', 'i').test(system))?.[1] || 'TablerHelp.svg';
  const image = document.createElement('img');
  image.className = 'os-icon';
  image.alt = '';
  image.src = new URL('./icons/' + basename, import.meta.url);
  return image;
}

function flag(code) {
  return /^[A-Z]{2}$/.test(code)
    ? String.fromCodePoint(...Array.from(code, letter => letter.charCodeAt(0) + 0x1f1a5))
    : '';
}

function isoDate(value) {
  const date = Date.parse(value);
  return Number.isFinite(date) && date > 0 ? time.format(date) : missing;
}

function capacity(used, total) {
  return total === 0 ? '未启用' : [bytes(used) ?? missing, bytes(total) ?? missing].join(' / ');
}

function trafficLimit(node) {
  const { traffic_limit: limit, traffic_limit_type: type } = node.hardware;
  if (limit === 0) return '不限量';
  if (!finite(limit) || limit < 0) return missing;
  const [down, up] = [node.snapshot?.net_total_down, node.snapshot?.net_total_up];
  const total = finite(down) && finite(up);
  const selected = { down, up, sum: total ? down + up : null, max: total ? Math.max(down, up) : null };
  const labels = { down: '下行', up: '上行', sum: '双向合计', max: '双向最大值' };
  const used = Object.hasOwn(selected, type) ? selected[type] : null;
  const label = Object.hasOwn(labels, type) ? labels[type] : '';
  const description = [label, bytes(limit)].filter(Boolean).join(' · ');
  return finite(used) ? description + ' · 已用 ' + (used / limit * 100).toFixed(1) + '%' : description;
}

function hardwareRows(node) {
  const host = node.hardware;
  const stats = node.online ? node.snapshot : {};
  const cpu = [host.cpu_name, host.cpu_cores > 0 ? host.cpu_cores + ' 核' : ''].filter(Boolean).join(' · ');
  return [
    ['处理器', cpu],
    ['架构', host.arch],
    ['虚拟化', host.virtualization],
    ['GPU', host.gpu_name || stats.gpu_detailed_info?.map(gpu => gpu.name).filter(Boolean).join('、')],
    ['操作系统', node.system, osIcon(node.system)],
    ['内核', host.kernel_version],
    ['内存', capacity(stats.ram, stats.ram_total || host.mem_total)],
    ['交换空间', capacity(stats.swap, stats.swap_total || host.swap_total)],
    ['磁盘', capacity(stats.disk, stats.disk_total || host.disk_total)],
    ['负载 1 / 5 / 15 分钟', [stats.load, stats.load5, stats.load15].map(load).join(' / ')],
    ['运行时长', node.uptime],
    ['最近上报', isoDate(node.snapshot?.time)],
    ['进程数', number(stats.process)],
    ['连接 TCP / UDP', number(finite(stats.connections) ? Math.max(0, stats.connections - (stats.connections_udp || 0)) : null) + ' / ' + number(stats.connections_udp)],
  ];
}

function renderRows(list, rows) {
  list.replaceChildren(...rows.map(([label, value, icon]) => {
    const item = document.createElement('div');
    const term = document.createElement('dt');
    const description = document.createElement('dd');
    term.textContent = label;
    if (icon) term.prepend(icon);
    description.textContent = value || missing;
    item.append(term, description);
    return item;
  }));
}

function options(select, entries, value) {
  select.replaceChildren(...entries.map(([id, label]) => new Option(label, id)));
  select.value = String(value);
}

export function createDetails(dialog, renderMetrics, renderNetwork) {
  const find = selector => dialog.querySelector(selector);
  const history = find('#detail-history');
  const status = find('#history-status');
  const chartContainer = find('#history-charts');
  const range = find('#history-range');
  const target = find('#history-target');
  const targetLabel = find('#history-target-label');
  let node = null;
  let pending;
  let view = 'overview';
  let historyData;
  let liveRows = [];

  function setMessage(message) {
    status.textContent = message;
    status.hidden = !message;
  }

  function showResourceCharts(rows) {
    const plots = resourceCharts.filter(([title]) => title !== 'GPU' || node.hardware.gpu_name || rows.some(row => row.gpu > 0))
      .map(definition => createChart(definition, rows, node.hardware)).filter(Boolean);
    chartContainer.replaceChildren(...plots);
    setMessage(plots.length ? '' : '该时段还没有资源记录。');
  }

  function showPingChart() {
    const task = historyData.tasks?.find(item => String(item.id) === target.value);
    const rows = Array.isArray(historyData.records) ? historyData.records.filter(item => String(item.task_id) === target.value) : [];
    const graph = createChart(pingChart, chartRows(rows), node.hardware);
    const list = document.createElement('dl');
    list.className = 'detail-info ping-summary';
    const measured = finite(task?.total) ? task.total > 0 : rows.length > 0;
    renderRows(list, [
      ['最新延迟', measured ? latency(task?.latest) : missing],
      ['平均延迟', measured && task?.loss !== 100 ? latency(task?.avg) : missing],
      ['最低延迟', measured && task?.loss !== 100 ? latency(task?.min) : missing],
      ['最高延迟', measured && task?.loss !== 100 ? latency(task?.max) : missing],
      ['丢包率', measured && finite(task?.loss) ? task.loss.toFixed(1) + '%' : missing],
    ]);
    chartContainer.replaceChildren(...(graph ? [list, graph] : [list]));
    setMessage(graph ? '' : measured ? '该时段没有成功的探测。' : '该目标在此时段没有探测记录。');
  }

  function appendLive() {
    const latest = node.online ? node.snapshot : null;
    const timestamp = Date.parse(latest?.time);
    if (Number.isFinite(timestamp) && timestamp > (liveRows.at(-1)?.timestamp ?? 0)) {
      liveRows = [...liveRows.slice(-149), { ...latest, timestamp }];
      showResourceCharts(liveRows);
    }
  }

  async function fetchHistory() {
    pending?.abort();
    historyData = null;
    liveRows = [];
    targetLabel.hidden = true;
    chartContainer.replaceChildren();
    if (!node || view === 'overview') return;
    const request = new AbortController();
    pending = request;
    const hours = Number(range.value);
    const id = node.id;
    const type = view;
    setMessage('正在读取记录…');
    try {
      const result = await getNodeHistory(id, type, hours, request.signal);
      if (request.signal.aborted) return;
      historyData = result;
      if (type === 'load') {
        const records = Array.isArray(result.records) ? result.records : result.records?.[id];
        liveRows = chartRows(records).slice(hours ? 0 : -150);
        showResourceCharts(liveRows);
        if (!hours) appendLive();
      } else {
        const tasks = Array.isArray(result.tasks) ? result.tasks : [];
        const targets = tasks.map(task => [task.id, task.name || '探测 ' + task.id]);
        if (!targets.length) {
          setMessage('这个节点还没有配置网络探测。');
          return;
        }
        options(target, targets, tasks.find(task => task.default_on)?.id ?? tasks[0].id);
        targetLabel.hidden = false;
        showPingChart();
      }
    } catch (error) {
      if (!request.signal.aborted) setMessage(error.requiresLogin ? '请登录后查看记录。' : '读取失败，切换时段可重试。');
    }
  }

  function select(next) {
    view = next;
    find('#detail-overview').hidden = view !== 'overview';
    history.hidden = view === 'overview';
    for (const button of dialog.querySelectorAll('[data-detail-view]')) {
      button.setAttribute('aria-pressed', String(button.dataset.detailView === view));
    }
    options(range, view === 'load' ? loadRanges : loadRanges.slice(1), view === 'load' ? 0 : 24);
    void fetchHistory();
  }

  function renderOverview() {
    find('#detail-metrics').innerHTML = renderMetrics(node.usage);
    find('#detail-network').innerHTML = renderNetwork(node);
    renderRows(find('#detail-info'), hardwareRows(node));
    renderRows(find('#detail-traffic'), [['流量限额', trafficLimit(node)]]);
  }

  function update(next) {
    const headerChanged = !node || node.id !== next.id || node.name !== next.name
      || node.system !== next.system || node.online !== next.online || node.code !== next.code || node.group !== next.group;
    node = next;
    if (headerChanged) {
      find('#detail-name').textContent = node.name;
      const badge = document.createElement('span');
      badge.className = 'detail-status';
      badge.textContent = statusLabel(node.online);
      toggleClass(badge, 'live', node.online === true);
      toggleClass(badge, 'down', node.online === false);
      const info = document.createElement('span');
      info.className = 'detail-origin';
      info.append([flag(node.code), node.code, node.group].filter(Boolean).join(' '), osIcon(node.system), node.system);
      find('#detail-meta').replaceChildren(badge, info);
    }
    if (view === 'overview') renderOverview();
    else if (view === 'load' && range.value === '0' && historyData) appendLive();
  }

  for (const button of dialog.querySelectorAll('[data-detail-view]')) {
    button.addEventListener('click', () => {
      if (button.dataset.detailView !== view) {
        select(button.dataset.detailView);
        if (view === 'overview') renderOverview();
      }
    });
  }
  range.addEventListener('change', fetchHistory);
  target.addEventListener('change', showPingChart);
  dialog.addEventListener('close', () => {
    pending?.abort();
    node = null;
  });
  return {
    open(next) {
      select('overview');
      update(next);
      dialog.showModal();
    },
    update,
  };
}
