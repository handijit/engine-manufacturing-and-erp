import { sayError, useEngine } from "@handijitcom/app-kit/program-react";
import { hasOpenDialog, useNavigation } from "@handijitcom/app-kit/react";
import { scanCandidates } from "@handijitcom/devices";
import {
  useBarcodeScanner,
  useGlobalScan,
  useScanClaim,
} from "@handijitcom/devices/react";
import { SCAN_PREFIX } from "@handijitcom/engine-manufacturing-and-erp";
import { Alert, Field, Input, toast } from "@handijitcom/ui";
import type { ReactElement, ReactNode } from "react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import type { Route } from "./routes";

type Answer = {
  /** What was read so far of one record, kept until the next card. */
  readonly state: unknown;
  readonly message: string;
  readonly written: string | null;
};
type Workshop = {
  /** Grows with every record the cards wrote: an open page reads itself again. */
  readonly round: number;
  /**
   * Takes a card of the workshop; false when the code is not one. The card waits its turn behind
   * those read before it: nobody waits for it here, so the next one is not missed.
   */
  readonly read: (code: string) => boolean;
};

const WorkshopContext = createContext<Workshop>({
  round: 0,
  read: () => false,
});
const useWorkshop = (): Workshop => useContext(WorkshopContext);

const CARD = new RegExp(`^(${Object.values(SCAN_PREFIX).join("|")})-`, "iu");
const TONE_HZ = 220;
const TONE_SECONDS = 0.25;

/** A low tone: whoever reads cards at a bench does not look at the screen. */
const soundRefusal = (): void => {
  const audio = new AudioContext();
  const tone = audio.createOscillator();
  tone.frequency.value = TONE_HZ;
  tone.connect(audio.destination);
  tone.onended = () => void audio.close();
  tone.start();
  tone.stop(audio.currentTime + TONE_SECONDS);
};

/** A code as printed: a keyboard layout that changed its letters is read back when it is a card. */
const asPrinted = (code: string): string =>
  scanCandidates(code).find((each) => CARD.test(each.replaceAll("*", "-"))) ??
  code;

/**
 * Reads the workshop's cards on whatever screen is open (engine document 5.2, "Okutma
 * yönlendirmesi"): the operation on the föy, then the command, the reason and the number.
 */
const WorkshopProvider = ({
  children,
}: {
  readonly children: ReactNode;
}): ReactElement => {
  const { call } = useEngine();
  const [round, setRound] = useState(0);
  const state = useRef<unknown>(undefined);
  // One card at a time: the next is read over what the one before left.
  const queue = useRef(Promise.resolve());
  const latest = useRef(call);
  useEffect(() => {
    latest.current = call;
  });
  const read = useCallback((text: string): boolean => {
    const code = asPrinted(text);
    if (!CARD.test(code.replaceAll("*", "-"))) return false;
    queue.current = queue.current.then(async () => {
      try {
        const answer = await latest.current<Answer>("shopfloor.scan", {
          code,
          ...(state.current === undefined ? {} : { state: state.current }),
        });
        state.current = answer.state;
        if (answer.written === null) toast.info(answer.message);
        else {
          toast.success(answer.message);
          setRound((before) => before + 1);
        }
      } catch (error) {
        soundRefusal();
        toast.warning(sayError(error));
      }
    });
    return true;
  }, []);
  const workshop = useMemo(() => ({ round, read }), [round, read]);
  return (
    <WorkshopContext.Provider value={workshop}>
      {children}
    </WorkshopContext.Provider>
  );
};

type Scanned = {
  readonly kind: "lot" | "package" | "product" | "work_order";
  readonly id: string;
  readonly inspection: string | null;
};
const PAGES = {
  lot: "lot",
  package: "package",
  product: "product",
  work_order: "work-order",
} as const;

/**
 * A code read on a screen that takes none itself: a workshop card writes its record, a lot that
 * waits for a control opens it, anything else its own page.
 */
const GlobalScan = (): null => {
  const { call } = useEngine();
  const navigation = useNavigation<Route>();
  const { read } = useWorkshop();
  useGlobalScan<Scanned | "card">({
    isBlocked: hasOpenDialog,
    lookup: async (code) =>
      read(code) ? "card" : call<Scanned | null>("shell.scan.route", { code }),
    onFound: (found) => {
      if (found === "card") return;
      navigation.navigate(
        found.inspection === null
          ? { view: PAGES[found.kind], id: found.id }
          : { view: "inspection", id: found.inspection }
      );
    },
    onNotFound: ({ code }) => toast.warning(`${code} kayıtlı değil.`),
    onError: (error) => toast.error(sayError(error)),
  });
  return null;
};

type Said = { readonly text: string; readonly isTaken: boolean };
/** How long after a scan its own Enter may still come, in ms. */
const OWN_ENTER_MS = 50;

/** The box a screen reads codes in: the scanner from anywhere on the page, or typed and Enter. */
const ScanBox = ({
  label,
  onCode,
  placeholder = "Barkodu okutun ya da yazıp Enter'a basın",
}: {
  readonly label: string;
  readonly placeholder?: string;
  /** Takes a read code: what to say when it is taken; a thrown refusal is said as it is. */
  readonly onCode: (code: string) => Promise<string>;
}): ReactElement => {
  const { read } = useWorkshop();
  const [typed, setTyped] = useState("");
  const [last, setLast] = useState<Said | null>(null);
  const queue = useRef(Promise.resolve());
  const scannedAt = useRef(-OWN_ENTER_MS);
  const take = (code: string): void => {
    setTyped("");
    if (code.trim() === "") return;
    queue.current = queue.current.then(async () => {
      if (read(code)) return;
      try {
        setLast({ text: await onCode(code.trim()), isTaken: true });
      } catch (error) {
        soundRefusal();
        const why = sayError(error);
        setLast({
          text: why.includes(code) ? why : `${code}: ${why}`,
          isTaken: false,
        });
      }
    });
  };
  useScanClaim();
  useBarcodeScanner({
    scope: "scan-fields",
    onScan: ({ code }) => {
      scannedAt.current = performance.now();
      take(code);
    },
  });
  return (
    <div className="mfg-scan">
      <Field label={label}>
        {(props) => (
          <Input
            {...props}
            autoFocus
            autoComplete="off"
            data-scan-field=""
            data-testid="scan-box"
            value={typed}
            placeholder={placeholder}
            onChange={(event) => setTyped(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter") return;
              event.preventDefault();
              event.stopPropagation();
              // The scanner's own Enter: its code was taken a moment ago.
              if (performance.now() - scannedAt.current > OWN_ENTER_MS)
                take(typed);
            }}
          />
        )}
      </Field>
      {last === null ? null : (
        <Alert tone={last.isTaken ? "success" : "danger"} variant="inline">
          {last.text}
        </Alert>
      )}
    </div>
  );
};

export { GlobalScan, ScanBox, useWorkshop, WorkshopProvider };
