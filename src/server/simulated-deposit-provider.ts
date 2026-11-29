import "server-only";
import {
  createSignedSimulationEvent,
  getSimulationSecret,
  verifySimulationEvent,
} from "@/lib/deposit-simulation";

export function getSimulatedDepositProvider() {
  const secret = getSimulationSecret(
    process.env.NODE_ENV,
    process.env.USOTA_SIMULATED_DEPOSITS_ENABLED,
    process.env.USOTA_SIMULATION_HMAC_KEY,
  );
  if (!secret) {
    return null;
  }
  return {
    createEvent(input: {
      depositRequestId: string;
      amountBaseUnits: string;
    }) {
      return createSignedSimulationEvent(input, secret);
    },
    verifyEvent(event: Parameters<typeof verifySimulationEvent>[0]) {
      return verifySimulationEvent(event, secret);
    },
  };
}
