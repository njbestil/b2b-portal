import { useEffect, useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Button } from "./ui";
import "./Drawer.css";

export function Drawer({
  title,
  wide = false,
  onClose,
  children,
}: {
  title: string;
  wide?: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const titleId = useId();
  useEffect(() => {
    const element = dialog.current;
    const trigger = document.activeElement;
    element?.showModal();
    heading.current?.focus({ preventScroll: true });
    return () => {
      element?.close();
      if (trigger instanceof HTMLElement && trigger.isConnected)
        trigger.focus();
    };
  }, []);
  return createPortal(
    <dialog
      ref={dialog}
      className={wide ? "record-drawer record-drawer-wide" : "record-drawer"}
      aria-labelledby={titleId}
      onClose={(event) => {
        if (event.target === event.currentTarget && !event.currentTarget.open)
          onClose();
      }}
    >
      <div className="record-drawer-header">
        <h2 id={titleId} ref={heading} tabIndex={-1}>
          {title}
        </h2>
        <Button
          variant="quiet"
          className="icon-button"
          icon="close"
          aria-label="Close drawer"
          title="Close"
          onClick={() => dialog.current?.close()}
        />
      </div>
      <div className="record-drawer-content">{children}</div>
    </dialog>,
    document.body,
  );
}
