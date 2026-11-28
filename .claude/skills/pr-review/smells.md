# Smell baseline

Fowler's code smells (_Refactoring_, ch. 3), checked on every diff the repo's own rules are silent on. Each is a judgement call, labelled as a possible smell ("possible Feature Envy"), never a rule broken. Where an `AGENTS.md` endorses what a smell would flag, the repo wins and the smell is dropped.

Each reads _what it is_ → _how to fix_:

- **Mysterious Name**: a function, variable, or type whose name hides what it does or holds, or a word of the domain used against `GLOSSARY.md`. → rename it; if no honest name comes, the design is murky.
- **Duplicated Code**: the same logic shape in more than one hunk or file of the change. → extract the shared shape, call it from both.
- **Feature Envy**: a function that reaches into another module's data more than its own. → move it onto the data it envies.
- **Data Clumps**: the same few fields or params travelling together, a type wanting to be born. → bundle them into one schema or type, pass that.
- **Primitive Obsession**: a string or number standing in for a concept of the domain. → give the concept its own schema, branded if it must be told apart.
- **Repeated Switches**: the same `switch` or `if` cascade on the same type in several places. → one map both sites share, or a `Match` on a tagged union.
- **Shotgun Surgery**: one logical change forcing scattered edits across many files. → gather what changes together into one module.
- **Divergent Change**: one file edited for several unrelated reasons. → split it so each module changes for one reason.
- **Speculative Generality**: an abstraction, parameter, or hook for a need the issue doesn't have. → delete it; inline back until a real need shows.
- **Message Chains**: a long `a.b().c().d()` walk the caller shouldn't depend on. → hide the walk behind one function of the first module.
- **Middle Man**: a function or service that mostly delegates onward. → cut it and call the real target.
- **Shallow Module**: a module whose interface is nearly as large as what it hides. → merge it into its caller, or deepen it so it hides more.
