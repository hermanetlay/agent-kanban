import { Context, type Effect, Layer } from "effect";
import { todo } from "./not-implemented.ts";

// biome-ignore lint/suspicious/noExplicitAny: Phase-0 stub
type Any = any;
type M = (input: Any) => Effect.Effect<Any, Any, Any>;

export interface DoctorShape {
  run: M;
}

/** Store doctor/repair (RFC-0003 §2). Phase 12 implements. */
export class Doctor extends Context.Service<Doctor, DoctorShape>()(
  "kb/Doctor",
) {}

const stub = (name: string): M =>
  ((_input: Any) => todo(`Doctor.${name}`)()) as M;

export const DoctorLive: Layer.Layer<Doctor> = Layer.succeed(Doctor, {
  run: stub("run"),
});
