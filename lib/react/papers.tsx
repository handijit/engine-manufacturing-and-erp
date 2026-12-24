import type { ProgramBridge } from "@handijitcom/app-kit";
import { ContentCard } from "@handijitcom/app-kit/react";
import { createAttachmentClient } from "@handijitcom/domain-attachment";
import { AttachmentPanel } from "@handijitcom/domain-attachment/react";
import { ATTACHMENTS_CHANNEL } from "@handijitcom/engine-manufacturing-and-erp";
import type { ReactElement, ReactNode } from "react";
import { createContext, useContext, useMemo } from "react";

/** The page's half of the drawings and papers; main keeps the files. */
const clientOf = ({ invoke }: ProgramBridge) =>
  createAttachmentClient((method, args) =>
    invoke(ATTACHMENTS_CHANNEL, { method, args })
  );
type Papers = ReturnType<typeof clientOf>;

const PapersContext = createContext<Papers | null>(null);
const PapersProvider = ({
  bridge,
  children,
}: {
  readonly bridge: ProgramBridge;
  readonly children: ReactNode;
}): ReactElement => {
  const papers = useMemo(() => clientOf(bridge), [bridge]);
  return (
    <PapersContext.Provider value={papers}>{children}</PapersContext.Provider>
  );
};
const usePapers = (): Papers => useContext(PapersContext) as Papers;

/** What the papers of each kind of record are kept under. */
const PAPERS_OF = {
  product: "product.product",
  equipment: "mfg.equipment",
  nonconformity: "mfg.nonconformity",
} as const;

/** The drawings and papers of a record, in a card of its page. */
const PapersCard = ({
  id,
  of,
  title,
}: {
  readonly of: keyof typeof PAPERS_OF;
  readonly id: string;
  readonly title: string;
}): ReactElement => (
  <ContentCard>
    <AttachmentPanel
      api={usePapers()}
      entity={{ type: PAPERS_OF[of], id }}
      title={title}
      hasOpenButton
      isAddPrimary={false}
      // Photos and drawings: no paper with only a number and days to watch.
      canAddWithoutFile={false}
    />
  </ContentCard>
);

/** The drawings of a product as the föy prints them: their small pictures. */
const useDrawings = (): ((
  product: string
) => Promise<
  readonly { readonly title: string; readonly image: string }[]
>) => {
  const api = usePapers();
  return async (product) => {
    const papers = await api.list({ type: PAPERS_OF.product, id: product });
    const pictures = await Promise.all(
      papers.map(async ({ id, title }) => ({
        title,
        image: (await api.preview({ documentId: id })).thumbnail,
      }))
    );
    return pictures.flatMap(({ image, title }) =>
      image === null ? [] : [{ image, title }]
    );
  };
};

export { PapersCard, PapersProvider, useDrawings };
