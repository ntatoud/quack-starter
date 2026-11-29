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
import { Menu, MenuCheckboxItem, MenuContent, MenuTrigger } from "@quack/ui/components/menu";

const namedLabels = 2;

function SelectedCount({ count }: Readonly<{ count: number }>): string {
  return `${count} selected`;
}

function optionItem(
  option: DataTableFilterOption<string>,
  checked: boolean,
  onCheckedChange: () => void,
): ReactElement {
  return (
    <MenuCheckboxItem
      indicator="checkbox"
      key={option.value}
      value={option.value}
      checked={checked}
      onCheckedChange={onCheckedChange}
    >
      {option.label}
      <OptionCount count={option.count} />
    </MenuCheckboxItem>
  );
}

/** A value the options lack stays ticked in the menu, until it is unticked. */
function unknownItem({
  unknown,
  status,
  count,
  onCheckedChange,
}: Readonly<{
  unknown: string;
  status: DataTableOptionsStatus;
  count: number;
  onCheckedChange: () => void;
}>): ReactElement {
  return (
    <MenuCheckboxItem
      indicator="checkbox"
      key={unknown}
      value={unknown}
      checked
      onCheckedChange={onCheckedChange}
    >
      <UnknownValue value={unknown} status={status} count={count} />
    </MenuCheckboxItem>
  );
}

/**
 * A filter that holds any number of its options, in the order of the options. A value the options do not hold
 * stays, after the others and ticked in the menu, until it is unticked or cleared.
 */
export function multiSelectFilter<const Value extends string>({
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
>): DataTableFilter<readonly string[], Value[]> {
  const known = new Set<string>(options.map((option) => option.value));

  // Once each, though the URL may repeat them.
  function unknownOf(values: readonly string[]): string[] {
    return [...new Set(values.filter((value) => !known.has(value)))];
  }

  // A value the options lack came from the field, so it is one of the field's values.
  function ordered(values: readonly string[]): Value[] {
    return [
      ...options.map((option) => option.value).filter((value) => values.includes(value)),
      ...unknownOf(values),
    ] as Value[];
  }

  function toggledIn(current: readonly string[], toggled: string): Value[] {
    if (current.includes(toggled)) return ordered(current.filter((other) => other !== toggled));

    return ordered([...current, toggled]);
  }

  return {
    editor: ({ trigger, value = [], onValueChange, open, onOpenChange }) => {
      // From the value as it is once earlier ticks land, not as this render saw it: quick ticks all count.
      // The tick of the menu comes from this render too: a second quick tick of one option undoes the first.
      function toggling(toggled: string) {
        return () => {
          onValueChange((current = []) => toggledIn(current, toggled));
        };
      }

      function menu(): ReactElement {
        return (
          <Menu open={open} onOpenChange={onOpenChange}>
            <MenuTrigger {...trigger} />
            <MenuContent className="min-w-36">
              <OptionsStatusItems status={status} count={options.length} />
              {options.map((option) =>
                optionItem(option, value.includes(option.value), toggling(option.value)),
              )}
              {unknownOf(value).map((unknown) =>
                unknownItem({
                  count: options.length,
                  onCheckedChange: toggling(unknown),
                  status,
                  unknown,
                }),
              )}
              {value.length > 0 && (
                <ClearOptionsItem
                  onClear={() => {
                    onValueChange([]);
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
    summary: (values): ReactNode => {
      const shown = ordered(values);

      if (shown.length > namedLabels) return <SelectedCount count={shown.length} />;

      return shown.map((value, index) => (
        <span key={value}>
          {index > 0 && ", "}
          {labelOf(options, value) ?? (
            <UnknownValue value={value} status={status} count={options.length} />
          )}
        </span>
      ));
    },
    title,
  };
}
