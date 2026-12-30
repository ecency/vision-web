import React from "react";
import { NavbarSideUserInfo } from "./navbar-side-user-info";
import { NavbarSideMainMenu } from "./navbar-side-main-menu";
import { Button } from "@ui/button";
import { NavbarPerksButton } from "../navbar-perks-button";
import { UilEditAlt } from "@tooni/iconscout-unicons-react";
import { closeSvg } from "@ui/svg";
import { walletIconSvg } from "@ui/icons";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { ModalSidebar } from "@ui/modal/modal-sidebar";
import i18next from "i18next";

interface Props {
  show: boolean;
  setShow: (v: boolean) => void;
  placement?: "right" | "left";
}

export function NavbarSide({ show, setShow, placement = "right" }: Props) {
  const { activeUser } = useActiveAccount();

  return (
    <ModalSidebar
      show={show}
      setShow={setShow}
      placement={placement}
      label={i18next.t("user-nav.profile-menu")}
    >
      <div className="flex px-4 pt-4 pb-2 gap-4 items-center justify-between">
        <NavbarSideUserInfo />
        <Button
          icon={closeSvg}
          size="sm"
          appearance="gray-link"
          onClick={() => setShow(false)}
          aria-label={i18next.t("g.close", { defaultValue: "Close menu" })}
        />
      </div>
      <div className="px-4 justify-between pb-2 flex items-center">
        <Button
          href="/publish"
          appearance="gray-link"
          icon={<UilEditAlt />}
          aria-label={i18next.t("navbar.post")}
        />
        <NavbarPerksButton />
        <Button
          icon={walletIconSvg}
          size="sm"
          appearance="gray-link"
          href={`/@${activeUser?.username}/wallet`}
          aria-label={i18next.t("navbar.wallet")}
        />
      </div>
      <NavbarSideMainMenu onHide={() => setShow(false)} />
    </ModalSidebar>
  );
}
