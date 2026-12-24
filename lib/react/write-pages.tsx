import { useNavigation, useReadOnly } from "@handijitcom/app-kit/react";
import { toast } from "@handijitcom/ui";
import type { ReactElement, ReactNode } from "react";
import { useEffect, useRef, useState } from "react";

import type { Route } from "./routes";

/** The pages that are a form from the start; the buttons that lead to them are greyed. */
const WRITE_VIEWS: ReadonlySet<Route["view"]> = new Set([
  "new-receipt",
  "new-shipment",
]);

let said: number | null = null;
/** Why nothing is written now, in the greyed button's words; asked again and again, it says it once. */
const sayLocked = (why: string): void => {
  if (said !== null) toast.dismiss(said);
  said = toast.info(why);
};

/** Opens what a key of the program asked for, on whatever screen is open. */
const KeyedScreen = ({
  onOpened,
  route,
}: {
  readonly route: Route | null;
  readonly onOpened: () => void;
}): null => {
  const navigation = useNavigation<Route>();
  const readOnly = useReadOnly();
  useEffect(() => {
    if (route === null) return;
    // The screen that is open stays as it is: nothing is drawn anew for a form that does not open.
    if (readOnly !== null && WRITE_VIEWS.has(route.view))
      sayLocked(readOnly.tooltip);
    else navigation.navigate(route);
    onOpened();
  }, [navigation, onOpened, readOnly, route]);
  return null;
};

/**
 * A form's page, however it was asked for (a help article's link). While the program is read-only
 * it does not open: it says why and returns to where the user was. One that was open before stays,
 * so that what is typed in it can still be read.
 */
const WritePage = ({
  children,
}: {
  readonly children: ReactNode;
}): ReactElement | null => {
  const { back } = useNavigation<Route>();
  const readOnly = useReadOnly();
  const [why] = useState(readOnly?.tooltip ?? null);
  const isLeft = useRef(false);
  useEffect(() => {
    if (why === null || isLeft.current) return;
    isLeft.current = true;
    sayLocked(why);
    back();
  }, [back, why]);
  return why === null ? <>{children}</> : null;
};

export { KeyedScreen, WritePage };
