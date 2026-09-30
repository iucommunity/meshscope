# MeshScope: Wi-Fi HaLow mesh monitor

A desktop app that monitors every mesh point in an **HT-H7608 Wi-Fi HaLow mesh**
(one mesh gate, many mesh points) from a PC on the gate's network. It tracks
live reachability, latency, jitter, packet loss, signal strength and multi-hop
topology, grouped by IP.

Built with Electron, React, TypeScript, Tailwind CSS and Framer Motion. It runs
as a single program with no server to manage.

---

## Quick start

```bash
npm install          # once
npm run demo         # try it now with a simulated 16-node mesh (no hardware)
npm start            # monitor your real mesh
```

To produce a single portable `MeshScope.exe`, run `npm run dist`. The file
appears in `release/`.

## Connecting to your mesh

1. Connect this PC to the mesh gate's network, by Ethernet or Wi-Fi, so it gets
   an address in the same subnet as the mesh points.
2. Open **Settings** and fill in:
   - **Mesh gate → Gate IP address**: the HT-H7608 configured as mesh gate,
     for example `192.168.200.1`.
   - **Discovery → Mesh subnets**: the DHCP range the gate hands out, for
     example `192.168.200.0/24`.
   - **IP groups**: named IP ranges such as `Zone A → 192.168.200.0/26`.
3. Click **Save & restart**. Discovered mesh points appear within a few
   seconds.

### How mesh points are found

| Method | What it does |
|---|---|
| **Ping sweep + ARP** (default) | Pings every address in the subnets, then reads the PC's ARP table to learn each responder's MAC. |
| **ARP cache only** | Passive. Uses only what the PC's ARP table already knows. |
| **Static list** | Only the IPs listed under *Always monitor*. |

Each node is **identified by MAC**, so its history survives a DHCP renumbering
(the app logs an *Address changed* event). Nodes are **displayed and grouped by
IP**. If a MAC isn't visible (for example, the PC reaches the mesh through a
router), the node is tracked by IP until a MAC shows up.

### Grouping

Use the *Group by* control above the node list. The options are **IP range**
(your named groups; anything outside them falls back to its /24),
**/24 subnet**, **Status**, **Hop depth** or **None**.

### Optional: radio telemetry from the gate (SSH)

Ping only measures reachability and latency. If your HT-H7608 firmware allows
SSH, enable **Settings → Gate SSH telemetry** and MeshScope will also read:

- `iw dev wlan0 station dump`: RSSI, TX/RX PHY rate, retries and failures per peer
- `iw dev wlan0 mpath dump`: the mesh path table, which shows who relays for whom
  and turns the topology view into a real multi-hop tree
- `/tmp/dhcp.leases`: hostnames

All three commands can be edited. Set the interface name to match your firmware
(`wlan0`, `mesh0`, `ah0`, …).

## Health model

Every probe cycle (default 5 s) sends 3 echo requests to each node.

| Status | Rule |
|---|---|
| **Online** | Replying, and within every threshold |
| **Degraded** | Loss ≥ 5 % (1-minute rolling), RTT > 250 ms, or RSSI < −75 dBm |
| **Unstable** | Healthy right now, but dropped 3 or more times in the last hour |
| **Offline** | No reply for 30 s |

To stop marginal links from flapping, a change must hold for **2 probes**
(degraded or unstable) or **3 probes** (back to online) before it's declared.
Going offline, and coming back from offline, are reported immediately.

Each node also gets a **0–100 score** that combines latency, loss, jitter,
signal and 1-hour uptime. The mesh health figure is the average of all node
scores. Every threshold can be changed in Settings.

## Features

- **Overview**: gate status, mesh health, KPIs, and node cards grouped by IP
  with live sparklines, plus a live activity feed.
- **Topology**: a radial map with the gate at the center and one ring per hop.
  Line weight shows signal strength, animated dots show probe traffic, and
  shaded sectors mark IP groups. Scroll to zoom, drag to pan.
- **Mesh points**: a sortable, groupable table with CSV export.
- **Events**: the log of joins, drops, degradations and recoveries, plus an
  alerts-per-hour chart.
- **Node detail**: RTT, loss and availability history (15 min to 24 h), the
  radio link, the path to the gate, a live 10-ping link test, and editable
  labels.
- **Recording**: click **● Record** in the title bar to capture every
  connection state, one row per mesh point (plus the gate) on every probe
  cycle. **Stop** opens a Save dialog for the CSV. If you cancel the dialog,
  the recording stays available to save or discard from the title bar.
  Closing the app during a recording asks you to save first. See
  [Recording CSV columns](#recording-csv-columns).
- **Desktop notifications** when a node drops or recovers while the app is in
  the background.
- **Ctrl+K** jumps to any node by IP, MAC or name. **Ctrl+1…5** switches views.
- Dark and light themes. Animations are always on by default. Set
  **Settings → Appearance → Animations** to *Follow system* to honor the
  Windows animation-effects setting.

Data (settings, labels, 24 h history, events) is stored in
`%APPDATA%\MeshScope`. Use **Settings → Data folder** to open it.

## Recording CSV columns

The file is UTF-8 with a BOM, so Excel opens it directly, including Korean
labels. Rows are written to disk as they're captured, so long recordings don't
use up memory.

| Column | Meaning |
|---|---|
| `timestamp`, `epoch_ms`, `cycle` | When the probe cycle ran (local time and Unix ms) and its sequence number |
| `role` | `gate` or `point` |
| `ip`, `mac`, `name`, `group` | Identity. `group` is the IP range the node falls in |
| `status`, `reachable` | Online / degraded / unstable / offline, and whether this probe got any reply (1/0) |
| `echo_sent`, `echo_received`, `probe_loss_pct` | This probe's raw echo counts and loss |
| `rtt_avg_ms`, `rtt_min_ms`, `rtt_max_ms`, `jitter_ms` | This probe's round-trip times |
| `loss_1min_pct`, `uptime_1h_pct`, `drops_1h`, `score` | Rolling health figures at that moment |
| `rssi_dbm`, `tx_rate_mbps`, `rx_rate_mbps` | Radio telemetry (only with gate SSH enabled) |
| `hops`, `via_ip` | Hops to the gate, and the next hop toward it |
| `reasons` | Why the node isn't online (e.g. `Weak signal -83 dBm`) |
| `event` | Any state change that happened in this cycle (e.g. `Stopped responding — link lost`) |

## Project layout

```
electron/
  main.cjs              window, IPC, notifications
  preload.cjs           the safe bridge the UI talks through
  monitor/
    engine.cjs          discovery, probing, scoring, events, history
    probe.cjs           system ping + ARP parsing (works on localized Windows)
    gate.cjs            SSH telemetry from the gate (iw / dnsmasq parsers)
    simulator.cjs       the demo mesh
    settings.cjs        settings file + CIDR helpers
    recorder.cjs        connection-state recording to CSV
src/
  views/                Overview, Topology, Nodes, Events, Settings
  components/           cards, charts, drawer, shell, primitives
```

## Development

```bash
npm run dev     # Vite dev server + Electron with hot reload
npm run build   # type-check + production UI build
```

## Troubleshooting

- **No mesh points found.** Make sure this PC can `ping` the gate and one mesh
  point from a terminal. Check that the subnet in Settings matches the gate's
  DHCP range.
- **Every node shows "MAC pending".** The PC isn't on the same layer-2 segment
  as the mesh, so ARP can't see the nodes. Monitoring still works by IP. To
  get MACs and hostnames, enable SSH telemetry.
- **Signal shows "—".** RSSI only comes from the gate. Enable SSH telemetry.
