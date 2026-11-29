function separatorOf(index: number, count: number): string {
  if (index === 0) {
    return "";
  }

  if (count === 2) {
    return " and ";
  }

  return index === count - 1 ? ", and " : ", ";
}

/** Each word of a list after the separator a sentence puts before it: "" before the first, then " and ", or ", ". */
export const listParts = <A>(
  words: readonly A[],
): readonly { readonly separator: string; readonly word: A }[] =>
  words.map((word, index) => ({ separator: separatorOf(index, words.length), word }));

/** Words joined as a sentence lists them: "a and b", "a, b, and c". */
export const listOf = (words: readonly string[]): string =>
  listParts(words)
    .map(({ separator, word }) => separator + word)
    .join("");
