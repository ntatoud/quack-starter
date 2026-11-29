import type { ReactElement } from "react";
import { SelectAllCheckbox, SelectRowCheckbox } from "#/data-table/lib/selection.tsx";

// Declared once: a header or cell renderer made anew is a new component, whose checkboxes would mount again (and lose
// the focus) whenever the columns change.
function SelectHeader(): ReactElement {
  return <SelectAllCheckbox />;
}

function SelectCell({ row }: { row: { id: string } }): ReactElement {
  return <SelectRowCheckbox rowId={row.id} />;
}

export { SelectHeader, SelectCell };
