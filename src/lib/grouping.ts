import type { MeshNode, Status } from '../types';
import { STATUS } from './status';
import { ipKey } from './format';

export type GroupBy = 'zone' | 'subnet' | 'status' | 'hops' | 'none';

export const GROUP_OPTIONS: { id: GroupBy; label: string }[] = [
  { id: 'zone', label: 'IP range' },
  { id: 'subnet', label: '/24 subnet' },
  { id: 'status', label: 'Status' },
  { id: 'hops', label: 'Hop depth' },
  { id: 'none', label: 'None' },
];

export interface NodeGroup {
  key: string;
  title: string;
  subtitle: string | null;
  nodes: MeshNode[];
  order: number;
}

function subnet24(ip: string | null) {
  if (!ip) return 'Unassigned';
  const p = ip.split('.');
  return `${p[0]}.${p[1]}.${p[2]}.0/24`;
}

/** Group mesh points. Default is by IP (configured CIDR ranges, falling back to /24). */
export function groupNodes(nodes: MeshNode[], by: GroupBy): NodeGroup[] {
  const map = new Map<string, NodeGroup>();
  const put = (key: string, title: string, subtitle: string | null, order: number, n: MeshNode) => {
    let g = map.get(key);
    if (!g) map.set(key, (g = { key, title, subtitle, nodes: [], order }));
    g.nodes.push(n);
    g.order = Math.min(g.order, order);
  };
  for (const n of nodes) {
    if (by === 'zone') put(n.group, n.group, n.groupCidr !== n.group ? n.groupCidr : null, ipKey(n.ip), n);
    else if (by === 'subnet') put(subnet24(n.ip), subnet24(n.ip), null, ipKey(n.ip), n);
    else if (by === 'status') put(n.status, STATUS[n.status].label, null, STATUS[n.status].rank, n);
    else if (by === 'hops') put(`h${n.hops}`, n.hops === 1 ? 'Direct to gate' : `${n.hops} hops`, n.hops === 1 ? '1 hop' : 'via relay', n.hops, n);
    else put('all', 'All mesh points', null, 0, n);
  }
  const groups = [...map.values()].sort((a, b) => a.order - b.order);
  groups.forEach((g) => g.nodes.sort((a, b) => ipKey(a.ip) - ipKey(b.ip)));
  return groups;
}

export function countBy(nodes: MeshNode[]) {
  const c: Record<Status, number> = { online: 0, degraded: 0, unstable: 0, offline: 0, unknown: 0 };
  nodes.forEach((n) => c[n.status]++);
  return c;
}

export function matches(n: MeshNode, q: string) {
  if (!q) return true;
  const s = q.toLowerCase();
  return [n.ip, n.mac, n.label, n.hostname, n.group].some((v) => v && v.toLowerCase().includes(s));
}
