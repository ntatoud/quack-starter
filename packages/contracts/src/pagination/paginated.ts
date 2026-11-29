import { Effect, Schema } from "effect";

const PageNumber = Schema.Int.check(Schema.isGreaterThanOrEqualTo(1));

const defaultPageSize = 20;

const PageSize = Schema.Int.check(Schema.isBetween({ maximum: 100, minimum: 1 }));

const firstPage = PageNumber.pipe(Schema.withDecodingDefaultKey(Effect.succeed(1)));

const defaultSizedPage = PageSize.pipe(
  Schema.withDecodingDefaultKey(Effect.succeed(defaultPageSize)),
);

export const PaginationQuery = Schema.Struct({ page: firstPage, pageSize: defaultSizedPage });

export type PaginationQuery = typeof PaginationQuery.Type;

/** `total` counts every item, not only those of the page. */
export function paginated<Item extends Schema.Top>(
  item: Item,
): Schema.Struct<{ readonly items: Schema.$Array<Item>; readonly total: typeof Schema.Int }> {
  return Schema.Struct({ items: Schema.Array(item), total: Schema.Int });
}

export interface Paginated<Item> {
  readonly items: readonly Item[];
  readonly total: number;
}

export { defaultPageSize, PageNumber };
