import type { ReactElement } from "react";

import type { DataTableFilter } from "#/data-table/lib/filters/filter.tsx";
import { ClearOptionsItem } from "#/data-table/lib/filters/options.tsx";
import {
  Menu,
  MenuContent,
  MenuRadioGroup,
  MenuRadioItem,
  MenuTrigger,
} from "@quack/ui/components/menu";

// A radio item holds text, so each boolean goes through the text of its item.
const valueOf = { false: false, true: true } as const;

function textOf(value: boolean | undefined): keyof typeof valueOf | null {
  if (value === undefined) return null;

  return `${value}`;
}

/** A filter that holds `true` or `false`, each under its label: "Yes" and "No" by default. */
export function booleanFilter({
  title,
  labels = { false: "No", true: "Yes" },
}: Readonly<{
  title: string;
  labels?: { readonly true: string; readonly false: string };
}>): DataTableFilter<boolean> {
  return {
    editor: ({ trigger, value, onValueChange, open, onOpenChange }) => {
      function choices(): ReactElement {
        return (
          <MenuRadioGroup
            value={textOf(value)}
            onValueChange={(next: keyof typeof valueOf) => {
              onValueChange(valueOf[next]);
            }}
          >
            <MenuRadioItem value="true" closeOnSelect>
              {labels.true}
            </MenuRadioItem>
            <MenuRadioItem value="false" closeOnSelect>
              {labels.false}
            </MenuRadioItem>
          </MenuRadioGroup>
        );
      }

      return (
        <Menu open={open} onOpenChange={onOpenChange}>
          <MenuTrigger {...trigger} />
          <MenuContent className="min-w-32">
            {choices()}
            {value !== undefined && (
              <ClearOptionsItem
                onClear={() => {
                  onValueChange();
                }}
              />
            )}
          </MenuContent>
        </Menu>
      );
    },
    summary: (value) => labels[`${value}`],
    title,
  };
}
