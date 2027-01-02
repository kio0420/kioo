import { useEffect, useState } from 'react';
import { ActiveTokenBar } from './components/ActiveTokenBar';
import { BatchImportModal } from './components/BatchImportModal';
import { BatchVariantModal } from './components/BatchVariantModal';
import { HeaderBar } from './components/HeaderBar';
import { OutputPanel } from './components/OutputPanel';
import { ReferenceImagePanel } from './components/ReferenceImagePanel';
import { ToastBanner } from './components/ToastBanner';
import { VocabBrowser } from './components/VocabBrowser';

const WIDE = '(min-width: 1280px)';

function useWide() {
  const [wide, setWide] = useState(() => window.matchMedia(WIDE).matches);
  useEffect(() => {
    const mq = window.matchMedia(WIDE);
    const on = () => setWide(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return wide;
}

export default function App() {
  const wide = useWide();
  const [variantsOpen, setVariantsOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  // 寬螢幕預設打開右欄；窄螢幕預設收起，打開時從右側滑出
  const [refOpen, setRefOpen] = useState(wide);
  useEffect(() => setRefOpen(wide), [wide]);

  const showColumn = wide && refOpen;
  return (
    <div className="flex min-h-screen flex-col">
      <HeaderBar
        onOpenVariants={() => setVariantsOpen(true)}
        onOpenImport={() => setImportOpen(true)}
        onToggleReference={() => setRefOpen((o) => !o)}
        referenceOpen={refOpen}
      />
      <main
        className={`grid flex-1 grid-cols-1 gap-4 p-4 xl:h-[calc(100vh-4.25rem)] ${
          showColumn ? 'xl:grid-cols-[minmax(0,40fr)_minmax(0,35fr)_minmax(300px,25fr)]' : 'xl:grid-cols-[minmax(0,8fr)_minmax(0,7fr)]'
        }`}
      >
        <VocabBrowser />
        <div className="min-h-0 space-y-4 xl:overflow-y-auto">
          <ActiveTokenBar />
          <OutputPanel />
        </div>
        {showColumn && <ReferenceImagePanel onClose={() => setRefOpen(false)} />}
      </main>
      {!wide && refOpen && (
        <div className="fixed inset-0 z-40 bg-black/50" onClick={() => setRefOpen(false)}>
          <div className="absolute inset-y-0 right-0 flex w-[min(100vw,380px)] flex-col p-2" onClick={(e) => e.stopPropagation()} data-testid="ref-drawer">
            <ReferenceImagePanel onClose={() => setRefOpen(false)} className="flex-1" />
          </div>
        </div>
      )}
      <ToastBanner />
      {variantsOpen && <BatchVariantModal onClose={() => setVariantsOpen(false)} />}
      {importOpen && <BatchImportModal onClose={() => setImportOpen(false)} />}
    </div>
  );
}
