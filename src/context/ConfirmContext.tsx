import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { Modal } from '../components/ui';

interface ConfirmOpts { title: string; message: ReactNode; confirmText?: string; danger?: boolean; requireText?: string }
const Ctx = createContext<(o: ConfirmOpts) => Promise<boolean>>(async () => false);

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [opts, setOpts] = useState<ConfirmOpts | null>(null);
  const [typed, setTyped] = useState('');
  const resolver = useRef<(v: boolean) => void>(() => {});
  const confirm = useCallback((o: ConfirmOpts) => {
    setOpts(o);
    setTyped('');
    return new Promise<boolean>((res) => { resolver.current = res; });
  }, []);
  const close = (v: boolean) => { resolver.current(v); setOpts(null); };
  return (
    <Ctx.Provider value={confirm}>
      {children}
      {opts && (
        <Modal
          title={opts.title}
          onClose={() => close(false)}
          footer={
            <>
              <button className="btn btn-secondary" onClick={() => close(false)}>Cancel</button>
              <button
                className={`btn ${opts.danger ? 'btn-danger' : 'btn-primary'}`}
                disabled={!!opts.requireText && typed.trim() !== opts.requireText}
                onClick={() => close(true)}
                autoFocus
              >
                {opts.confirmText || 'Confirm'}
              </button>
            </>
          }
        >
          <div className="stack">
            <div className="small">{opts.message}</div>
            {opts.requireText && (
              <div className="field">
                <label>Type <b>{opts.requireText}</b> to confirm</label>
                <input className="input" value={typed} onChange={(e) => setTyped(e.target.value)} />
              </div>
            )}
          </div>
        </Modal>
      )}
    </Ctx.Provider>
  );
}
export const useConfirm = () => useContext(Ctx);
