import { fork } from "node:child_process";
import { fileURLToPath } from "node:url";
import { httpError } from "../utils/ledger.js";

export const maxReceiptBytes = 5 * 1024 * 1024;
let active = 0;

export function receiptFormat(image) {
  if (!Buffer.isBuffer(image) || image.length < 16) return null;
  if (image.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return "png";
  if (image[0] === 255 && image[1] === 216 && image[2] === 255) return "jpeg";
  if (image.toString("ascii", 0, 4) === "RIFF" && image.toString("ascii", 8, 12) === "WEBP") return "webp";
  return null;
}

export async function recognizeReceipt(image) {
  if (!receiptFormat(image)) throw httpError(415, "Choose a JPEG, PNG or WebP receipt image.");
  if (image.length > maxReceiptBytes) throw httpError(413, "Receipt images must be 5 MB or smaller.");
  if (active >= 2) throw httpError(503, "Receipt scanning is busy. Try again shortly.");
  active++;
  try {
    return await new Promise((resolve, reject) => {
      const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
        ["path", "systemroot", "windir", "tmp", "temp", "tmpdir"].includes(key.toLowerCase())));
      const child = fork(fileURLToPath(new URL("./receiptOcrWorker.js", import.meta.url)), [], {
        env, stdio: ["ignore", "ignore", "ignore", "ipc"], serialization: "advanced", execArgv: ["--max-old-space-size=128"],
      });
      const unavailable = () => httpError(503, "Receipt recognition is temporarily unavailable. Try manual entry.");
      const timer = setTimeout(() => finish(unavailable()), 15_000);
      let done = false;
      function finish(error, result) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        child.kill();
        if (error) reject(error);
        else resolve(result);
      }
      child.once("message", (result) => {
        if (result?.error === "image") return finish(httpError(422,
          "The image could not be decoded. Use a static JPEG, PNG or WebP between 40 pixels per side and 12 megapixels."));
        if (!result || result.error || typeof result.text !== "string") return finish(unavailable());
        if (!result.text.trim()) return finish(httpError(422, "No readable text was found. Try a clearer photo or enter it manually."));
        finish(null, result);
      });
      child.once("error", () => finish(unavailable()));
      child.once("exit", () => finish(unavailable()));
      child.send(image, (error) => { if (error) finish(unavailable()); });
    });
  } finally {
    active--;
  }
}
