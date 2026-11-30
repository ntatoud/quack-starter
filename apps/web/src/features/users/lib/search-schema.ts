import { Effect, Schema, SchemaTransformation } from "effect";

// Enough rows for any page a person reads; past it, a URL renders thousands of rows at once.
const maxPageSize = 100;

// A value that does not validate is replaced by `undefined`, not dropped: the router keeps the raw value of a key that
// validation drops. The state then takes its default, in the one form it has.
function orUndefined<Field extends Schema.Top>(schema: Field) {
  return Schema.optional(
    Schema.UndefinedOr(schema).pipe(Schema.catchDecoding(() => Effect.asSome(Effect.undefined))),
  );
}

const UrlScalar = Schema.Union([Schema.String, Schema.Finite, Schema.Boolean]);

// The router parses `?search=42` as a number: it is the search "42". A search of blanks is no search, as the toolbar
// sends it.
const SearchText = UrlScalar.pipe(
  Schema.decodeTo(
    Schema.UndefinedOr(Schema.String),
    SchemaTransformation.transform({
      decode: (value) => {
        const text = String(value);

        return text.trim() === "" ? undefined : text;
      },
      encode: (text) => text ?? "",
    }),
  ),
);

const ColumnIdList = Schema.Array(Schema.String);

// The router writes a list of names as `a,b` (`router.tsx`), and parses a link written before, which holds its JSON,
// to a list. A list of one name may come as a number or a boolean. `String` writes a list as its items parted by
// commas: either form splits the same.
const ColumnIdsInUrl = Schema.Union([Schema.Array(UrlScalar), UrlScalar]);

const ColumnIds = ColumnIdsInUrl.pipe(
  Schema.decodeTo(
    ColumnIdList,
    SchemaTransformation.transform<readonly string[], typeof ColumnIdsInUrl.Type>({
      decode: (value) =>
        String(value)
          .split(",")
          .filter((id) => id !== ""),
      encode: (ids) => ids,
    }),
  ),
);

type OptionalFilters<Filters extends object> = {
  readonly [Key in keyof Filters]: ReturnType<
    typeof orUndefined<Extract<Filters[Key], Schema.Decoder<unknown>>>
  >;
};

// A filter that needs no service to decode, as `validateSearch` runs without any.

type DataTableSearchSchema<Column extends string, Filters extends object> = Schema.Struct<
  {
    readonly dir: ReturnType<typeof orUndefined<Schema.Literals<readonly ["asc", "desc"]>>>;
    readonly hidden: ReturnType<typeof orUndefined<typeof ColumnIds>>;
    readonly orderBy: ReturnType<
      typeof orUndefined<Schema.Literals<readonly [Column, ...Column[]]>>
    >;
    readonly page: ReturnType<typeof orUndefined<Schema.Int>>;
    readonly pinned: ReturnType<typeof orUndefined<typeof ColumnIds>>;
    readonly size: ReturnType<typeof orUndefined<Schema.Int | Schema.Finite>>;
  } & Record<"search", ReturnType<typeof orUndefined<typeof SearchText>>> &
    OptionalFilters<Filters>
>;

export type DataTableFilterSchemas = Readonly<Record<string, Schema.Decoder<unknown>>>;

/**
 * The state of a table in the URL, for the `validateSearch` of a route (`Schema.toStandardSchemaV1`): the page, the
 * text searched, the sorting among `columns`, the hidden and pinned columns, and one filter per schema of `filters`.
 * A key left out stays out.
 */
export function dataTableSearchSchema<
  const Column extends string,
  const Filters extends object = object,
>({
  columns,
  pageSizes,
  filters,
}: Readonly<{
  columns: readonly [Column, ...(readonly Column[])];
  /**
   * The page sizes the table offers: any other size in the URL is dropped. Without them, a size up to 100. Share one
   * constant with `DataTablePagination`'s `pageSizes`, so the two do not drift apart.
   */
  pageSizes?: readonly number[];
  // `Filters` alone infers the literal type of the schemas given; the intersection checks each is a schema.
  filters?: Filters & DataTableFilterSchemas;
}>): DataTableSearchSchema<Column, Filters> {
  const offeredSize = Schema.makeFilter(
    (size: number) => pageSizes?.includes(size) === true || "a page size of the table",
  );

  const pageNumber = Schema.Int.check(Schema.isGreaterThanOrEqualTo(1));

  const sizeSchema =
    pageSizes === undefined
      ? Schema.Int.check(Schema.isBetween({ maximum: maxPageSize, minimum: 1 }))
      : Schema.Finite.check(offeredSize);

  return Schema.Struct({
    dir: orUndefined(Schema.Literals(["asc", "desc"])),
    hidden: orUndefined(ColumnIds),
    orderBy: orUndefined(Schema.Literals(columns)),
    page: orUndefined(pageNumber),
    pinned: orUndefined(ColumnIds),
    search: orUndefined(SearchText),
    size: orUndefined(sizeSchema),
    ...(Object.fromEntries(
      Object.entries<Schema.Decoder<unknown>>(filters ?? {}).map(([key, schema]) => [
        key,
        orUndefined(schema),
      ]),
    ) as OptionalFilters<Filters>),
  });
}

export type DataTableSearch<Field extends Schema.Top> = Field["Type"];

export type { DataTableSearchSchema, OptionalFilters };
