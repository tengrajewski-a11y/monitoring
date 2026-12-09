import { PrismaClient } from "../generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

const adapter = new PrismaPg({
  connectionString: process.env.DATABASE_URL,
});

// Dłuższy limit transakcji: zapis do indeksu wyszukiwania dużych dokumentów (np. całodzienny
// przebieg posiedzenia Sejmu → setki fragmentów z tsvector) potrafi trwać dłużej niż domyślne 5 s.
export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({ adapter, transactionOptions: { timeout: 60_000, maxWait: 15_000 } });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
