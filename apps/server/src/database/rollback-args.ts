import { Option, Result } from "effect";

const ID = /^\d+$/u;
const flag = "--to";
const inlineFlag = `${flag}=`;
const noArguments = 0;
const oneArgument = 1;
const twoArguments = 2;

const usage = "Usage: rollback [--to <id>]";

function toValue(args: readonly string[]): Result.Result<Option.Option<string>, string> {
  if (args.length === noArguments) return Result.succeed(Option.none());

  const [first = "", second = ""] = args;

  if (args.length === oneArgument && first.startsWith(inlineFlag)) {
    return Result.succeed(Option.some(first.slice(inlineFlag.length)));
  }

  if (args.length === twoArguments && first === flag) return Result.succeed(Option.some(second));

  return Result.fail(`${usage}: unexpected ${args.join(" ")}`);
}

export interface RollbackArgs {
  readonly to: number | undefined;
}

export function rollbackArgs(args: readonly string[]): Result.Result<RollbackArgs, string> {
  return toValue(args).pipe(
    Result.flatMap((to): Result.Result<RollbackArgs, string> => {
      if (Option.isNone(to)) return Result.succeed({ to: undefined });

      if (!ID.test(to.value)) {
        return Result.fail("--to takes the id of a migration: a whole number, 0 or more.");
      }

      return Result.succeed({ to: Number(to.value) });
    }),
  );
}
