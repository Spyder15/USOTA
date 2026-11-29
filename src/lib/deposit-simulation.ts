import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";

export const SIMULATION_DECIMALS = 6;
export const SIMULATION_NETWORK = "SIMULATION_ONLY";
export const SIMULATION_TOKEN_CONTRACT = "SYNTHETIC_USDT_NO_VALUE";
export const SIMULATION_ASSET_CODE = "USDT";

export type SimulatedDepositEventPayload = {
  providerEventId: string;
  depositRequestId: string;
  transactionHash: string;
  amountBaseUnits: string;
  assetCode: string;
  tokenDecimals: number;
  network: string;
  tokenContract: string;
  senderAddress: string;
  receiverAddress: string;
  occurredAt: string;
};

export type SimulatedDepositEvent = SimulatedDepositEventPayload & {
  signature: string;
};

type StoredSimulationEvent = Pick<
  SimulatedDepositEvent,
  | "depositRequestId"
  | "providerEventId"
  | "transactionHash"
  | "amountBaseUnits"
  | "assetCode"
  | "tokenDecimals"
  | "network"
  | "tokenContract"
  | "senderAddress"
  | "receiverAddress"
  | "signature"
>;

export type DepositRequestStatus =
  | "REQUESTED"
  | "PENDING_VERIFICATION"
  | "UNDER_REVIEW"
  | "VERIFIED"
  | "REJECTED"
  | "CANCELLED";

const signedFields = [
  "providerEventId",
  "depositRequestId",
  "transactionHash",
  "amountBaseUnits",
  "assetCode",
  "tokenDecimals",
  "network",
  "tokenContract",
  "senderAddress",
  "receiverAddress",
  "occurredAt",
] as const satisfies readonly (keyof SimulatedDepositEventPayload)[];

function canonicalPayload(payload: SimulatedDepositEventPayload) {
  return JSON.stringify(signedFields.map((field) => payload[field]));
}

function signPayload(payload: SimulatedDepositEventPayload, secret: Buffer) {
  return createHmac("sha256", secret)
    .update(canonicalPayload(payload))
    .digest("hex");
}

export function matchesStoredSimulationEvent(
  existing: StoredSimulationEvent,
  event: SimulatedDepositEvent,
) {
  return (
    existing.depositRequestId === event.depositRequestId &&
    existing.providerEventId === event.providerEventId &&
    existing.transactionHash === event.transactionHash &&
    existing.amountBaseUnits === event.amountBaseUnits &&
    existing.assetCode === event.assetCode &&
    existing.tokenDecimals === event.tokenDecimals &&
    existing.network === event.network &&
    existing.tokenContract === event.tokenContract &&
    existing.senderAddress === event.senderAddress &&
    existing.receiverAddress === event.receiverAddress &&
    existing.signature === event.signature
  );
}

export function isSimulationRuntimeAllowed(
  nodeEnvironment: string | undefined,
  explicitOptIn: string | undefined,
) {
  return nodeEnvironment === "development" && explicitOptIn === "true";
}

export function parseSimulationAmount(input: string): string {
  const normalized = input.trim();
  const match = /^(?:0|[1-9]\d{0,71})(?:\.(\d{1,6}))?$/.exec(normalized);
  if (!match || /^0(?:\.0{1,6})?$/.test(normalized)) {
    throw new Error("Enter a positive amount with at most six decimal places.");
  }
  const [whole = "0", fraction = ""] = normalized.split(".");
  return (BigInt(whole) * 10n ** BigInt(SIMULATION_DECIMALS) +
    BigInt(fraction.padEnd(SIMULATION_DECIMALS, "0") || "0")).toString();
}

export function createSignedSimulationEvent(
  input: {
    depositRequestId: string;
    amountBaseUnits: string;
  },
  secret: Buffer,
): SimulatedDepositEvent {
  const payload: SimulatedDepositEventPayload = {
    providerEventId: randomUUID(),
    depositRequestId: input.depositRequestId,
    transactionHash: `SIMULATED-${randomUUID()}`,
    amountBaseUnits: input.amountBaseUnits,
    assetCode: SIMULATION_ASSET_CODE,
    tokenDecimals: SIMULATION_DECIMALS,
    network: SIMULATION_NETWORK,
    tokenContract: SIMULATION_TOKEN_CONTRACT,
    senderAddress: "SIMULATED_SENDER",
    receiverAddress: "SIMULATED_RECEIVER",
    occurredAt: new Date().toISOString(),
  };
  return { ...payload, signature: signPayload(payload, secret) };
}

export function verifySimulationEvent(
  event: SimulatedDepositEvent,
  secret: Buffer,
): boolean {
  if (!/^[a-f0-9]{64}$/.test(event.signature)) {
    return false;
  }
  const expected = Buffer.from(signPayload(event, secret), "hex");
  const actual = Buffer.from(event.signature, "hex");
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export function getSimulationEventRejectionReason(
  event: SimulatedDepositEvent,
  request: {
    id: string;
    amountBaseUnits: string;
    assetCode: string;
    simulationDecimals: number;
  },
) {
  if (event.depositRequestId !== request.id) {
    return "Event references a different deposit request.";
  }
  if (
    event.amountBaseUnits !== request.amountBaseUnits ||
    event.assetCode !== request.assetCode ||
    event.tokenDecimals !== request.simulationDecimals
  ) {
    return "Event amount or token identifier does not match the deposit request.";
  }
  if (
    event.network !== SIMULATION_NETWORK ||
    event.tokenContract !== SIMULATION_TOKEN_CONTRACT
  ) {
    return "Event network or token contract is not the simulation-only identifier.";
  }
  if (
    !event.transactionHash.startsWith("SIMULATED-") ||
    event.senderAddress !== "SIMULATED_SENDER" ||
    event.receiverAddress !== "SIMULATED_RECEIVER"
  ) {
    return "Event does not contain simulation-only transaction evidence.";
  }
  return null;
}

export function canTransitionDepositRequest(
  from: DepositRequestStatus,
  to: DepositRequestStatus,
) {
  const transitions: Record<DepositRequestStatus, DepositRequestStatus[]> = {
    REQUESTED: ["PENDING_VERIFICATION", "CANCELLED"],
    PENDING_VERIFICATION: ["VERIFIED", "UNDER_REVIEW", "CANCELLED"],
    UNDER_REVIEW: ["PENDING_VERIFICATION", "REJECTED"],
    VERIFIED: [],
    REJECTED: [],
    CANCELLED: [],
  };
  return transitions[from].includes(to);
}

export function getSimulationSecret(
  nodeEnvironment: string | undefined,
  explicitOptIn: string | undefined,
  encodedSecret: string | undefined,
): Buffer | null {
  if (!isSimulationRuntimeAllowed(nodeEnvironment, explicitOptIn) || !encodedSecret) {
    return null;
  }
  const secret = Buffer.from(encodedSecret, "base64");
  return secret.length === 32 ? secret : null;
}
