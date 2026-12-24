import {
  useNumberSettings,
  useSettingsForm,
} from "@handijitcom/app-kit/program-react";
import type { SettingsSectionState } from "@handijitcom/app-kit/program-react";
import { RulesPanel } from "@handijitcom/app-kit/react";
import { SETTING } from "@handijitcom/engine-manufacturing-and-erp";
import { Checkbox, Radio } from "@handijitcom/ui";
import type { ReactElement } from "react";

const PRICES = [
  { value: "last", label: "Son alış fiyatı" },
  { value: "average", label: "Ağırlıklı ortalama maliyet" },
] as const;

const useCostPrice = (): SettingsSectionState => {
  const { form, isDirty, isSaving, save, setForm } = useSettingsForm<{
    readonly price: string;
  }>({
    keys: [SETTING.costPrice],
    read: (values) => ({ price: values[SETTING.costPrice] as string }),
    write: ({ price }) => ({ [SETTING.costPrice]: price }),
    savedText: "Kurallar kaydedildi.",
  });
  return {
    isDirty,
    isSaving,
    onSave: save,
    content: (
      <div
        className="mfg-filters"
        role="radiogroup"
        aria-label="Malzeme fiyatı"
      >
        {PRICES.map(({ label, value }) => (
          <Radio
            key={value}
            name="cost-price"
            label={label}
            checked={form?.price === value}
            onChange={() => setForm({ price: value })}
          />
        ))}
      </div>
    ),
  };
};

const useQuarantine = (): SettingsSectionState => {
  const { form, isDirty, isSaving, save, setForm } = useSettingsForm<{
    readonly isHeld: boolean;
  }>({
    keys: [SETTING.quarantineReceipts],
    read: (values) => ({
      isHeld: values[SETTING.quarantineReceipts] === true,
    }),
    write: ({ isHeld }) => ({ [SETTING.quarantineReceipts]: isHeld }),
    savedText: "Kurallar kaydedildi.",
  });
  return {
    isDirty,
    isSaving,
    onSave: save,
    content: (
      <Checkbox
        label="Gelen her lot karantinaya düşsün"
        hint="İşaretlemezseniz yalnız kontrol planı olan ürünün lotu karantinada bekler."
        checked={form?.isHeld ?? false}
        onChange={(event) => setForm({ isHeld: event.target.checked })}
      />
    ),
  };
};

/** Kurallar of the products: how their cost is worked out and how what comes is let in. */
const ProductRules = (): ReactElement => {
  const overhead = useNumberSettings([
    {
      key: SETTING.overheadRate,
      label: "Genel gider",
      hint: "Malzeme ile işçilik ve makine toplamının üstüne eklenir.",
      kind: "percent",
      min: 0,
      max: 100_000,
      refusal: "0 ile 1.000 arasında bir oran yazın.",
    },
  ]);
  const price = useCostPrice();
  const quarantine = useQuarantine();
  return (
    <RulesPanel
      sections={[
        { id: "overhead", label: "Genel gider", ...overhead },
        {
          id: "price",
          label: "Malzeme fiyatı",
          description: "Maliyet bulunurken malzemenin hangi fiyatı kullanılır.",
          ...price,
        },
        { id: "quarantine", label: "Gelen lotlar", ...quarantine },
      ]}
    />
  );
};

export { ProductRules };
