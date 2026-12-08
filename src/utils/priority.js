// Queue order, where a contact is most likely to earn a reorder first. P1-P4
// are computed in db/onboarding.js (PRIORITY_SQL), which also holds the
// figures behind each tier. P5 exists on To do only: customers in the segment
// with no open checkpoint (db/followup.js).
export const PRIORITY_META = {
  1: { tone:'teal',    short:'Order ke-2',              title:'P1: repeat, ini order ke-2. Follow up paling berpengaruh di sini.' },
  2: { tone:'blue',    short:'Sudah 3+ order',          title:'P2: repeat, sudah 3+ order. Paling sering beli lagi, juga tanpa dikontak.' },
  3: { tone:'neutral', short:'Baru',                    title:'P3: customer baru, beli produk yang sering dibeli ulang.' },
  4: { tone:'slate',   short:'Baru, jarang beli ulang', title:'P4: customer baru, hanya beli produk yang jarang dibeli ulang.' },
  5: { tone:'slate',   short:'Tanpa CP aktif',          title:'P5: tidak sedang di CP1, CP2 atau CP3 (sudah lulus, belum pernah onboarding, atau di luar jendela CP).' },
}
