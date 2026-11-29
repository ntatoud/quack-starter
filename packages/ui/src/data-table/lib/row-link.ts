/** What a row's link must take, to cover its cells without being heard in each of them. */
export interface RowLinkProps {
  readonly className: string;
  readonly tabIndex: number;
  readonly "aria-hidden"?: boolean;
  readonly "data-slot": string;
}
