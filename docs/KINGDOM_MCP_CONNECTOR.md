# Kingdom connector integration

Centipede consumes the fixed owner-authenticated Kingdom GET /integrations/mcp/contract through its existing same-origin read-only proxy. The Kingdom Engine management screen checks the contract against a narrow allowlist and displays what the connected service actually advertises. Old backends returning 404 are unsupported. No token, arbitrary endpoint, tool command or client pairing is forwarded. Plaintext `localhost` is normalized to numeric `127.0.0.1` before the bearer is sent; HTTPS retains the configured hostname for certificate-name verification.

Kingdom implementation: https://github.com/wests-cmd/kingdom/pull/205 (stacked on v1.3). Initial connector is local stdio, not a remote ChatGPT connector. A reported contract does not establish installation, enrollment, authorization, live connection or successful execution. Mutation admission, including workspace listing, is blocked until separately scoped identity and independent exact owner approval are implemented. Centipede rejects the older mutation-advertising contract. No direct side-tab operation is claimed.

## Acceptance gates for complete integration

1. Connect maintained MCP client with protocol conformance and separate scoped principal. For remote ChatGPT use, require supported remote transport and OAuth, authenticated TLS, audience/scope enforcement, revocation, rate limits, replay protection and audit.
2. Device enrollment and exact identity-bound routing to Laptop 1, Laptop 2 and DT1. Distinguish connected from stale/offline and reject mismatched targets.
3. Browser/desktop observation and actions use the existing governed desktop tools only after a local user grants access to an explicit target/window/tab. Verify foreground and URL before input, prevent secret capture, require per-action permission, report observed effects. Current ChatGPT in-app tab needs actual client-side support; MCP alone does not supply it.
4. Terminal and files use sandboxed bounded workspaces and fixed task recipes, not broad host access. Preserve owner approval, receipt verification and cancellation.
5. GUI enrollment, keyboard-free interaction, disconnect/revoke, real action receipts and secure update/recovery. Test actual hardware and the actual client; fixture tests do not establish deployment.

No deployment or update of currently running DT1 is performed by this change.

## Mandatory hostile-client gate

Treat malicious websites, untrusted model output, compromised devices and stolen tokens as hostile. Default deny; never use browser content as authority. Require short-lived audience/scope-bound credentials, replay protection, signed device identity, exact action/target/parameters/expiry approval independent of autonomy, revocation, quarantine, kill switch, rate limits, safe audit, sandboxing and verified receipts. No owner credential in external tools, raw clipboard, password capture, unrestricted shell, Docker socket, or broad forwarding. Test origin spoofing, DNS rebinding, stale focus, cross-device substitution, revoked sessions, token theft, privilege escalation, prompt injection, replay, races and compromised node isolation. Block merge/release when evidence is missing or fails. These are mandatory development work, not claims of existing protection. No remote gateway or mutation activation until both projects independently pass these gates.
