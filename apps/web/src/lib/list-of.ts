function separatorOf(index: number, count: number): string {
  if (index === 0) {
    return "";
  }

  if (count === 2) {
    return " and ";
  }

  if (index === count - 1) {
    return ", and ";
  }

  return ", ";
}

/** Each word of a list after the separator a sentence puts before it: "" before the first, then " and ", or ", ". */
export function listParts<Word>(
  words: readonly Word[],
): readonly { readonly separator: string; readonly word: Word }[] {
  return words.map((word, index) => ({ separator: separatorOf(index, words.length), word }));
}

/** Words joined as a sentence lists them: "a and b", "a, b, and c". */
export function listOf(words: readonly string[]): string {
  return listParts(words)
    .map(({ separator, word }) => separator + word)
    .join("");
}
