# MeshScope: HaLow mesh link monitor

A desktop app that connects to **Wi-Fi HaLow mesh gates** (Heltec HT-H7608,
and other OpenWrt-based HaLow gates) and shows every mesh point linked to each
one, **as the gate sees each link**:

- RSSI, noise and **SNR**
- **TX / RX PHY rate**, MCS and bandwidth
- Live traffic, TX retries and failures
- A 0–100 link-quality score, and how long each link has been up

It monitors **several mesh networks at once**, one gate per mesh, side by
side. It also shows mesh points reached through a relay (multi-hop).
Everything comes from the gates themselves, not from this PC's network.

Built with Electron, React, TypeScript, Tailwind CSS and Framer Motion.

---

## Quick start

```bash
npm install          # once
npm run demo         # two simulated gates (two meshes), no hardware needed
npm start            # then add your real gates
```

`npm run dist` builds both Windows packages in `release/`:

- `MeshScope-Setup-1.0.0.exe`: an installer. It installs for the current user,
  adds Start-menu and desktop shortcuts, and starts instantly.
- `MeshScope-Portable-1.0.0.exe`: a single file that runs without installing.
  It unpacks itself on each launch, so it starts a few seconds slower.

## Runs fully offline

MeshScope needs no internet connection at any point while running:

- **The UI is built into the app.** Fonts, icons and scripts ship inside it;
  nothing loads from a CDN.
- **The only network traffic is to your gate**, on your local network, from
  the app's main process.
- **No telemetry, update checks or crash uploads.** Chromium's spell-check
  dictionary download is disabled.
- **As a safeguard,** any request the UI makes to a remote host is blocked and
  logged. In testing, a full session produced zero outbound connections.
- **All data stays in `%APPDATA%\MeshScope`:** settings, labels, saved
  gates (passwords encrypted with Windows DPAPI) and in-progress recordings.

**Moving to an offline PC:** copy either `.exe` from `release/`. Nothing else is
required. Windows SmartScreen may warn on first launch because the app isn't
code-signed; choose *More info → Run anyway*.

**Building from source offline:** `npm install` and the first `npm run dist`
download packages and Electron build tools once. After that they're cached
(`%LOCALAPPDATA%\npm-cache`, `%LOCALAPPDATA%\electron`,
`%LOCALAPPDATA%\electron-builder\Cache`), and builds work without a
connection: `npm ci --offline && npm run dist`.

**Resource use:** about 1–2% CPU and roughly 400 MB of RAM while polling a
12-point mesh every 2 s, measured across all of the app's processes.

## Adding and connecting gates

Each mesh network has its own gate. Add one entry per gate:

1. Make sure this PC can open each gate's web page, for example
   `http://192.168.100.1`. You can use the gate's 2.4 GHz AP, Ethernet, or the
   same LAN.
2. Click **+** in the **Mesh gates** panel and fill in:
   - **Name**: how it appears in the list, for example *North site*.
   - **Gate address**: the gate's IP, for example `192.168.100.1`.
   - **Mesh ID**: the mesh to monitor. Leave it blank to use whichever mesh the
     gate runs.
   - **Mesh passphrase** (optional): MeshScope checks it against the gate's
     configuration and tells you whether it matches. **It never changes
     anything on the gate.**
   - **Admin user / password**: the gate's web-page login (Heltec default
     `root` / `heltec.org`).
   - **Mesh interface**: leave it blank. MeshScope finds it automatically.
   - **Poll interval**, and **Connect when MeshScope starts**.
3. Click **Save & connect**.

Gates are saved, and passwords are encrypted with Windows' built-in encryption
(DPAPI). Each gate connects, polls and reconnects on its own, so one gate going
offline never affects the others. Use **Connect all** / **Disconnect all** to
control every gate at once.

**Viewing:** pick **All gates** to see every mesh together. The summary covers
all gates, and the table groups each gate's mesh points under its own header.
Click a gate in the list to focus on it alone. The **Activity** log, toasts
and desktop notifications always say which gate an event came from.

To try it without hardware, use `demo` and `demo2` as addresses. They're two
simulated sites: mesh `HaLowMesh` (passphrase `halow1234`) and mesh `FarmMesh`
(passphrase `farm5678`). `npm run demo` adds both automatically.

### Finding the mesh interface

Different hardware and firmware name the mesh interface differently. The
HT-H7608 V2.0 uses `wlan0`, V1.1 uses `mesh0`, and newer OpenWrt uses names
like `phy1-mesh0`. MeshScope never assumes a name. It gathers candidates from
every source the login is allowed to read, in this order:

1. the **Mesh interface** field, if you filled it in
2. `luci-rpc getWirelessDevices`, what LuCI's own Wireless page uses
3. the wireless config (`uci`), where `option ifname` names the interface
4. the kernel's interface lists (`iwinfo devices`, `luci-rpc getNetworkDevices`)
5. well-known names, probed one by one (`mesh0`, `wlan0`, `phy*-mesh0`, …)

It then checks each candidate on the gate. The interface must report *Mesh
Point* mode and run the requested mesh ID. If the gate won't report the
mode, MeshScope checks the station list instead: mesh peers carry 802.11s
peer-link fields, which access-point clients never have. **Diagnostics → Mesh
interface discovery** shows each source and candidate, and why it was
accepted or rejected.

### How it reads the gate

The HT-H7608 runs OpenWrt with the LuCI web interface. MeshScope logs in to the
same web API (`/ubus`) the browser page uses, then reads:

