import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { MeshProvider, useMesh } from './hooks/useMesh';
import { TitleBar, Toasts } from './components/Shell';
import { Activity, ConnectPanel, GatePanel } from './components/Sidebar';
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

function Shell() {
  const { state, reducedMotion } = useMesh();
  const live = state && (state.status === 'connected' || state.status === 'reconnecting');
  return (
    <MotionConfig reducedMotion={reducedMotion ? 'always' : 'never'}>
      <div className="relative flex h-full flex-col">
        <TitleBar />
        <div className="flex min-h-0 flex-1">
          <aside className="scroll relative z-10 w-[344px] shrink-0 space-y-3 border-r border-line bg-[color-mix(in_oklab,var(--canvas)_60%,var(--panel))] p-3">
            <ConnectPanel />
            <AnimatePresence>{live && <GatePanel key="gate" />}</AnimatePresence>
            <Activity />
          </aside>
          <main className="relative flex min-w-0 flex-1 flex-col gap-3 p-4">
            <div className="backdrop" />
            <div className="gridlines" />
            {state && (
              <AnimatePresence mode="wait">
                {live ? (
                  <motion.div key="live" className="relative flex min-h-0 flex-1 flex-col gap-3" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.3 }}>
                    <SummaryStrip state={state} />
                    <PeerTable state={state} />
                  </motion.div>
                ) : (
                  <motion.div key="idle" className="relative flex min-h-0 flex-1 flex-col" initial={{ opacity: 0, scale: 0.99 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.3 }}>
                    <Welcome state={state} />
                  </motion.div>
                )}
              </AnimatePresence>
            )}
          </main>
        </div>
        <PeerDrawer />
        <DiagnosticsModal />
        <Toasts />
        <AnimatePresence>{!state && <Splash key="splash" />}</AnimatePresence>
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
