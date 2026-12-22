import type { ProgramBridge } from "@handijitcom/app-kit";
import {
  BackupSettings,
  ExportSettings,
  ImportSettings,
  LICENSE_SECTION,
  LicenseSettingsSection,
  SampleSettings,
  useCompanySettings,
  useMessageTextSettings,
} from "@handijitcom/app-kit/program-react";
import { SettingsPage, useNavigation } from "@handijitcom/app-kit/react";
import type { SettingsSectionId } from "@handijitcom/app-kit/react";
import {
  ALL_RECORDS,
  isImported,
  MESSAGE_TEXTS,
} from "@handijitcom/engine-manufacturing-and-erp";
import type { FC } from "react";

import type { Route } from "../routes";

type SettingsScreenProps = {
  readonly bridge: ProgramBridge;
  readonly section?: SettingsSectionId;
};

const HAS_IMPORT = ALL_RECORDS.some(isImported);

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
  const company = useCompanySettings();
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
