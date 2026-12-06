/**
 * Comprime uma foto no navegador antes do envio: reduz o lado maior para
 * até 1600 px e regrava em JPEG. Fotos de celular caem de 3 a 6 MB para
 * algo entre 200 e 600 KB, sem perda visível para registro de recepção.
 */
export async function comprimirImagem(arquivo: File, ladoMaximo = 1600, qualidade = 0.82): Promise<Blob> {
  const bitmap = await createImageBitmap(arquivo, { imageOrientation: "from-image" });
  try {
    const escala = Math.min(1, ladoMaximo / Math.max(bitmap.width, bitmap.height));
    const largura = Math.round(bitmap.width * escala);
    const altura = Math.round(bitmap.height * escala);
    const canvas = document.createElement("canvas");
    canvas.width = largura;
    canvas.height = altura;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Navegador sem suporte a canvas");
    ctx.drawImage(bitmap, 0, 0, largura, altura);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Falha ao comprimir a foto"))), "image/jpeg", qualidade),
    );
  } finally {
    bitmap.close();
  }
}
