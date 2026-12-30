import { useActiveAccount } from "@/core/hooks/use-active-account";
import { FormControl, InputGroup } from "@/features/ui";
import i18next from "i18next";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useFormContext } from "react-hook-form";

export function CommunitySettingsAdvanced() {
  const { activeUser } = useActiveAccount();
  const { community } = useParams();
  const {
    register,
    formState: { errors }
  } = useFormContext();

  return (
    <>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 px-2 pt-2 md:px-4">
        <div>
          <div className="text-sm font-semibold px-3 mb-2">
            {i18next.t("community-settings.description")}
          </div>
          <FormControl
            {...register("description")}
            type="textarea"
            aria-invalid={!!errors.description}
          />
          <div className="text-red text-sm px-3">{errors.description?.message?.toString()}</div>
        </div>
        <div>
          <div className="text-sm font-semibold px-3 mb-2">
            {i18next.t("community-settings.rules")}
          </div>

          <FormControl {...register("rules")} type="textarea" aria-invalid={!!errors.rules} />
          <div className="text-red text-sm px-3">{errors.rules?.message?.toString()}</div>
          <div className="text-sm px-3">{i18next.t("community-settings.rules-help")}</div>
        </div>
        <div>
          <div className="text-sm font-semibold px-3 mb-2">NSFW</div>
          <FormControl {...register("nsfw")} type="select">
            <option value="true">{i18next.t("g.yes")}</option>
            <option value="false">{i18next.t("g.no")}</option>
          </FormControl>
        </div>
      </div>

      <div className="border-b border-[--border-color] w-full" />
      <div className="p-2 md:px-4">
        <div className="text-sm flex px-3 items-center mb-2 gap-1">
          <div className="font-semibold">{i18next.t("communities-create.default-beneficiary")}</div>
          <Link target="_blank" href="https://docs.ecency.com/hive/custom-beneficiary/">
            {i18next.t("communities-create.default-beneficiary-docs")}
          </Link>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <FormControl
              {...register("defaultBeneficiaryUsername")}
              disabled={activeUser?.username !== community}
              type="text"
              autoComplete="off"
              aria-invalid={!!errors.defaultBeneficiaryUsername}
              placeholder={i18next.t("communities-create.default-beneficiary-username")}
            />
            <div className="text-red text-sm px-3">
              {errors.defaultBeneficiaryUsername?.message?.toString()}
            </div>
          </div>
          <div>
            <InputGroup prepend="%">
              <FormControl
                {...register("defaultBeneficiaryReward")}
                disabled={activeUser?.username !== community}
                type="number"
                step="any"
                autoComplete="off"
                aria-invalid={!!errors.defaultBeneficiaryReward}
                placeholder={i18next.t("communities-create.default-beneficiary-reward")}
              />
            </InputGroup>
            <div className="text-red text-sm px-3">
              {errors.defaultBeneficiaryReward?.message?.toString()}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
