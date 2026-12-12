import sharp from "sharp";
import { createWorker, PSM } from "tesseract.js";
import english from "@tesseract.js-data/eng";

process.once("message", async (image) => {
  let worker;
  let phase = "image";
  let result;
  try {
    const options = { limitInputPixels: 12_000_000, failOn: "warning" };
    const metadata = await sharp(image, options).metadata();
    if (!["jpeg", "png", "webp"].includes(metadata.format) || (metadata.pages || 1) !== 1 ||
      Math.min(metadata.width || 0, metadata.height || 0) < 40) throw Error("Invalid image");
    const clean = await sharp(image, options).autoOrient().flatten({ background: "#ffffff" })
      .resize(1800, 2400, { fit: "inside", withoutEnlargement: true }).greyscale().png().toBuffer();
    phase = "ocr";
    worker = await createWorker("eng", 1, { langPath: english.langPath, gzip: english.gzip,
      cacheMethod: "none", errorHandler: () => process.exit(1) });
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK });
    const { data } = await worker.recognize(clean);
    result = { text: data.text.slice(0, 24_000), confidence: data.confidence };
  } catch {
    result = { error: phase };
  } finally {
    if (worker) await worker.terminate().catch(() => {});
    if (process.connected) process.send(result);
  }
});
