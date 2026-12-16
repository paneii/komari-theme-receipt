export async function getKomariData(path, rpcMethod, params, signal) {
  const timeout = AbortSignal.timeout(8000);
  const response = await fetch(path, {
    cache: 'no-store',
    credentials: 'same-origin',
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    ...(rpcMethod && {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: rpcMethod, params }),
    }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload.status === 'error' || payload.error) {
    const error = new Error(payload.error?.message || payload.message || 'Komari HTTP ' + response.status);
    error.requiresLogin = [401, 403].includes(response.status)
      || [-32040, -32041].includes(payload.error?.code);
    throw error;
  }
  const result = rpcMethod ? payload.result : payload.data;
  if (result == null) throw new Error('Komari returned an empty response');
  return result;
}

export const finite = value => typeof value === 'number' && Number.isFinite(value);

export function percent(used, total) {
  return finite(used) && used >= 0 && finite(total) && total > 0 ? used / total * 100 : null;
}

export function bytes(value, speed) {
  if (!finite(value) || value < 0) return null;
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB'];
  const level = value < 1 ? 0 : Math.min(units.length - 1, Math.floor(Math.log(value) / Math.log(1024)));
  const amount = value / 1024 ** level;
  const text = amount.toFixed(level === 0 || amount >= 100 ? 0 : amount >= 10 ? 1 : 2);
  return text + ' ' + units[level] + (speed ? '/s' : '');
}

function formatUptime(seconds) {
  if (!finite(seconds) || seconds < 0) return null;
  if (seconds >= 86400) return Math.floor(seconds / 86400) + ' 天';
  if (seconds >= 3600) return Math.floor(seconds / 3600) + ' 小时';
  if (seconds >= 60) return Math.floor(seconds / 60) + ' 分钟';
  return Math.floor(seconds) + ' 秒';
}

function regionName(value) {
  const region = String(value || '').trim();
  if (/^[a-z]{2}$/i.test(region)) return region.toUpperCase();
  const letters = region.match(/[\u{1F1E6}-\u{1F1FF}]{2}/u)?.[0];
  return letters
    ? Array.from(letters, letter => String.fromCharCode(letter.codePointAt(0) - 0x1F1E6 + 65)).join('')
    : region;
}

export function normalizeNodes(clients, latest) {
  return clients.filter(client => typeof client?.uuid === 'string' && client.uuid)
    .sort((first, second) => (first.weight ?? 0) - (second.weight ?? 0))
    .map(client => {
      const snapshot = latest && Object.hasOwn(latest, client.uuid) ? latest[client.uuid] : undefined;
      const sample = snapshot?.online === true ? snapshot : {};
      const system = String(client.os || '未知系统');
      const code = regionName(client.region);
      const systemFamily = system.match(/\b(Debian|Ubuntu|Alpine|Windows|Fedora|CentOS|Rocky|Arch|FreeBSD|macOS)\b/i)?.[0];
      return {
        id: client.uuid,
        name: client.name || client.uuid,
        group: client.group?.trim() || '未分组',
        code,
        system,
        hardware: client,
        snapshot,
        systemLabel: systemFamily ? systemFamily[0].toUpperCase() + systemFamily.slice(1).toLowerCase() : system,
        online: latest ? snapshot?.online === true : null,
        ticketCode: [code, client.uuid.slice(0, 8)].filter(Boolean).join('-').toUpperCase(),
        uptime: formatUptime(sample.uptime),
        loadAverage: finite(sample.load) && sample.load >= 0 ? sample.load.toFixed(2) : null,
        usage: [
          finite(sample.cpu) && sample.cpu >= 0 ? sample.cpu : null,
          percent(sample.ram, sample.ram_total || client.mem_total),
          percent(sample.disk, sample.disk_total || client.disk_total),
        ],
        rate: [bytes(sample.net_in, true), bytes(sample.net_out, true)],
        traffic: [bytes(snapshot?.net_total_down, false), bytes(snapshot?.net_total_up, false)],
      };
    });
}

export async function getNodeHistory(id, type, hours, signal) {
  const rpc = (method, params) => getKomariData('/api/rpc2', method, params, signal);
  if (type === 'load' && hours === 0) {
    return rpc('common:getNodeRecentStatus', { uuid: id });
  }
  return rpc('common:getRecords', { uuid: id, type, hours, maxCount: 600 });
}
