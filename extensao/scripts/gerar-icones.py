#!/usr/bin/env python3
"""Gera os ícones da extensão (16, 48 e 128 px).

Quadrado marinho arredondado, "A" creme e um ponto laranja.
Uso: python3 extensao/scripts/gerar-icones.py  (precisa de Pillow)
"""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

MARINHO = (11, 27, 51, 255)
CREME = (245, 240, 230, 255)
LARANJA = (255, 106, 31, 255)
PASTA = Path(__file__).resolve().parent.parent / "icons"
FONTES = [
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/Library/Fonts/Arial Bold.ttf",
    "C:/Windows/Fonts/arialbd.ttf",
]


def fonte(tamanho):
    for caminho in FONTES:
        if Path(caminho).exists():
            return ImageFont.truetype(caminho, tamanho)
    return ImageFont.load_default(size=tamanho)


def icone(tamanho):
    escala = 8  # desenha grande e reduz, para bordas suaves
    t = tamanho * escala
    img = Image.new("RGBA", (t, t), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    margem = round(t * 0.04)
    d.rounded_rectangle((margem, margem, t - margem, t - margem), radius=round(t * 0.24), fill=MARINHO)

    f = fonte(round(t * 0.62))
    caixa = d.textbbox((0, 0), "A", font=f)
    largura, altura = caixa[2] - caixa[0], caixa[3] - caixa[1]
    x = (t - largura) / 2 - caixa[0] - t * 0.04
    y = (t - altura) / 2 - caixa[1] + t * 0.01
    d.text((x, y), "A", font=f, fill=CREME)

    r = t * 0.085
    cx, cy = t * 0.75, t * 0.71
    d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=LARANJA)
    return img.resize((tamanho, tamanho), Image.LANCZOS)


if __name__ == "__main__":
    PASTA.mkdir(parents=True, exist_ok=True)
    for tamanho in (16, 48, 128):
        destino = PASTA / f"icon{tamanho}.png"
        icone(tamanho).save(destino, optimize=True)
        print(destino)
