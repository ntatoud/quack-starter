import type { ReactElement, ReactNode } from "react";

import type { DataTableFilter } from "#/data-table/lib/filters/filter.tsx";
import {
  ClearOptionsItem,
  labelOf,
  OptionCount,
  OptionsAnnouncement,
  OptionsStatusItems,
  UnknownValue,
} from "#/data-table/lib/filters/options.tsx";
import type {
  DataTableFilterOption,
  DataTableOptionsStatus,
} from "#/data-table/lib/filters/options.tsx";
import {
  Menu,
  MenuContent,
  MenuRadioGroup,
  MenuRadioItem,
  MenuTrigger,
} from "@quack/ui/components/menu";

function choiceItem<Value extends string>(option: DataTableFilterOption<Value>): ReactElement {
  return (
    <MenuRadioItem key={option.value} value={option.value} closeOnSelect>
      {option.label}
      <OptionCount count={option.count} />
    </MenuRadioItem>
  );
}

function choices<Value extends string>(
  options: readonly DataTableFilterOption<Value>[],
  value: string | undefined,
  onValueChange: (value: Value) => void,
): ReactElement {
  return (
    <MenuRadioGroup
      value={value ?? null}
      onValueChange={(next) => {
        const option = options.find((candidate) => candidate.value === next);

        if (option !== undefined) onValueChange(option.value);
      }}
    >
      {options.map((option) => choiceItem(option))}
    </MenuRadioGroup>
  );
}

/** A filter that holds one of its options. It reads any text: the URL may hold a value the options lack. */
export function selectFilter<const Value extends string>({
  title,
  options,
  placeholder,
  ...status
}: Readonly<
  {
    title: string;
    options: readonly DataTableFilterOption<Value>[];
    placeholder?: string;
  } & DataTableOptionsStatus
>): DataTableFilter<string, Value> {
  return {
    editor: ({ trigger, value, onValueChange, open, onOpenChange }) => {
      function menu(): ReactElement {
        return (
          <Menu open={open} onOpenChange={onOpenChange}>
            <MenuTrigger {...trigger} />
            <MenuContent className="min-w-32">
              <OptionsStatusItems status={status} count={options.length} />
              {choices(options, value, onValueChange)}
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
      }

      return (
        <>
          {menu()}
          <OptionsAnnouncement status={status} count={options.length} open={open} />
        </>
      );
    },
    placeholder,
    summary: (value): ReactNode =>
      labelOf(options, value) ?? (
        <UnknownValue value={value} status={status} count={options.length} />
      ),
    title,
  };
}
