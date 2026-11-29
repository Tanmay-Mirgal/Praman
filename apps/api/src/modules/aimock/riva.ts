import path from "node:path";
import { fileURLToPath } from "node:url";
import * as grpc from "@grpc/grpc-js";
import * as protoLoader from "@grpc/proto-loader";
import { config } from "../../config";

/**
 * NVIDIA Riva (speech) over gRPC. Works against NVIDIA-hosted functions (NVCF, authenticated with the same NVIDIA API
 * key) or a self-hosted Riva server. Function ids are configuration, not code: they differ per model and change over time.
 */

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "proto");
const defs = protoLoader.loadSync([path.join(dir, "riva_tts.proto"), path.join(dir, "riva_asr.proto")], { keepCase: true, longs: String, enums: Number, defaults: true, oneofs: true, includeDirs: [dir] });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const pkg = grpc.loadPackageDefinition(defs) as any;

const creds = (functionId: string) => {
  const secure = grpc.credentials.createSsl();
  const meta = grpc.credentials.createFromMetadataGenerator((_p, cb) => {
    const m = new grpc.Metadata();
    m.add("function-id", functionId);
    m.add("authorization", `Bearer ${config.nvidiaApiKey}`);
    cb(null, m);
  });
  return grpc.credentials.combineChannelCredentials(secure, meta);
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let ttsClient: any = null;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let asrClient: any = null;

export const rivaTtsConfigured = (): boolean => Boolean(config.aimock.riva.ttsFunctionId && config.aimock.riva.ttsFunctionId !== "off" && config.nvidiaApiKey);
export const rivaAsrConfigured = (): boolean => Boolean(config.aimock.riva.asrFunctionId && config.aimock.riva.asrFunctionId !== "off" && config.nvidiaApiKey);

export function ttsStub() {
  ttsClient ??= new pkg.nvidia.riva.tts.RivaSpeechSynthesis(config.aimock.riva.server, creds(config.aimock.riva.ttsFunctionId));
  return ttsClient;
}
export function asrStub() {
  asrClient ??= new pkg.nvidia.riva.asr.RivaSpeechRecognition(config.aimock.riva.server, creds(config.aimock.riva.asrFunctionId));
  return asrClient;
}
