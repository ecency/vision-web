import React from "react";
import Link from "next/link";
import i18next from "i18next";
import { WitnessVoteBtn } from "@/app/witnesses/_components/witness-vote-btn";
import { openInNewSvg } from "@ui/svg";
import { TimeLabel } from "@/features/shared/time-label";
import { WitnessTransformed } from "@/entities";
import Image from "next/image";
import defaults from "@/defaults";

interface Props {
  row: WitnessTransformed;
  witness: string;
  onVotersClick?: (witness: string) => void;
}

export const WitnessCard = ({ row, witness, onVotersClick }: Props) => {
  return (
    <div className="witnesses-card p-3 mb-3 border border-[--border-color] rounded-xl">
      <div className="flex items-center justify-between">
        <div>
          <h3>
            <Link href={`/@${row.name}`}>
              <b>{row.name}</b>
            </Link>
            {row.witnessBy && (
              <div className="notranslate">
                <small>by {row.witnessBy}</small>
              </div>
            )}
          </h3>
        </div>
        <div>
          <Image
            width={1000}
            height={1000}
            src={`${defaults.imageServer}/u/${
              row.name
            }/avatar/medium`}
            alt=""
            className="rounded-[50%] avatar w-[60px] h-[60px] mr-3"
          />
        </div>
      </div>
      <div className="flex">
        <div className="mr-3 flex">
          <div className="mr-2">
            <b>{i18next.t("witnesses.list-rank")} :</b>
          </div>
          <div>{row.rank}</div>
        </div>

        <div>
          <WitnessVoteBtn witness={witness} />
        </div>
      </div>
      {row.votersNum != null && (
        <div className="flex items-center">
          <b>{i18next.t("witnesses.list-voters")}: </b>
          <button
            className="ml-2 text-blue-dark-sky hover:underline bg-transparent border-0 p-0 cursor-pointer"
            onClick={() => onVotersClick?.(row.name)}
            aria-label={i18next.t("witnesses.voters-aria-label", { name: row.name })}
          >
            {row.votersNum.toLocaleString("en-US")}
          </button>
        </div>
      )}
      <div className="flex items-center">
        <b>{i18next.t("witnesses.list-miss")}: </b>
        <div className="ml-2">{row.miss}</div>{" "}
        <div>
          <a target="_external" rel="nofollow ugc noopener" href={row.url} className="witness-link ml-3 [&>svg]:size-4">
            {openInNewSvg}
          </a>
        </div>
      </div>
      <div className="flex items-center">
        <b>{i18next.t("witnesses.list-fee")}: </b>
        <div className="ml-2">{row.fee}</div>
      </div>
      <div className="flex items-center my-2 justify-between">
        <div className="witness-feed">
          <span className="inner">
            ${row.feed.replace(" HBD", "")} |{" "}
            <TimeLabel created={row.priceAge} className="" />
          </span>
        </div>
        <div className="flex items-center">
          <div className="witness-version">
            <span className="inner">{row.version}</span>
          </div>
        </div>
      </div>
    </div>
  );
};
