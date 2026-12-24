/** Octets en base64, par tranches : un fichier de plusieurs mégaoctets ne tient pas dans un seul appel. */
export const toBase64 = (b: Uint8Array): string => {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
};
