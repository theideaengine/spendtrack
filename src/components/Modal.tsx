"use client";

import { useEffect, useId, useRef } from "react";
import { X } from "lucide-react";
import { tr } from "@/lib/i18n";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * A dialog: labelled by its title, focus moves in and comes back, Tab stays inside, Escape closes.
 * A click on the backdrop does NOT close it, so a mis-click never throws away a half-filled form.
 */
export function Modal({
  title,
  onClose,
  children,
  wide = false,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  wide?: boolean;
}) {
  const titleId = useId();
  const panel = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const root = panel.current;
    const items = () => (root ? Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.closest("[hidden]") === null) : []);
    // First field of the form, else the close button.
    const first = root?.querySelector<HTMLElement>("[data-modal-body]")?.querySelector<HTMLElement>(FOCUSABLE) ?? items()[0];
    first?.focus();

    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.stopPropagation();
        closeRef.current();
        return;
      }
      if (e.key !== "Tab") return;
      const list = items();
      if (list.length === 0) return;
      const head = list[0];
      const tail = list[list.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === head || !root?.contains(active))) {
        e.preventDefault();
        tail.focus();
      } else if (!e.shiftKey && (active === tail || !root?.contains(active))) {
        e.preventDefault();
        head.focus();
      }
    }
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
      before?.focus?.();
    };
  }, []);

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/60 p-4 sm:p-8">
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`card w-full ${wide ? "max-w-3xl" : "max-w-md"} my-auto`}
      >
        <div className="flex items-center justify-between border-b border-line px-6 py-3">
          <h2 id={titleId} className="font-semibold">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            className="-mr-2 flex h-11 w-11 items-center justify-center rounded-full text-ink-soft transition-colors hover:text-ink"
            aria-label={tr("Close")}
          >
            <X size={20} />
          </button>
        </div>
        <div className="p-6" data-modal-body>{children}</div>
      </div>
    </div>
  );
}
