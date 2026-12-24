import { useEngine } from "@handijitcom/app-kit/program-react";
import { OUTPUT } from "@handijitcom/engine-manufacturing-and-erp";
import type { FC } from "react";
import { useState } from "react";

import { Badge } from "../kit";
import type { Row } from "../kit";
import { RecordList } from "../list";
import { RowButton, useListTabs } from "../parts";
import { useSteps } from "../steps";

/** Personel: who works in the workshop, with the code on the card each reads. */
const StaffPage: FC<{ readonly tab?: string }> = ({ tab }) => {
  const { print } = useEngine();
  const [round, setRound] = useState(0);
  const { current, filters, frame, recount } = useListTabs({
    view: "staff",
    title: "Personel",
    tab,
    items: [
      {
        id: "active",
        label: "Çalışanlar",
        record: "staff.employee",
        filters: { active: true },
      },
      {
        id: "left",
        label: "Ayrılanlar",
        record: "staff.employee",
        filters: { active: false },
      },
      { id: "all", label: "Tümü", record: "staff.employee" },
    ],
  });
  const steps = useSteps(() => {
    recount();
    setRound((before) => before + 1);
  });
  return (
    <RecordList
      key={`${current}${String(round)}`}
      frame={{
        ...frame,
        moreActions: [
          {
            id: "cards",
            label: "Barkod kartı bas",
            onSelect: () =>
              void print({ output: OUTPUT.commandCards, record: "all" }),
          },
        ],
      }}
      record="employee"
      label="Personel"
      fixed={filters}
      columns={[
        "name",
        "code",
        "title",
        "phone",
        // The other tabs are of one state: a click on it there would take the person off the list.
        ...(current === "all"
          ? [
              {
                key: "active",
                label: "Durum",
                isAlwaysVisible: true,
                render: ({ active }: Row) =>
                  active === true ? (
                    <Badge label="Çalışıyor" tone="success" />
                  ) : (
                    <Badge label="Ayrıldı" tone="neutral" />
                  ),
              },
            ]
          : []),
      ]}
      placeholder="Ad, kod ya da telefon"
      empty={{
        title: current === "left" ? "Ayrılan yok." : "Personel yok.",
        ...(current === "left"
          ? {}
          : {
              description:
                "Eklediğiniz kişinin kartı okutulunca iş onun adına yazılır.",
            }),
      }}
      isAddElsewhere={current === "left"}
      add={{
        label: "Yeni personel",
        isWrite: true,
        onClick: () =>
          steps.record({ record: "employee", title: "Yeni personel" }),
      }}
      onOpen={(row) =>
        steps.record({ record: "employee", title: "Personeli düzenle", row })
      }
      rowAction={({ id, name, version }) => (
        <RowButton
          aria-label={`Personeli sil: ${name as string}`}
          onClick={() =>
            void steps.go({
              channel: "staff.employee:remove",
              input: { id, version },
              done: "Personel silindi.",
              canUndo: true,
            })
          }
        >
          Sil
        </RowButton>
      )}
    >
      {() => steps.dialog}
    </RecordList>
  );
};

export { StaffPage };
