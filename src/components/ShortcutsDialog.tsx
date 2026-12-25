import { useRef } from 'react';
import { Keyboard, X } from 'lucide-react';
import { useFocusTrap } from '../lib/useFocusTrap.ts';

interface ShortcutsDialogProps {
  open: boolean;
  onClose: () => void;
}

const SHORTCUT_ITEMS = [
  { keys: ['/'], description: 'Focus the puzzle composer' },
  { keys: ['Ctrl / Cmd', 'K'], description: 'Start a new chat' },
  { keys: ['Enter'], description: 'Send puzzle from composer' },
  { keys: ['Shift', 'Enter'], description: 'Insert a new line in composer' },
  { keys: ['?'], description: 'Open or close this keyboard shortcuts dialog' },
  { keys: ['Esc'], description: 'Close any open dialog or drawer' },
];

export function ShortcutsDialog({ open, onClose }: ShortcutsDialogProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  useFocusTrap(panelRef, open, onClose);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60"
      role="dialog"
      aria-modal="true"
      aria-labelledby="shortcuts-dialog-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xl overflow-hidden"
      >
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Keyboard className="w-4 h-4 text-brand" aria-hidden="true" />
            <h2
              id="shortcuts-dialog-title"
              className="text-base font-semibold text-slate-900 dark:text-slate-100"
            >
              Keyboard shortcuts
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close keyboard shortcuts dialog"
            className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <ul className="divide-y divide-slate-200 dark:divide-slate-800 px-5 py-2">
          {SHORTCUT_ITEMS.map((item) => (
            <li
              key={item.description}
              className="py-3 flex items-center justify-between gap-4 text-sm"
            >
              <span className="text-slate-700 dark:text-slate-300">
                {item.description}
              </span>
              <span className="flex items-center gap-1 shrink-0">
                {item.keys.map((k) => (
                  <kbd
                    key={k}
                    className="px-2 py-1 text-xs font-mono font-semibold text-slate-800 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-md"
                  >
                    {k}
                  </kbd>
                ))}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
