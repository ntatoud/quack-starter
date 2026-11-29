import type { ReactElement } from "react";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@quack/ui/components/select";

/** The select of the page sizes, named by the element `labelId` names. */
export function PageSizeControl({
  labelId,
  pageSize,
  sizes,
  onPageSizeChange,
}: Readonly<{
  labelId: string;
  pageSize: number;
  sizes: readonly number[];
  onPageSizeChange: (size: number) => void;
}>): ReactElement {
  return (
    <Select
      value={pageSize}
      onValueChange={(size) => {
        if (size !== null) onPageSizeChange(size);
      }}
    >
      <SelectTrigger size="sm" aria-labelledby={labelId} className="w-18">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {sizes.map((size) => (
          <SelectItem key={size} value={size}>
            {size}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
