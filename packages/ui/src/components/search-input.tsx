import { useLayoutEffect, useRef, useState } from "react";
import type { ComponentProps, ReactElement, Ref } from "react";
import { InputClear } from "@ui-sdk/react/input";
import { SearchIcon, XIcon } from "lucide-react";

import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@quack/ui/components/input-group";
import { isFunction } from "#/lib/guards.ts";

function setRef<Value>(ref: Ref<Value> | undefined, value: Value) {
  if (isFunction(ref)) {
    const cleanup = ref(value);

    return (): void => {
      if (isFunction(cleanup)) cleanup();
      else ref(null);
    };
  }

  if (ref) ref.current = value;

  return (): void => {
    if (ref) ref.current = null;
  };
}

/**
 * Calls `onSearch` with the trimmed text once the typing pauses for `delay` ms, at once on Enter, on blur, or when
 * the text is cleared, and never twice in a row with the same text.
 * Uncontrolled: it shows a new `defaultValue` only when it is another search than the last it sent (Back, a reset),
 * so the search it sent coming back does not replace what was typed since.
 */
function SearchInput({
  defaultValue = "",
  onSearch,
  delay = 300,
  size = "md",
  className,
  clearLabel = "Clear search",
  onValueChange,
  onKeyDown,
  onBlur,
  ref,
  ...props
}: Omit<
  ComponentProps<typeof InputGroupInput>,
  "type" | "defaultValue" | "value" | "controller" | "ref"
> & {
  ref?: Ref<HTMLInputElement>;
  defaultValue?: string;
  onSearch: (search: string) => void;
  delay?: number;
  size?: ComponentProps<typeof InputGroup>["size"];
  clearLabel?: string;
}): ReactElement {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const searched = useRef(defaultValue.trim());
  const [value, setValue] = useState(defaultValue);

  useLayoutEffect(() => {
    if (defaultValue.trim() === searched.current) return;
    clearTimeout(timer.current);
    searched.current = defaultValue.trim();
    setValue(defaultValue);
  }, [defaultValue]);

  function search(text: string): void {
    clearTimeout(timer.current);
    const trimmed = text.trim();

    if (trimmed === searched.current) return;
    searched.current = trimmed;
    onSearch(trimmed);
  }

  // A search that is still waiting must not run once the input is gone. The compiler keeps it stable while `ref` is,
  // so React runs its cleanup on unmount only, not on every render.
  function attach(node: HTMLInputElement | null) {
    const detach = setRef(ref, node);

    return () => {
      clearTimeout(timer.current);
      detach();
    };
  }

  return (
    <InputGroup size={size} className={className}>
      <InputGroupAddon>
        <SearchIcon aria-hidden="true" />
      </InputGroupAddon>
      <InputGroupInput
        ref={attach}
        type="search"
        value={value}
        onValueChange={(text, details) => {
          onValueChange?.(text, details);
          setValue(text);
          clearTimeout(timer.current);

          if (text.trim() === "") search(text);
          else
            timer.current = setTimeout(() => {
              search(text);
            }, delay);
        }}
        onKeyDown={(event) => {
          onKeyDown?.(event);

          if (event.key === "Enter") search(event.currentTarget.value);
        }}
        // A search still waiting runs when the input is left, so a click that follows (a reset, a link) acts on it.
        onBlur={(event) => {
          onBlur?.(event);
          search(event.currentTarget.value);
        }}
        // The Clear button replaces the browser's own.
        className="[&::-webkit-search-cancel-button]:appearance-none"
        {...props}
      />
      <InputClear
        render={<InputGroupButton size="icon-xs" className="mr-1" />}
        aria-label={clearLabel}
      >
        <XIcon aria-hidden="true" />
      </InputClear>
    </InputGroup>
  );
}

export { SearchInput };
