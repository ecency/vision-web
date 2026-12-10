import React, { useMemo, useRef, useState } from "react";
import "./_index.scss";
import { Button } from "@ui/button";
import { Modal, ModalBody, ModalFooter, ModalHeader, ModalTitle } from "@ui/modal";
import { Form } from "@ui/form";
import { FormControl, InputGroup } from "@ui/input";
import { Table, Td, Th, Tr } from "@ui/table";
import { BeneficiaryRoute } from "@/entities";
import { accountMultipleSvg, deleteForeverSvg, plusSvg } from "@ui/svg";
import i18next from "i18next";
import { handleInvalid, handleOnInput } from "@/utils";
import { error } from "@/features/shared";
import { getAccountFullQueryOptions } from "@ecency/sdk";
import { useQueryClient } from "@tanstack/react-query";

interface Props {
  author?: string;
  list: BeneficiaryRoute[];
  onAdd: (item: BeneficiaryRoute) => void;
  onDelete: (username: string) => void;
  lockedAccounts?: string[];
}

export function BeneficiaryEditorDialog({ list, author, onDelete, onAdd, lockedAccounts = [] }: Props) {
  const formRef = useRef<HTMLFormElement | null>(null);
  const queryClient = useQueryClient();

  const [visible, setVisible] = useState(false);
  // The box keeps the typed case (trimmed, so native length and required checks see the name);
  // it is lowered here, not written back: a lowered box differed from what an input method or
  // extension holds, and the two rewrote it in a loop.
  const [typedUsername, setTypedUsername] = useState("");
  const username = typedUsername.toLowerCase();
  const [percentage, setPercentage] = useState("");
  const [inProgress, setInProgress] = useState(false);

  const used = useMemo(() => list.reduce((a, b) => a + b.weight / 100, 0), [list]);

  return (
    <>
      <Button icon={accountMultipleSvg} size="sm" onClick={() => setVisible(!visible)}>
        {list.length > 0
          ? i18next.t("beneficiary-editor.btn-label-n", { n: list.length })
          : i18next.t("beneficiary-editor.btn-label")}
      </Button>

      {visible && (
        <Modal
          onHide={() => setVisible(!visible)}
          show={true}
          centered={true}
          className="beneficiary-editor-dialog"
        >
          <ModalHeader closeButton={true}>
            <ModalTitle>{i18next.t("beneficiary-editor.title")}</ModalTitle>
          </ModalHeader>
          <ModalBody>
            <Form
              ref={formRef}
              onSubmit={(e: React.FormEvent) => {
                e.preventDefault();
                e.stopPropagation();

                if (!formRef.current?.checkValidity()) {
                  return;
                }

                if (list.find((x) => x.account === username) !== undefined) {
                  error(i18next.t("beneficiary-editor.user-exists-error", { n: username }));
                  return;
                }

                setInProgress(true);
                queryClient
                  .fetchQuery(getAccountFullQueryOptions(username))
                  .then((r) => {
                    if (!r) {
                      error(i18next.t("beneficiary-editor.user-error", { n: username }));
                      return;
                    }

                    onAdd({
                      account: username,
                      weight: Number(percentage) * 100
                    });

                    setTypedUsername("");
                    setPercentage("");
                  })
                  .finally(() => setInProgress(false));
              }}
            >
              <div className="beneficiary-list">
                <Table full={true}>
                  <thead>
                    <Tr>
                      <Th>{i18next.t("beneficiary-editor.username")}</Th>
                      <Th>{i18next.t("beneficiary-editor.reward")}</Th>
                      <Th />
                    </Tr>
                  </thead>
                  <tbody>
                    {author && 100 - used > 0 && (
                      <Tr>
                        <Td>{`@${author}`}</Td>
                        <Td>{`${100 - used}%`}</Td>
                        <Td />
                      </Tr>
                    )}
                    <Tr>
                      <Td>
                        <InputGroup prepend="@">
                          <FormControl
                            type="text"
                            disabled={inProgress}
                            autoFocus={true}
                            required={true}
                            minLength={3}
                            maxLength={20}
                            className="lowercase placeholder:normal-case"
                            autoCapitalize="none"
                            autoCorrect="off"
                            value={typedUsername}
                            onInvalid={(e: any) =>
                              handleInvalid(e, "beneficiary-editor.", "validation-username")
                            }
                            onInput={handleOnInput}
                            onChange={(e: { target: { value: string } }) =>
                              setTypedUsername(e.target.value.trim())
                            }
                          />
                        </InputGroup>
                      </Td>
                      <Td>
                        <InputGroup append="%">
                          <FormControl
                            disabled={inProgress}
                            required={true}
                            type="number"
                            min={1}
                            max={100 - used}
                            step={1}
                            value={percentage}
                            onChange={(e) => setPercentage(e.target.value)}
                            onInvalid={(e: any) =>
                              handleInvalid(e, "beneficiary-editor.", "validation-percentage")
                            }
                            onInput={handleOnInput}
                          />
                        </InputGroup>
                      </Td>
                      <Td>
                        <Button
                          disabled={inProgress || 100 - used < 1}
                          size="sm"
                          type="submit"
                          icon={plusSvg}
                          aria-label={i18next.t("beneficiary-editor.add", { defaultValue: "Add beneficiary" })}
                        />
                      </Td>
                    </Tr>
                    {list.map((x) => {
                      const isLocked = lockedAccounts.includes(x.account);
                      return (
                        <Tr key={x.account}>
                          <Td>{`@${x.account}`}</Td>
                          <Td>{`${x.weight / 100}%`}</Td>
                          <Td>
                            {!isLocked && (
                              <Button
                                onClick={() => {
                                  onDelete(x.account);
                                }}
                                appearance="danger"
                                size="sm"
                                icon={deleteForeverSvg}
                                aria-label={i18next.t("g.delete", { defaultValue: "Delete" })}
                              />
                            )}
                          </Td>
                        </Tr>
                      );
                    })}
                  </tbody>
                </Table>
              </div>
            </Form>
          </ModalBody>
          <ModalFooter>
            <Button onClick={() => setVisible(!visible)}>{i18next.t("g.done")}</Button>
          </ModalFooter>
        </Modal>
      )}
    </>
  );
}
