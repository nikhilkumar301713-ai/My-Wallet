import multer from "multer";

export default multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024, files: 1, fields: 3, fieldSize: 2048, fieldNameSize: 40, parts: 5 },
});
