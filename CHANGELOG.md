# Rai 0.3.0-beta.1

This preview reconstructs and extends the earlier 0.2 design. Full source compatibility with the previous temporary release has not been established.

- Track preserves an integer remainder. Constant 80 with a window of four reaches 80 on tick 18. The first four outputs for [80,80,80,0] remain [20,35,46,34].
- Logical operators now short circuit. Constant range errors fail earlier. Strict simulation can reject missing inputs and suspicious implicit declarations.
- New f32 and Q16.16 math, distance, voltage and time literals, period metadata and cooperative polling.
- Compact tensor operations, an execution trace viewer, format command, editor completions and serial fixtures for two development boards.
- New reserved words include every and প্রতি. Review C layouts again if migrating stored state.
