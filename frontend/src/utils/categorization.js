export function predictionLabel(prediction) {
  if (!prediction) return "Earlier suggestion";
  if (prediction.confidence === "preference") return "Your preference";
  if (prediction.confidence === "supported") return "Model suggestion";
  return "Needs review";
}
