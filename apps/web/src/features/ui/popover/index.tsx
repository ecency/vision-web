"use client";

import {
  HTMLAttributes,
  HTMLProps,
  PropsWithChildren,
  ReactNode,
  useContext,
  useEffect,
  useMemo,
  useState
} from "react";
import { createPortal } from "react-dom";
import { useFilteredProps } from "../util";
import { UIContext } from "../core";
import { useClickAway, useMountedState, useWindowSize } from "react-use";
import { PopoverSheet } from "@ui/popover/popover-sheet";
import { flip, Placement, shift } from "@floating-ui/dom";
import { useFloating } from "@floating-ui/react-dom";
import { safeAutoUpdate } from "@ui/util";
import clsx from "clsx";

interface ShowProps {
  show: boolean;
  setShow: (v: boolean) => void;
  children: ReactNode;
}

interface Props {
  directContent?: ReactNode;
  customClassName?: string;
  useMobileSheet?: boolean;
  stopPropagationForChild?: boolean;
  placement?: Placement;
  behavior?: "hover" | "click";
  // Seed the initial open state for an UNCONTROLLED popover (no `setShow`). Lets
  // a deferred-mount caller open the popover on the same interaction that
  // mounts it, while leaving the popover's own hover/click handlers fully in
  // control afterwards. Ignored when `show`/`setShow` are provided.
  defaultShow?: boolean;
}

export function Popover(
  props: (Partial<ShowProps> & Partial<Props>) & HTMLAttributes<HTMLDivElement>
) {
  const nativeProps = useFilteredProps(props, [
    "anchorParent",
    "show",
    "setShow",
    "customClassName",
    "useMobileSheet",
    "placement",
    "stopPropagationForChild",
    "behavior",
    "directContent",
    "defaultShow"
  ]);

  const { refs, floatingStyles } = useFloating({
    whileElementsMounted: safeAutoUpdate,
    middleware: [flip(), shift()],
    placement: props.placement,
    transform: true
  });

  // With a setShow the parent owns the open state: show its value and send
  // every change to it. Keeping a second copy here and syncing both ways let
  // the two flip each other forever when they changed in opposite directions
  // in one update. Without a setShow the popover keeps its own state.
  const controlledSetShow = typeof props.setShow === "function" ? props.setShow : undefined;
  const [innerShow, setInnerShow] = useState(
    (props as ShowProps).show ?? (props as Props).defaultShow ?? false
  );
  const show = controlledSetShow ? Boolean(props.show) : innerShow;
  const setShow = controlledSetShow ?? setInnerShow;

  // A press on the trigger is not a click-away: the trigger handles its own
  // toggle, which a close on mousedown would undo on the click that follows.
  useClickAway(refs.floating as any, (e) => {
    if (props.behavior !== "click" || !show) return;
    const anchor = refs.reference.current;
    if (anchor instanceof Node && e.target instanceof Node && anchor.contains(e.target)) return;
    setShow(false);
  });

  // Register the anchor of an open click-popover in the shared UI context.
  // Dropdown's click-away guard uses this to keep the menu mounted while a
  // popover IT HOSTS is awaiting the user's answer — the popover's content
  // portals outside the dropdown DOM, so the mousedown on its buttons would
  // otherwise close the dropdown and unmount the popover before its click
  // handler can fire. Registering the anchor element (not a global flag)
  // lets each dropdown ignore popovers opened elsewhere on the page. Hover
  // popovers (tooltips) stay unregistered so they never pin a dropdown open.
  const { addOpenPopover, removeOpenPopover } = useContext(UIContext);
  useEffect(() => {
    const anchor = refs.reference.current;
    if (props.behavior === "click" && show && anchor instanceof HTMLElement) {
      addOpenPopover(anchor);
      return () => removeOpenPopover(anchor);
    }
  }, [props.behavior, show, refs.reference, addOpenPopover, removeOpenPopover]);

  const isMounted = useMountedState();
  const windowSize = useWindowSize();

  const isSheet = useMemo(
    () => windowSize.width < 768 && (props as Props).useMobileSheet,
    [props, windowSize.width]
  );
  useEffect(() => {
    // A `show` without `setShow` still opens and closes the popover. Skipped
    // when show is undefined so a `defaultShow`-seeded open state is kept.
    if (controlledSetShow || props.show === undefined) return;
    setInnerShow(props.show);
  }, [props.show, controlledSetShow]);

  const portalContainer =
    typeof document !== "undefined"
      ? document.getElementById("popper-container") || document.body
      : null;

  return (
    <div
      ref={refs.setReference}
      {...nativeProps}
      role="presentation"
      onClick={(e) => {
        e.stopPropagation();
        // Uncontrolled popovers open on tap/click — including the mobile sheet
        // path, so a tap reliably reopens the sheet after dismissal (touch
        // browsers don't always re-fire mouseenter on an already-mounted
        // trigger). Controlled popovers (setShow provided) are driven by the parent.
        if (!controlledSetShow) setShow(true);
      }}
      onMouseEnter={() => props.behavior === "hover" && setShow(true)}
      onMouseLeave={() => props.behavior === "hover" && setShow(false)}
    >
      {props.directContent}
      {isMounted() &&
        !isSheet &&
        portalContainer &&
        createPortal(
          show ? (
            <div ref={refs.setFloating} style={floatingStyles} className="absolute z-[1110]">
              <div
                className={clsx(
                  props.customClassName ??
                    "bg-white border border-[--border-color] rounded-lg dark:bg-dark-200",
                  "animate-scale-in"
                )}
              >
                {props.children}
              </div>
            </div>
          ) : (
            <></>
          ),
          portalContainer
        )}
      {isMounted() &&
        portalContainer &&
        createPortal(
          isSheet ? (
            <PopoverSheet show={show} setShow={setShow}>
              {props.children}
            </PopoverSheet>
          ) : (
            <></>
          ),
          portalContainer
        )}
    </div>
  );
}

export function PopoverTitle({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={className + " p-2 border-b border-[--border-color]"}>{children}</div>;
}

export function PopoverContent(props: PropsWithChildren<HTMLProps<HTMLDivElement>>) {
  return (
    <div {...props} className={clsx("p-2", props.className)}>
      {props.children}
    </div>
  );
}
