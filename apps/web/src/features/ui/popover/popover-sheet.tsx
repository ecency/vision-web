import React, { PropsWithChildren, useEffect, useState } from "react";
import { useMountTransition } from "@/core/hooks";
import { classNameObject } from "@ui/util";
import { lockPageScroll } from "@ui/util/lock-page-scroll";

interface Props {
  show: boolean;
  setShow: (show: boolean) => void;
}

export function PopoverSheet({ show, setShow, children }: PropsWithChildren<Props>) {
  // Bottom sheet keeps a real exit slide: mounted holds it in the DOM for the
  // 250ms close transition, open drives the overlay fade + sheet position.
  const { mounted, open } = useMountTransition(show, 250);

  // Keyed on mounted (not show) so the page can't scroll under the sheet
  // while it is still sliding out.
  useEffect(() => (mounted ? lockPageScroll() : undefined), [mounted]);

  // In front of a dialog it was opened from, but behind one that is opened from the sheet.
  const [isOverDialog, setIsOverDialog] = useState(false);
  useEffect(() => {
    const dialogs = document.querySelector("#modal-dialog-container");
    if (!mounted || !dialogs) return;
    const before = new Set(dialogs.children);
    const update = () => {
      const now = Array.from(dialogs.children);
      setIsOverDialog(now.length > 0 && now.every((dialog) => before.has(dialog)));
    };
    update();
    const observer = new MutationObserver(update);
    observer.observe(dialogs, { childList: true });
    return () => observer.disconnect();
  }, [mounted]);

  return mounted ? (
    <>
      <div
        className={classNameObject({
          "bg-black fixed top-0 left-0 right-0 bottom-0 transition-opacity duration-200": true,
          "z-[1110]": isOverDialog,
          "z-[1040]": !isOverDialog,
          "opacity-50": open,
          "opacity-0": !open
        })}
        onClick={(e) => {
          // The trigger around the portal would open it again.
          e.stopPropagation();
          setShow(false);
        }}
      />

      <div
        className={classNameObject({
          "fixed overflow-hidden bottom-0 w-full h-[640px] bg-white rounded-t-2xl transition-transform duration-[250ms] ease-out":
            true,
          "z-[1110]": isOverDialog,
          "z-[1060]": !isOverDialog,
          "translate-y-[160px]": open,
          "translate-y-[640px]": !open
        })}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="overflow-y-auto h-[480px]">{children}</div>
      </div>
    </>
  ) : (
    <></>
  );
}
