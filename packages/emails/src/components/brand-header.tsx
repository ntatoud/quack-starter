import { brand } from "@quack/brand/brand";
import type { ReactElement } from "react";
import { Column, Row, Section } from "react-email";

// The `Logo` of `@quack/brand`, in tables: mail clients lay out no flexbox.
export function BrandHeader(): ReactElement {
  return (
    <Section className="mb-6">
      <Row>
        <Column
          data-skip-in-text
          className="bg-primary text-primary-foreground h-8 w-8 rounded-lg text-center text-base font-semibold"
        >
          {brand.initial}
        </Column>
        <Column className="text-foreground pl-2 text-base font-semibold">{brand.name}</Column>
      </Row>
    </Section>
  );
}
