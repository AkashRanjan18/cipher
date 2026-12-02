/**
 * The ten tokens raced: the busiest PumpSwap pools paired with SOL on
 * GeckoTerminal's Solana trending list, 2 Dec 2026. PumpSwap only, so one
 * decoder reads the chain for all of them; busy, so the price moves often
 * enough for a delay to show.
 */
export interface RaceToken {
  symbol: string;
  mint: string;
  pool: string;
}

export const TOKENS: RaceToken[] = [
  { symbol: "CatBoy", mint: "7u5N2a6aRjL3EpmvFp5LL7dNBHqeC6EAhZ6MMsUspump", pool: "EvsNVnUzckXUndTwga3bDmKygQLbYDARAjHz6DikQp6b" },
  { symbol: "Jellykit", mint: "As3rxG4S3zAfWiKfxdJmZNP2YERkif94yio9MZ7Jpump", pool: "uGJxymSRLaYrFMk2PKM4x9Q2oCFmYt3cKaQDvtcjwBU" },
  { symbol: "CLAUDIA", mint: "2j5SaS7xy776qCBpyPQbZjyQSAtKiFgrwjfErthnW2ZM", pool: "Fe7bpDYCs74GqiCUF14HwgUMToPKV1d9mDYVX5BTohFr" },
  { symbol: "JOB", mint: "9Pq7aLAbhDG2tTnS22cm6kuysZVcZpLFE368HWuypump", pool: "HAUVBmNthCFmG9SRXMvZ1GAXNpU955hkPdSAsC2cx4C8" },
  { symbol: "CATE", mint: "Ai66LHZG9MCzg1WKdawwqduVAXpNDUuV8M3uyq5ppump", pool: "HMzvsEEmtzHhvZNw9uwbaG85HCTmFnkbhzUx16cy7ca3" },
  { symbol: "BAG", mint: "4g7EmE4EnfiGde11HjPA3C4t8WKR4oW6VDcezP4aqhr4", pool: "7jL5GBvYPnYPw9iY2Tg3frr8T9K3r2iURNT64mEfaHhd" },
  { symbol: "INFINITE", mint: "daKZvBEvEvtnX5nhHjoNiuSTWQu5EFWBEJDPkZnm7or", pool: "D4vs4bTfSRRPaew5uLSkxbsgSTxYqkGRJiokfNMwSHKt" },
  { symbol: "ANSEM", mint: "9cRCn9rGT8V2imeM2BaKs13yhMEais3ruM3rPvTGpump", pool: "FnzKY6x7entQ1eR3D225dQyT7ybfka4PskBMQhb8L3CC" },
  { symbol: "mihao", mint: "4CxjZyMNoF1p6eXHXHv1TWpS2X47CuUmLwtGe18spump", pool: "Ho1aSG6WGH1FfXdEHrK2f4Ggt1Hoxo9s5jcLMDqeyeBz" },
  { symbol: "TROLL", mint: "5UUH9RTDiSpq6HKS6bp4NdU9PNJpXRXuiw6ShBTBhgH2", pool: "4w2cysotX6czaUGmmWg13hDpY4QEMG2CzeKYEQyK9Ama" },
];
