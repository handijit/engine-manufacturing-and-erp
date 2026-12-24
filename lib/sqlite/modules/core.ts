import { documentChoiceOps } from "@handijitcom/doc-template/sqlite";
import {
  operation,
  operationTable,
  settingsOps,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import { IN, refuse } from "../kit";
import type { MfgWorld } from "../world";

/** A message text of Ayarlar › Mesaj metinleri: never empty. */
const messageText = z
  .string()
  .trim()
  .min(1, "Mesaj metni boş kalmaz.")
  .max(4000);

/** The rule of a setting's value, by its key; a setting without one keeps any JSON value. */
const schemaOf = (key: string): z.ZodType | undefined =>
  key.startsWith("messaging.text.") ? messageText : undefined;

const outputItem = z.object({
  output: z.string(),
  record: z.string(),
  layout: z.string().optional(),
  params: z.record(z.string(), z.unknown()).optional(),
});

/** `core`: the settings, the program's words and the outputs main asks for. */
const coreModule = ({
  operations,
  outputs,
  program,
  settings,
  undo,
}: MfgWorld): OperationTable => ({
  ...settingsOps(operations, {
    settings,
    schemaOf,
    terms: program.terms,
  }),
  ...operationTable(operations, "core", {
    "core.undo.peek": operation({
      input: IN.noInput,
      run: () => {
        const step = undo.peek();
        return step === null ? null : { step: step.to, label: step.label };
      },
    }),
    // `step` is the one a message offered: what was written after it is not taken back for it.
    "core.undo": operation({
      input: z.object({ step: z.number().int().optional() }).default({}),
      write: true,
      run: ({ step: asked }) => {
        if (asked !== undefined && undo.peek()?.to !== asked)
          refuse(
            "WRONG_STATUS",
            "Ardından başka bir değişiklik yapıldı; bu işlem artık geri alınmaz."
          );
        const step = undo.undo();
        return step === null
          ? refuse("NOT_FOUND", "Geri alınacak bir işlem yok.")
          : { label: step.label };
      },
    }),
    // app-kit's `DOCUMENT_CHOICE_CHANNELS`: Ayarlar › Belge seçenekleri asks by these names.
    "core.document.choices": operation({
      input: z.unknown(),
      run: documentChoiceOps(outputs).get,
    }),
    "core.document.choices.save": operation({
      input: z.unknown(),
      undo: "Belge seçenekleri değişti",
      run: documentChoiceOps(outputs).save,
    }),
    // A paper is kept by the operation that issues it (ORTAK section 15), never by a look at it.
    "outputs.render": operation({
      input: outputItem,
      run: (item) => outputs.render(item, { keep: false }),
    }),
    "outputs.merge": operation({
      input: z.object({ items: z.array(outputItem).min(1) }),
      run: ({ items }) => outputs.merge(items, { keep: false }),
    }),
    "outputs.excel": operation({ input: outputItem, run: outputs.excel }),
  }),
});

export { coreModule };
