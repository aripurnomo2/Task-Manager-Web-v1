import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { useBlocker } from "react-router";
import { useConfirm, type ConfirmOptions } from "./ConfirmDialog";

type Registry = { setDirty: (id: string, dirty: boolean) => void; isDirty: () => boolean };
const UnsavedContext = createContext<Registry | null>(null);

const LEAVE = {
  title: "Leave without saving?",
  body: "Your changes on this page are not saved.",
  confirmLabel: "Discard and leave",
  destructive: true,
} as const;

/** Must sit inside the data router (it uses useBlocker) and inside ConfirmProvider. */
export function UnsavedProvider({ children }: { children: ReactNode }) {
  const confirm = useConfirm();
  const dirtyIds = useRef(new Set<string>());
  const [dirty, setDirtyState] = useState(false);

  const registry = useMemo<Registry>(() => ({
    setDirty(id, value) {
      if (value) dirtyIds.current.add(id);
      else dirtyIds.current.delete(id);
      setDirtyState(dirtyIds.current.size > 0);
    },
    isDirty: () => dirtyIds.current.size > 0,
  }), []);

  const blocker = useBlocker(({ currentLocation, nextLocation }) =>
    dirtyIds.current.size > 0 && currentLocation.pathname !== nextLocation.pathname);

  useEffect(() => {
    if (blocker.state !== "blocked") return;
    let live = true;
    void confirm(LEAVE).then((leave) => {
      if (!live) return;
      if (leave) blocker.proceed();
      else blocker.reset();
    });
    return () => { live = false; };
  }, [blocker, confirm]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  return <UnsavedContext.Provider value={registry}>{children}</UnsavedContext.Provider>;
}

function useRegistry(): Registry {
  const registry = useContext(UnsavedContext);
  if (!registry) throw new Error("Unsaved-changes hooks need an UnsavedProvider.");
  return registry;
}

/**
 * Call with true while the page has unsaved changes. The returned markClean() clears this hook's
 * flag at once, so `await save(); markClean(); navigate(...)` does not ask; the next render with
 * dirty=true registers it again.
 */
export function useUnsavedChanges(dirty: boolean): () => void {
  const { setDirty } = useRegistry();
  const id = useId();
  // Every render, so a flag cleared by markClean() comes back when the page is dirty again.
  useEffect(() => {
    setDirty(id, dirty);
  });
  useEffect(() => () => setDirty(id, false), [id, setDirty]);
  return useCallback(() => setDirty(id, false), [id, setDirty]);
}

/** Resolves true at once when nothing is dirty, otherwise asks whether to discard. copy replaces parts of the default wording. */
export function useDiscardGuard(copy?: Partial<ConfirmOptions>): () => Promise<boolean> {
  const { isDirty } = useRegistry();
  const confirm = useConfirm();
  const { title, body, confirmLabel, destructive } = copy ?? {};
  return useCallback(
    () => (isDirty() ? confirm({ ...LEAVE, ...(title !== undefined && { title }), ...(body !== undefined && { body }),
      ...(confirmLabel !== undefined && { confirmLabel }), ...(destructive !== undefined && { destructive }) }) : Promise.resolve(true)),
    [isDirty, confirm, title, body, confirmLabel, destructive],
  );
}
