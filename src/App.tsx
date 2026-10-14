import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { MeshProvider, isLive, useMesh } from './hooks/useMesh';
import { TitleBar, Toasts } from './components/Shell';
import { Activity, GateEditor, GateList, GatePanel } from './components/Sidebar';
import { PeerTable, SummaryStrip, Welcome } from './components/PeerTable';
import { PeerDrawer } from './components/PeerDrawer';
import { DiagnosticsModal } from './components/Diagnostics';
import { Logo } from './components/Art';

function Splash() {
  return (
    <motion.div className="absolute inset-0 z-50 grid place-items-center bg-canvas" exit={{ opacity: 0, transition: { duration: 0.4 } }}>
      <motion.div initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', stiffness: 200, damping: 16 }} className="relative">
        <span className="pulse-ring absolute inset-0 rounded-[22px] bg-accent/40" />
        <Logo size={72} />
      </motion.div>
    </motion.div>
  );
}

/** Main area: every gate together, or the one gate in view. */
function Main() {
  const { gates, current, view } = useMesh();
  const scope = current ? [current] : gates;
  const anyLive = scope.some(isLive);
  const key = !gates.length ? 'empty' : current && !isLive(current) ? `idle-${current.id}-${current.status}` : `live-${view}`;
  return (
    <AnimatePresence mode="wait">
      {!gates.length ? (
        <motion.div key={key} className="relative flex min-h-0 flex-1 flex-col" initial={{ opacity: 0, scale: 0.99 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }}>
          <Welcome gate={null} />
        </motion.div>
      ) : current && !isLive(current) ? (
        <motion.div key={key} className="relative flex min-h-0 flex-1 flex-col" initial={{ opacity: 0, scale: 0.99 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }}>
          <Welcome gate={current} />
        </motion.div>
      ) : (
        <motion.div key={key} className="relative flex min-h-0 flex-1 flex-col gap-3" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.25 }}>
          {anyLive && <SummaryStrip gates={scope} />}
          <PeerTable gates={scope} />
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function Shell() {
  const { app, current, reducedMotion } = useMesh();
  return (
    <MotionConfig reducedMotion={reducedMotion ? 'always' : 'never'}>
      <div className="relative flex h-full flex-col">
        <TitleBar />
        <div className="flex min-h-0 flex-1">
          <aside className="scroll relative z-10 w-[344px] shrink-0 space-y-3 border-r border-line bg-[color-mix(in_oklab,var(--canvas)_60%,var(--panel))] p-3">
            <GateList />
            <AnimatePresence>{current && isLive(current) && <GatePanel key={current.id} g={current} />}</AnimatePresence>
            <Activity />
          </aside>
          <main className="relative flex min-w-0 flex-1 flex-col gap-3 p-4">
            <div className="backdrop" />
            <div className="gridlines" />
            {app && <Main />}
          </main>
        </div>
        <PeerDrawer />
        <GateEditor />
        <DiagnosticsModal />
        <Toasts />
        <AnimatePresence>{!app && <Splash key="splash" />}</AnimatePresence>
      </div>
    </MotionConfig>
  );
}

export default function App() {
  if (!window.mesh) {
    return (
      <div className="grid h-full place-items-center p-10 text-center text-ink-2">
        <div>
          <Logo size={56} />
          <p className="mt-4">MeshScope runs as a desktop app. Start it with <code className="mono">npm start</code>.</p>
        </div>
      </div>
    );
  }
  return (
    <MeshProvider>
      <Shell />
    </MeshProvider>
  );
}
