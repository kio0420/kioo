import { useState } from 'react';
import { ActiveTokenBar } from './components/ActiveTokenBar';
import { BatchVariantModal } from './components/BatchVariantModal';
import { HeaderBar } from './components/HeaderBar';
import { OutputPanel } from './components/OutputPanel';
import { ToastBanner } from './components/ToastBanner';
import { VocabBrowser } from './components/VocabBrowser';

// shortcut: 右欄參考圖面板與批次匯入精靈在 T06 才加
export default function App() {
  const [variantsOpen, setVariantsOpen] = useState(false);
  return (
    <div className="flex min-h-screen flex-col">
      <HeaderBar onOpenVariants={() => setVariantsOpen(true)} />
      <main className="grid flex-1 grid-cols-1 gap-4 p-4 xl:h-[calc(100vh-4.25rem)] xl:grid-cols-[minmax(0,8fr)_minmax(0,7fr)]">
        <VocabBrowser />
        <div className="min-h-0 space-y-4 xl:overflow-y-auto">
          <ActiveTokenBar />
          <OutputPanel />
        </div>
      </main>
      <ToastBanner />
      {variantsOpen && <BatchVariantModal onClose={() => setVariantsOpen(false)} />}
    </div>
  );
}
