import mongoose from "mongoose";
import { connectWithRetry } from "./dbRetry.js";

export default async function connectDb() {
  const options = {
    serverSelectionTimeoutMS: 25000,
    connectTimeoutMS: 10000,
    maxPoolSize: 20,
    ...(process.env.MONGODB_IPV4 === "true" ? { family: 4 } : {}),
  };
  await connectWithRetry({
    connect: () => mongoose.connect(process.env.MONGODB_URL, options),
    disconnect: () => mongoose.disconnect(),
  });
  console.info("MongoDB ready");
}
