import { PrismaClient } from "@prisma/client";

const preview = process.env.VERCEL_ENV === "preview";
if (preview && (!process.env.PREVIEW_DATABASE_URL || process.env.PREVIEW_DATABASE_URL === process.env.DATABASE_URL)) {
  throw new Error("Für Vorschauen ist eine separate PREVIEW_DATABASE_URL erforderlich.");
}
const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
};

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    ...(preview ? { datasourceUrl: process.env.PREVIEW_DATABASE_URL } : {}),
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"]
  });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
