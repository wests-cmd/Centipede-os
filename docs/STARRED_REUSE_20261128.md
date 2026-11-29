# Peer service evidence aggregation

The existing Kingdom observation projection distinguished unsupported discovery
from missing evidence. Two current container peers both reporting `unsupported`
were incorrectly reduced to `unavailable`, implying a missing observation.

The projection now preserves `unsupported` across any number of unsupported
peers. Missing/malformed service evidence still takes precedence, in either
report order. Activity counts remain independently usable; service counts remain
unknown when discovery is unsupported or unavailable.

## Design reference and provenance

[codebase-memory-mcp's evidence and coverage design](https://github.com/DeusData/codebase-memory-mcp/blob/main/README.md)
keeps coverage gaps explicit and distinguishes recorded observations from absent
evidence. This small first-party correction applies that design principle to
Centipede's existing read-only projection. It does not integrate the MCP runtime,
copy upstream code, or change Kingdom's authority or freshness rules.

Reviewed README SHA-256:
`a77924bc04cf8135bc9b36920247c0b34c2434b9f432cb8ea6f7fbeea3c9bd1e`.
The upstream project is MIT licensed. No upstream files are vendored.

## Validation

`tests/unit/kingdom_observations.test.ts` adds repeated-unsupported and mixed-state
ordering cases. On base `df07941f86b4906462234903c3230133167898ca`, the repeated
unsupported case fails. With the correction, the 15 observation tests pass.

The complete local unit suite passes under Bun 1.4.5: 297 tests across 54 files.
Type checking and reality lint also pass. The Windows environment uses the
existing dependency cache and an explicit Python interpreter for fixtures.
Published previews and physical-device acceptance are unaffected by this source
change; release and browser acceptance remain separate checks.
