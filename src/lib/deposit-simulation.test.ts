import { randomBytes, randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  canTransitionDepositRequest,
  createSignedSimulationEvent,
  getSimulationEventRejectionReason,
  getSimulationSecret,
  matchesStoredSimulationEvent,
  parseSimulationAmount,
  SIMULATION_ASSET_CODE,
  SIMULATION_DECIMALS,
  SIMULATION_NETWORK,
  SIMULATION_TOKEN_CONTRACT,
  verifySimulationEvent,
} from "./deposit-simulation";

describe("simulation-only deposit verification", () => {
  const secret = randomBytes(32);
  const request = {
    id: randomUUID(),
    amountBaseUnits: "1250000",
    assetCode: SIMULATION_ASSET_CODE,
    simulationDecimals: SIMULATION_DECIMALS,
  };

  it("uses decimal-safe simulation units without floating-point arithmetic", () => {
    expect(parseSimulationAmount("1.25")).toBe("1250000");
    expect(parseSimulationAmount("0.000001")).toBe("1");
    expect(() => parseSimulationAmount("0")).toThrow(/positive amount/i);
    expect(() => parseSimulationAmount("1.0000001")).toThrow(/six decimal places/i);
  });

  it("authenticates synthetic events and detects payload tampering", () => {
    const event = createSignedSimulationEvent({
      depositRequestId: request.id,
      amountBaseUnits: request.amountBaseUnits,
    }, secret);
    expect(verifySimulationEvent(event, secret)).toBe(true);
    expect(verifySimulationEvent({ ...event, amountBaseUnits: "1" }, secret)).toBe(false);
    expect(verifySimulationEvent({ ...event, signature: "invalid" }, secret)).toBe(false);
  });

  it("treats identical event replays as duplicates and conflicting payloads as different events", () => {
    const event = createSignedSimulationEvent({
      depositRequestId: request.id,
      amountBaseUnits: request.amountBaseUnits,
    }, secret);
    const storedEvent = { ...event };

    expect(matchesStoredSimulationEvent(storedEvent, event)).toBe(true);
    expect(
      matchesStoredSimulationEvent(storedEvent, {
        ...event,
        amountBaseUnits: "1250001",
      }),
    ).toBe(false);
    expect(
      matchesStoredSimulationEvent(storedEvent, {
        ...event,
        transactionHash: "SIMULATED-CONFLICTING-HASH",
      }),
    ).toBe(false);
  });

  it("does not allow a production environment variable to activate the simulator", () => {
    expect(getSimulationSecret("development", "true", secret.toString("base64"))).not.toBeNull();
    expect(getSimulationSecret("production", "true", secret.toString("base64"))).toBeNull();
    expect(getSimulationSecret("test", "true", secret.toString("base64"))).toBeNull();
    expect(getSimulationSecret("development", "true", "bad-key")).toBeNull();
  });

  it("rejects amounts and token/network identities that conflict with the request", () => {
    const validEvent = createSignedSimulationEvent({
      depositRequestId: request.id,
      amountBaseUnits: request.amountBaseUnits,
    }, secret);
    expect(getSimulationEventRejectionReason(validEvent, request)).toBeNull();
    expect(
      getSimulationEventRejectionReason(
        { ...validEvent, amountBaseUnits: "1250001" },
        request,
      ),
    ).toMatch(/amount or token identifier/i);
    expect(
      getSimulationEventRejectionReason(
        { ...validEvent, network: "UNAPPROVED_NETWORK" },
        request,
      ),
    ).toMatch(/network or token contract/i);
    expect(
      getSimulationEventRejectionReason(
        { ...validEvent, tokenContract: "REAL_TOKEN_CONTRACT" },
        request,
      ),
    ).toMatch(/network or token contract/i);
    expect(validEvent.network).toBe(SIMULATION_NETWORK);
    expect(validEvent.tokenContract).toBe(SIMULATION_TOKEN_CONTRACT);
  });

  it("allows only explicitly defined request state transitions", () => {
    expect(canTransitionDepositRequest("REQUESTED", "PENDING_VERIFICATION")).toBe(true);
    expect(canTransitionDepositRequest("PENDING_VERIFICATION", "VERIFIED")).toBe(true);
    expect(canTransitionDepositRequest("UNDER_REVIEW", "REJECTED")).toBe(true);
    expect(canTransitionDepositRequest("VERIFIED", "REJECTED")).toBe(false);
    expect(canTransitionDepositRequest("CANCELLED", "PENDING_VERIFICATION")).toBe(false);
  });
});
