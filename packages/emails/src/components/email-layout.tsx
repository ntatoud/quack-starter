import { emailTheme } from "@quack/brand/email-theme";
import type { ReactNode, ReactElement } from "react";
import {
  Body,
  Container,
  Head,
  Html,
  Preview,
  Section,
  Tailwind,
  Text,
  pixelBasedPreset,
} from "react-email";

import { BrandHeader } from "#/components/brand-header.tsx";

const tailwindConfig = {
  presets: [pixelBasedPreset],
  theme: { extend: { borderRadius: emailTheme.radii, colors: emailTheme.colors } },
};

export function EmailLayout({
  preview,
  reason,
  children,
}: Readonly<{
  preview: string;
  reason: string;
  children: ReactNode;
}>): ReactElement {
  const body = (
    <Body className="bg-muted m-0 px-3 py-10 font-sans">
      <Container className="mx-auto max-w-[480px]">
        <BrandHeader />
        <Section className="bg-background border-border rounded-xl border border-solid px-6 py-6">
          {children}
        </Section>
        <Text className="text-muted-foreground mx-0 mt-6 mb-0 text-center text-xs leading-5">
          You got this email because {reason}
        </Text>
      </Container>
    </Body>
  );

  return (
    <Html lang="en">
      <Tailwind config={tailwindConfig}>
        <Head />
        <Preview>{preview}</Preview>
        {body}
      </Tailwind>
    </Html>
  );
}
