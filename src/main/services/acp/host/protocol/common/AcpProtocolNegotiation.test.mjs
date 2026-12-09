import assert from "node:assert/strict";
import test from "node:test";
import { ACP_CLIENT_CAPABILITIES, ACP_PROTOCOL_VERSION, readAcpCapabilities, supportsAcpProtocolVersion } from "../../../../../../shared/acpProtocol.ts";
import { normalizeHarnessVerification, verificationFromReport } from "../../../../../../core/domain/harness/HarnessConfiguration.ts";

test("ACP client advertises the implemented optional capabilities", () => {
  assert.equal(ACP_PROTOCOL_VERSION, 1);
  assert.deepEqual(ACP_CLIENT_CAPABILITIES.fs, { readTextFile: true, writeTextFile: true });
  assert.deepEqual(ACP_CLIENT_CAPABILITIES.session, { configOptions: {} });
});

test("ACP protocol negotiation accepts v1 and rejects unsupported versions", () => {
  assert.equal(supportsAcpProtocolVersion(1), true);
  assert.equal(supportsAcpProtocolVersion(2), false);
  assert.equal(supportsAcpProtocolVersion(undefined), false);
});

test("missing, partial, and unknown advertised capabilities are handled safely", () => {
  assert.deepEqual(readAcpCapabilities(undefined), {
    additionalDirectories: false,
    systemPrompt: false,
    sessionList: false,
    sessionResume: false
  });
  assert.deepEqual(readAcpCapabilities({
    sessionCapabilities: { additionalDirectories: true, list: false, unknownFutureFlag: true },
    unknownFutureCapability: true
  }), {
    additionalDirectories: true,
    systemPrompt: false,
    sessionList: false,
    sessionResume: false
  });
});

test("ACP diagnostics survive configuration persistence and discard invalid versions", () => {
  const report = {
    ok: true,
    checkedAt: 100,
    durationMs: 12,
    agentName: "Test ACP",
    agentVersion: "9.4.1",
    protocolVersion: 1,
    capabilities: {
      additionalDirectories: true,
      systemPrompt: false,
      sessionList: true,
      sessionResume: false
    }
  };
  const saved = verificationFromReport(report);
  assert.equal(saved.protocolVersion, 1);
  assert.deepEqual(saved.capabilities, report.capabilities);
  assert.equal(normalizeHarnessVerification({ ...saved, protocolVersion: 2 })?.protocolVersion, undefined);
});
