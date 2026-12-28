# Rai 0.4.0-alpha.1

- [Phase 5](docs/phase-5.md) adds local function libraries, built-in motion and signal modules, value structs and integer enums.
- Native emission reuses temporary slots and accepts an optional byte budget. C entry points return −2 for null arguments.
- Export host LLVM IR and linkable objects. The optional Clang path lowers through C99.
- New reserved words are use, enum, struct, ব্যবহার, তালিকা and গঠন. Rename conflicting identifiers before upgrading.
- Local directory add only. There is no online package registry.

# Rai 0.3.0-beta.1

This preview reconstructs and extends the earlier 0.2 design. Full source compatibility with the previous temporary release has not been established.

- Track preserves an integer remainder. Constant 80 with a window of four reaches 80 on tick 18. The first four outputs for [80,80,80,0] remain [20,35,46,34].
- Logical operators now short circuit. Constant range errors fail earlier. Strict simulation can reject missing inputs and suspicious implicit declarations.
- New f32 and Q16.16 math, distance, voltage and time literals, period metadata and cooperative polling.
- Compact tensor operations, an execution trace viewer, format command, editor completions and serial fixtures for two development boards.
- New reserved words include every and প্রতি. Review C layouts again if migrating stored state.
