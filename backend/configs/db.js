import mongoose from "mongoose";

export default async function connectDb() {
  await mongoose.connect(process.env.MONGODB_URL, {
    serverSelectionTimeoutMS: 8000, maxPoolSize: 20,
    ...(process.env.MONGODB_IPV4 === "true" ? { family: 4 } : {}),
  });
  console.info("MongoDB ready");
}
