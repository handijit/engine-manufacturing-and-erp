import type { ProgramBridge } from "@handijitcom/app-kit";
import {
  BackupSettings,
  ExportSettings,
  ImportSettings,
  LICENSE_SECTION,
  LicenseSettingsSection,
  RecordListSettings,
  SampleSettings,
  useCompanySettings,
  useDocumentChoiceSettings,
  useEngine,
  useMessageTextSettings,
} from "@handijitcom/app-kit/program-react";
import { SettingsPage, useNavigation } from "@handijitcom/app-kit/react";
import type { SettingsSectionId } from "@handijitcom/app-kit/react";
import {
  ALL_RECORDS,
  isImported,
  labelOf,
  MESSAGE_TEXTS,
  NUMBERED_PAPERS,
} from "@handijitcom/engine-manufacturing-and-erp";
import type { FC, ReactElement } from "react";

import type { Row } from "../kit";
import type { Route } from "../routes";

type SettingsScreenProps = {
  readonly bridge: ProgramBridge;
  readonly section?: SettingsSectionId;
};

const HAS_IMPORT = ALL_RECORDS.some(isImported);

/** Belge serileri: the letters the number of an order, a dispatch or a return starts with. */
const SeriesList = (): ReactElement => (
  <RecordListSettings<Row>
    record="series"
    label="Belge serileri"
    addLabel="Yeni belge serisi"
    emptyMessage="Henüz belge serisi yok."
    columns={[
      {
        key: "prefix",
        label: "Seri",
        isAlwaysVisible: true,
        render: ({ prefix }) => prefix as string,
      },
      { key: "name", label: "Ad", render: ({ name }) => name as string },
      {
        key: "type",
        label: "Belge türü",
        render: (row) =>
          labelOf(NUMBERED_PAPERS, row["document_type"] as string),
      },
      {
        key: "use",
        label: "Kullanımı",
        render: (row) =>
          row["is_active"] !== true
            ? "Kullanımda değil"
            : row["is_default"] === true
              ? "Kendiliğinden seçilir"
              : "–",
      },
    ]}
  />
);

/**
 * Ayarlar: the program itself, a closed list of sections (TASARIM section 2). A record of the engine
 * has its menu item; a small list is a tab of the page it is chosen on, and a rule stands in that
 * page's last tab, Kurallar: `<ListPage panel={<RulesPanel sections={…} />} …>`.
 */
const SettingsScreen: FC<SettingsScreenProps> = ({
  bridge,
  section = "company",
}) => {
  const navigation = useNavigation<Route>();
  const { has } = useEngine();
  const company = useCompanySettings();
  const documents = useDocumentChoiceSettings();
  const messages = useMessageTextSettings({ texts: MESSAGE_TEXTS });
  return (
    <SettingsPage
      sections={[
        { id: "company", ...company },
        ...(MESSAGE_TEXTS.length === 0
          ? []
          : [
              {
                id: "messages" as const,
                ...messages,
              },
            ]),
        { id: "documents", ...documents },
        ...(has("orders")
          ? [{ id: "series" as const, content: <SeriesList /> }]
          : []),
        {
          id: "transfer",
          content: (
            <>
              {HAS_IMPORT && (
                <ImportSettings
                  onStart={() => navigation.navigate({ view: "import" })}
                />
              )}
              <ExportSettings />
            </>
          ),
        },
        { id: "sample", content: <SampleSettings /> },
        {
          id: "backup",
          content: <BackupSettings bridge={bridge} />,
        },
        {
          id: LICENSE_SECTION,
          content: <LicenseSettingsSection />,
        },
      ]}
      current={section}
      onSelect={(next) =>
        navigation.replace({ view: "settings", section: next })
      }
    />
  );
};

export { SettingsScreen };
