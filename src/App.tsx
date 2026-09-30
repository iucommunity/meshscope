import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { MeshProvider, useMesh } from './hooks/useMesh';
import { CommandPalette, Sidebar, TitleBar, Toasts } from './components/Shell';
import { NodeDrawer } from './components/NodeDrawer';
import { Logo } from './components/Art';
import { Overview } from './views/Overview';
import { Topology } from './views/Topology';
import { Nodes } from './views/Nodes';
import { Events } from './views/Events';
import { SettingsView } from './views/Settings';

function Splash() {
  return (
    <motion.div className="absolute inset-0 z-50 grid place-items-center bg-canvas" exit={{ opacity: 0, transition: { duration: 0.5 } }}>
      <div className="flex flex-col items-center">
        <motion.div initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', stiffness: 200, damping: 16 }} className="relative">
          <span className="pulse-ring absolute inset-0 rounded-[22px] bg-accent/40" />
          <Logo size={72} />
        </motion.div>
        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2 }} className="mt-6 text-lg font-semibold tracking-tight">
          MeshScope
        </motion.div>
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.35 }} className="mt-1 text-xs text-ink-3">
          Connecting to the mesh gate…
        </motion.div>
        <div className="mt-6 h-[3px] w-40 overflow-hidden rounded-full bg-panel-3">
          <div className="shimmer h-full w-full" style={{ background: 'linear-gradient(90deg, transparent, var(--accent), transparent)', backgroundSize: '200% 100%' }} />
        </div>
      </div>
    </motion.div>
  );
}

function Shell() {
  const { view, snap, reducedMotion } = useMesh();
  const fullHeight = view === 'topology' || view === 'nodes';
  return (
    <MotionConfig reducedMotion={reducedMotion ? 'always' : 'never'}>
    <div className="relative flex h-full flex-col">
      <TitleBar />
      <div className="flex min-h-0 flex-1">
        <Sidebar />
        <main className="relative min-w-0 flex-1">
          <div className="backdrop" />
          <div className="gridlines" />
          <div className={`absolute inset-0 ${fullHeight ? 'overflow-hidden' : 'scroll'} px-7 py-6`}>
            <AnimatePresence mode="wait">
              <motion.div
                key={view}
                className={fullHeight ? 'h-full' : ''}
                initial={{ opacity: 0, y: 10, filter: 'blur(4px)' }}
                animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                exit={{ opacity: 0, y: -6, filter: 'blur(4px)' }}
                transition={{ duration: 0.28, ease: [0.2, 0.8, 0.2, 1] }}
              >
                {view === 'overview' && <Overview />}
                {view === 'topology' && <Topology />}
                {view === 'nodes' && <Nodes />}
                {view === 'events' && <Events />}
                {view === 'settings' && <SettingsView />}
              </motion.div>
            </AnimatePresence>
          </div>
        </main>
      </div>
      <NodeDrawer />
      <CommandPalette />
      <Toasts />
      <AnimatePresence>{!snap && <Splash key="splash" />}</AnimatePresence>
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