| Data | Source on the gate |
|---|---|
| Mesh interface, mesh ID, channel, config | `luci-rpc getWirelessDevices` (the call LuCI's own Wireless page uses), with `iwinfo devices` as a fallback |
| Live channel, frequency, TX power, noise floor | `iwinfo info`, if the login is allowed it |
| Per-peer signal, noise, TX/RX rate, MCS, bandwidth, packets, retries, failures, inactive and connected time, peer-link state | `iwinfo assoclist` |
| Mesh point IP addresses and hostnames | `luci-rpc getDHCPLeases` / `getHostHints` |
| Relayed (multi-hop) mesh points and path metrics | `iw dev <mesh> mpath dump`, if the gate allows it |
| Passphrase check, bandwidth | `uci get wireless` (read-only) |
| Model, firmware, uptime, load, memory | `system board` / `system info` |

If your firmware answers differently, open **Diagnostics** (in the gate panel,
or from a connection error). It shows every call and the gate's raw reply.
**Copy all** puts it on the clipboard so it can be shared.

## Link quality

Each direct link gets a 0–100 score. SNR accounts for 75% of it, and the
retry and failure rates measured between polls account for the rest.

| Level | Score |
|---|---|
| **Excellent** | ≥ 80 |
| **Good** | 60–79 |
| **Fair** | 40–59 |
| **Poor** | < 40 |
| **Lost** | the peer left the gate's station list |
| **Relayed** | reached through another mesh point; the gate has no direct radio link to it |

A level change must hold for 2 polls before it's reported, so marginal links
don't flap. Lost and restored links are reported immediately.

## Recording

Click **● Record** in the title bar while any gate is connected. A recording
covers **every connected gate**. **Stop** asks where to save and writes a
folder of CSV files there:

```
2-meshes_2026-10-14_10-20-33/
  North_site_HaLowMesh/                one folder per gate
    192.168.100.11_north-tower.csv     one file per mesh point
    192.168.100.12_north-pump-01.csv
    ...
  Farm_site_FarmMesh/
    192.168.110.21_barn-main.csv
    ...
  events.csv                           every link change, all gates
  all-points.csv                       all mesh points combined (optional)
```

With a single gate, the per-gate folder is skipped and the mesh point files sit
directly in the recording folder.

- **One file per mesh point.** Each file has one row per poll, so it's easy to
  chart in Excel. Files are keyed by MAC: if a mesh point's IP changes during
  the recording, it stays in the same file, and the `ip` column shows the
  change. A mesh point that joins partway through gets a file starting when
  it joined.
- **`events.csv`** records every link change: joined, lost, restored,
  degraded, recovered, and gate contact lost or restored.
- **`all-points.csv`** is on by default. Turn it off under
  **Preferences → Combined CSV in recordings**.
- If you cancel the folder dialog, the recording stays available to save or
  discard. Closing the app mid-recording asks you to save first.
- Files are UTF-8 with a BOM, so Excel opens them directly, including Korean
  names.

Mesh point files and `all-points.csv` share these columns:

| Column | Meaning |
|---|---|
| `timestamp`, `epoch_ms`, `poll` | When the gate was polled |
| `gate_name`, `gate`, `mesh_id` | Which gate (its name and address) and mesh |
| `ip`, `mac`, `name` | The mesh point |
| `link`, `via_ip`, `hops` | `direct` or `relayed`, and the path to the gate |
| `status`, `quality` | Link level and 0–100 score |
| `rssi_dbm`, `rssi_avg_dbm`, `noise_dbm`, `snr_db` | Signal |
| `tx_rate_mbps`, `tx_mcs`, `rx_rate_mbps`, `rx_mcs`, `bandwidth_mhz`, `expected_throughput_mbps` | PHY rates |
| `tx_throughput_kbps`, `rx_throughput_kbps` | Measured traffic since the last poll |
| `tx_retry_pct`, `tx_fail_pct` | Retry and failure rate since the last poll |
| `tx_packets`, `rx_packets`, `tx_retries`, `tx_failed` | Raw counters |
| `inactive_ms`, `connected_s`, `peer_link`, `mesh_metric` | Link state |
| `reasons`, `event` | Why a link is degraded, and any change that happened in this poll |

`events.csv` columns: `timestamp`, `epoch_ms`, `gate_name`, `gate`, `mesh_id`, `ip`, `mac`, `name`, `kind`, `severity`, `message`.

## Project layout

```
electron/
  main.cjs              window, IPC, notifications, save dialogs
  preload.cjs           the safe bridge the UI talks through
  monitor/
    ubus.cjs            OpenWrt /ubus JSON-RPC client (login, session, retries)
    gates.cjs           runs one monitor per gate, side by side
    meshmon.cjs         one gate: discovery, polling, link quality, history, events
    mockgate.cjs        simulated gates for demo mode (same API shapes)
    recorder.cjs        CSV recording
    settings.cjs        saved gates, encrypted passwords, preferences
src/
  components/           title bar, gate list and editor, peer table, drawer, charts
```

## Troubleshooting

- **"Access denied" / "did not let this login read …"**: logging in as `root`
  doesn't unlock every API function. OpenWrt only allows what LuCI's
  permission files grant. MeshScope uses only calls LuCI's own pages use.
  **Diagnostics** lists which calls this login may make, so you can see
  exactly what's refused.
- **"No running 802.11s mesh interface found"**: the error lists every
  interface checked. If yours has an unusual name, enter it under
  **Edit gate → Mesh interface**.
- **"Cannot reach …": this PC can't reach the gate. Check that the gate's web
  page opens in a browser.
- **"Gate rejected the admin username or password"**: use the same login as
  the gate's web page.
- **"Mesh ID … is not running on this gate"**: the error lists the mesh IDs
  the gate does run. Pick one, or leave the field blank.
- **No IP shown for a mesh point**: the gate had no DHCP lease or neighbour
  entry matching its MAC. Radio stats still work.
- **No relayed mesh points**: the gate's API may not allow reading the mesh
  path table. Diagnostics lists this under *Not available on gate*.
