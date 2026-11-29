import { formOptions, revalidateLogic } from "@tanstack/react-form";
import type { StandardSchemaV1 } from "@tanstack/react-form";
import { Schema } from "effect";

interface SchemaFormOptions<Values, Decoded> {
  readonly defaultValues: Values;
  readonly validationLogic: ReturnType<typeof revalidateLogic>;
  readonly validators: { readonly onDynamic: StandardSchemaV1<Values, Decoded> };
}

export const schemaFormOptions = <Values, Decoded>(
  schema: Schema.Codec<Decoded, Values>,
  defaultValues: Values,
): SchemaFormOptions<Values, Decoded> => {
  const validator: StandardSchemaV1<Values, Decoded> = Schema.toStandardSchemaV1(schema);

  return formOptions({
    defaultValues,
    validationLogic: revalidateLogic(),
    validators: { onDynamic: validator },
  });
};

export type { SchemaFormOptions };
