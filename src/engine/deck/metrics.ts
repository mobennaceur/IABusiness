/** Largeurs d'avance d'Open Sans, en millièmes de cadratin. Extraites du fichier de police : elles servent à vérifier qu'un texte tient dans sa zone. */
const CHARS =
  ' !"#$%&\'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`abcdefghijklmnopqrstuvwxyz{|}~àâäçéèêëîïôöùûüÿœæÀÂÄÇÉÈÊËÎÏÔÖÙÛÜŒÆ’‘“”«»–—…•°€·²³±×';
const REGULAR = [
  260, 264, 398, 646, 572, 827, 729, 219, 295, 295, 551, 572, 259, 322, 263, 367, 572, 572, 572, 572, 572, 572, 572, 572, 572, 572, 263, 263, 572,
  572, 572, 432, 896, 632, 646, 630, 726, 556, 516, 727, 737, 279, 269, 612, 522, 899, 753, 778, 602, 778, 617, 548, 551, 729, 596, 923, 578, 559,
  572, 327, 367, 327, 572, 438, 277, 556, 612, 479, 612, 562, 336, 543, 613, 252, 252, 525, 252, 926, 613, 602, 612, 612, 409, 477, 356, 613, 500,
  775, 523, 501, 469, 375, 549, 375, 572, 556, 556, 556, 479, 562, 562, 562, 562, 252, 252, 602, 602, 613, 613, 613, 501, 948, 862, 632, 632, 632,
  630, 556, 556, 556, 556, 279, 279, 778, 778, 729, 729, 729, 925, 868, 169, 169, 349, 349, 496, 496, 500, 1000, 778, 376, 428, 572, 263, 348, 348,
  572, 572,
];
const BOLD = [
  260, 286, 472, 646, 572, 901, 750, 266, 339, 339, 545, 572, 285, 322, 285, 413, 572, 572, 572, 572, 572, 572, 572, 572, 572, 572, 285, 285, 572,
  572, 572, 477, 897, 690, 672, 637, 740, 560, 549, 724, 765, 331, 331, 664, 565, 943, 813, 796, 628, 796, 660, 551, 579, 756, 650, 967, 667, 624,
  579, 331, 413, 331, 572, 411, 362, 604, 633, 514, 633, 591, 387, 565, 657, 305, 305, 620, 305, 982, 657, 619, 633, 633, 454, 497, 434, 657, 569,
  856, 578, 569, 488, 394, 551, 394, 572, 604, 604, 604, 514, 591, 591, 591, 591, 305, 305, 619, 619, 657, 657, 657, 569, 978, 917, 690, 690, 690,
  637, 560, 560, 560, 560, 331, 331, 796, 796, 756, 756, 756, 973, 952, 217, 217, 445, 445, 615, 615, 500, 1000, 855, 376, 428, 572, 285, 379, 379,
  572, 572,
];
const table = (v: number[]) => new Map([...CHARS].map((c, i) => [c, v[i]!]));
const R = table(REGULAR),
  B = table(BOLD);
/** Rapport de largeur des polices courantes à Open Sans, police plutôt large : l'estimation reste prudente. */
const SCALE: Record<string, number> = {
  'open sans': 1,
  verdana: 1.08,
  avenir: 0.95,
  montserrat: 1.06,
  roboto: 0.94,
  arial: 0.95,
  helvetica: 0.95,
  'segoe ui': 0.95,
  calibri: 0.87,
  cambria: 0.93,
  georgia: 0.97,
  'times new roman': 0.86,
};
export const fontScale = (font: string): number => SCALE[Object.keys(SCALE).find((k) => font.toLowerCase().startsWith(k)) ?? ''] ?? 1;
/** Largeur en points. */
export function textWidth(text: string, size: number, bold = false, scale = 1): number {
  const t = bold ? B : R;
  let w = 0;
  for (const c of text) w += t.get(c) ?? 600;
  return (w / 1000) * size * scale;
}
/** Lignes occupées, avec coupure aux espaces. */
export function wrap(text: string, width: number, size: number, bold = false, scale = 1): string[] {
  const out: string[] = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const word of para.split(/(?<=[ \u00AD-])/)) {
      if (line && textWidth((line + word).trimEnd(), size, bold, scale) > width) {
        out.push(line.trimEnd());
        line = word;
      } else line += word;
    }
    out.push(line.trimEnd());
  }
  return out;
}
