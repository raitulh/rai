# Security and reporting

The current beta has no independent audit. Review source and generated C before running native builds. The CLI invokes a local compiler for the build command. Use trusted toolchains, isolate untrusted programs and validate host-provided inputs. The interpreter's operation limits do not provide a security boundary.

For a sensitive finding use private reporting on the repository if available. Otherwise ask for a confidential contact in an issue without exposing details. Include the version, platform, impact and a minimal reproduction in the private report. Omit credentials and device identifiers. No version is qualified for safety-critical control.
