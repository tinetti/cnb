import { CAP } from "./stage";

export type Idea = { name: string; price: number };

// Rough typical used prices (USD, late 2026), for inspiration only.
export const CARS: Idea[] = [
  { name: "1990-97 Mazda Miata (NA)", price: 9_000 },
  { name: "1999-05 Mazda Miata (NB)", price: 10_000 },
  { name: "2001-06 BMW M3 (E46)", price: 30_000 },
  { name: "2008-13 BMW M3 (E90/E92)", price: 32_000 },
  { name: "1999-04 Porsche 911 (996)", price: 35_000 },
  { name: "2005-08 Porsche 911 (997.1)", price: 50_000 },
  { name: "1997-04 Porsche Boxster (986)", price: 14_000 },
  { name: "2006-12 Porsche Cayman (987)", price: 30_000 },
  { name: "2000-09 Honda S2000", price: 28_000 },
  { name: "1997-01 Acura Integra Type R", price: 45_000 },
  { name: "2016-20 Ford Mustang Shelby GT350", price: 50_000 },
  { name: "2015-17 Ford Mustang GT", price: 24_000 },
  { name: "1997-04 Chevrolet Corvette (C5)", price: 18_000 },
  { name: "2005-13 Chevrolet Corvette Z06 (C6)", price: 42_000 },
  { name: "2012-16 Subaru BRZ / Scion FR-S", price: 15_000 },
  { name: "2004-07 Subaru WRX STI", price: 22_000 },
  { name: "2003-06 Mitsubishi Lancer Evolution VIII/IX", price: 32_000 },
  { name: "2003-08 Nissan 350Z", price: 12_000 },
  { name: "2009-20 Nissan 370Z", price: 20_000 },
  { name: "2009-16 Nissan GT-R", price: 70_000 },
  { name: "1993-98 Toyota Supra (A80)", price: 75_000 },
  { name: "2020-24 Toyota GR Supra 3.0", price: 48_000 },
  { name: "1985-89 Toyota MR2 (AW11)", price: 12_000 },
  { name: "2006-09 Volkswagen GTI (Mk5)", price: 8_000 },
  { name: "2015-21 Volkswagen Golf R", price: 28_000 },
  { name: "2004-11 Mazda RX-8", price: 9_000 },
  { name: "1993-95 Mazda RX-7 (FD)", price: 45_000 },
  { name: "1987-93 Ford Mustang 5.0 (Fox body)", price: 18_000 },
  { name: "2004-06 Pontiac GTO", price: 17_000 },
  { name: "2017-21 Honda Civic Type R (FK8)", price: 38_000 },
  { name: "1988-91 Honda CRX Si", price: 14_000 },
  { name: "2011-16 BMW 1M / 135i", price: 20_000 },
  { name: "1984-91 Jeep Grand Wagoneer", price: 35_000 },
  { name: "2007-13 Lotus Elise / Exige", price: 55_000 },
];

export function pickIdeas(rand = Math.random): Idea[] {
  // Rejection sampling: most random triples fit the cap, so this ends quickly.
  for (;;) {
    const pool = [...CARS];
    const out = [0, 1, 2].map(() => pool.splice(Math.floor(rand() * pool.length), 1)[0]);
    if (out.reduce((s, c) => s + c.price, 0) <= CAP) return out;
  }
}
